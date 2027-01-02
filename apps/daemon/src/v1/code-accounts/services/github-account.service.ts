import { chmod, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BadRequestException } from '@packages/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWrite } from '../../../utils/atomic-file';
import { HOST_NOUN } from '../../../utils/host-noun';
import { CodeAccountService } from '../../agents/services/code-account.service';
import {
  type CodeAccount,
  codeAccountEnv,
  codeAccountFiles,
  GH_HOSTS_FILE,
  NO_ACCOUNT_FOLDER,
} from '../../agents/utils/code-account-env';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectsService } from '../../projects/services/projects.service';
import {
  type CodePushAccess,
  GITHUB_HOST,
  GithubLoginSchema,
} from '../code-accounts.types';
import { CodeToolsService } from './code-tools.service';

const FOLDER_NAME = 'code-accounts';
const ACCESS_FRESH_MS = 5 * 60_000;
/** An answer GitHub did not give is asked for again sooner. */
const UNREAD_FRESH_MS = 30_000;
const NO_ACCESS = /HTTP 40[34]/u;
/** What `gh` says at once of an account it holds no token for; any other failure leaves that untold. */
const NO_TOKEN = /no oauth token found/iu;
const PRIVATE_FILE = 0o600;
const PRIVATE_PROGRAM = 0o700;
/** `gh` takes the stand-in token out of an account's settings when GitHub refuses to renew its login. */
const KEPT_FROM_GH = 0o400;
const ChoiceSchema = z.object({
  github: z.object({ default: GithubLoginSchema.nullable() }),
});

function unusable(message: string): BadRequestException {
  return new BadRequestException('CODE_ACCOUNT_UNREADABLE', message);
}

/**
 * The GitHub account a project's processes act as: which one is chosen, and the
 * folder that makes `gh` and git use it without touching the user's own
 * settings. The account chosen in Settings is kept here and not in
 * `settings.json`, which agents may change.
 */
@Injectable()
export class GithubAccountService implements OnModuleInit {
  private readonly folder = join(environment.userDataDir, FOLDER_NAME);
  /** One question for each account and repository; `until` is null while it is on its way. */
  private readonly access = new Map<
    string,
    { until: number | null; push: Promise<CodePushAccess> }
  >();

  constructor(
    private readonly em: EntityManager,
    private readonly projects: ProjectDao,
    private readonly tools: CodeToolsService,
    private readonly runs: CodeAccountService,
    private readonly projectChanges: ProjectsService,
  ) {}

  onModuleInit(): void {
    this.runs.use({
      chosenFor: (projectId) => this.chosenFor(projectId),
      anyChosen: () => this.anyChosen(),
      prepare: (login) => this.prepare(login),
    });
    this.projectChanges.useAccountCheck((login) =>
      this.refuseUnfitLogin(login),
    );
  }

  /** A file that is there and cannot be read refuses, or a chosen account would silently become the active one. */
  async defaultLogin(): Promise<string | null> {
    let text: string;
    try {
      text = await readFile(this.choicePath(), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw this.choiceUnreadable();
    }
    try {
      return ChoiceSchema.parse(JSON.parse(text)).github.default;
    } catch {
      throw this.choiceUnreadable();
    }
  }

  async setDefaultLogin(login: string | null): Promise<void> {
    if (login !== null) {
      await this.refuseUnfitLogin(login);
    }
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    await atomicWrite(
      this.choicePath(),
      `${JSON.stringify({ github: { default: login } })}\n`,
      { preserveTarget: { fallbackMode: 0o600 } },
    );
    this.runs.defaultChanged();
  }

  /** Whether `gh` keeps the login in a file, where an account's folder does not find it (`holdsToken`); null when `gh` could not say. */
  async keepsInFile(login: string): Promise<boolean | null> {
    if (this.tools.find('gh') === null) {
      return null;
    }
    const inKeychain = await this.holdsToken(
      login,
      await this.noAccountFolder(),
    );
    if (inKeychain !== false) {
      return inKeychain === null ? null : false;
    }
    return this.holdsToken(login);
  }

  /** Refuses to choose an account whose processes GitHub would refuse, or one that could not be checked. */
  private async refuseUnfitLogin(login: string): Promise<void> {
    const inFile = await this.keepsInFile(login);
    if (inFile === null) {
      throw new BadRequestException(
        'CODE_ACCOUNT_UNCHECKED',
        `gh didn’t say where it keeps the login of ${login}, so nothing was changed. Try again.`,
      );
    }
    if (inFile) {
      throw new BadRequestException(
        'CODE_ACCOUNT_IN_FILE',
        `gh keeps the login of ${login} in a file, not in the Keychain, so Geniro can’t choose it. Sign in to it again in Settings → Integrations.`,
      );
    }
  }

  async chosenFor(projectId: string | null): Promise<string | null> {
    const project =
      projectId === null
        ? null
        : await this.projects.getById(projectId, this.em.fork());
    return project?.githubAccount ?? this.defaultLogin();
  }

  private async anyChosen(): Promise<boolean> {
    return (
      (await this.defaultLogin()) !== null ||
      (await this.projects.count(
        { githubAccount: { $ne: null } },
        this.em.fork(),
      )) > 0
    );
  }

  /**
   * Whether `login` still has a token is asked every time: `gh` would answer for one without with the active account's.
   * A server keeps its login in a file, where an account's folder does not find it, so there the account `gh` works as needs none.
   */
  async prepare(login: string): Promise<CodeAccount | null> {
    if (!GithubLoginSchema.safeParse(login).success) {
      throw unusable(`“${login}” is not a GitHub user name.`);
    }
    const gh = this.tools.find('gh');
    if (
      environment.windowless &&
      gh !== null &&
      (await this.activeLogin())?.toLowerCase() === login.toLowerCase()
    ) {
      return null;
    }
    const folder = join(this.folder, 'github', login);
    const { problem, ...found } = await this.standingOf(login, gh);
    try {
      await this.write(
        folder,
        codeAccountFiles({ login, folder }, { gh, ...found }),
      );
    } catch (err) {
      throw unusable(
        `The GitHub account ${login} could not be set up, so nothing was started: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return { login, folder, problem };
  }

  /** Whether each account may push to `repository`. A refusal is GitHub's own; silence is not one. */
  async pushAccess(
    logins: readonly string[],
    repository: string,
  ): Promise<{ login: string; push: CodePushAccess }[]> {
    return Promise.all(
      logins.map(async (login) => ({
        login,
        push: await this.accessOf(login, repository),
      })),
    );
  }

  forgetAccess(): void {
    this.access.clear();
  }

  private accessOf(login: string, repository: string): Promise<CodePushAccess> {
    const key = `${login}\u0000${repository}`.toLowerCase();
    const known = this.access.get(key);
    if (
      known !== undefined &&
      (known.until === null || Date.now() < known.until)
    ) {
      return known.push;
    }
    const asked: { until: number | null; push: Promise<CodePushAccess> } = {
      until: null,
      push: this.askAccess(login, repository),
    };
    this.access.set(key, asked);
    void asked.push.then(
      (push) => {
        asked.until =
          Date.now() + (push === 'unread' ? UNREAD_FRESH_MS : ACCESS_FRESH_MS);
      },
      () => {
        asked.until = 0;
      },
    );
    return asked.push;
  }

  private async askAccess(
    login: string,
    repository: string,
  ): Promise<CodePushAccess> {
    const account = await this.prepare(login);
    if (account !== null && account.problem !== null) {
      return 'unread';
    }
    const { code, stdout, stderr } = await this.tools.run(
      'gh',
      [
        'api',
        `repos/${repository}`,
        '--hostname',
        GITHUB_HOST,
        '--jq',
        '.permissions.push',
      ],
      { env: codeAccountEnv(account) },
    );
    if (code !== 0) {
      return NO_ACCESS.test(stderr) && !/rate limit/iu.test(stderr)
        ? 'no'
        : 'unread';
    }
    const said = stdout.trim();
    return said === 'true' ? 'yes' : said === 'false' ? 'no' : 'unread';
  }

  /** The account `gh` works as, from its settings alone; null when it names none. */
  private async activeLogin(): Promise<string | null> {
    const { code, stdout } = await this.tools.run('gh', [
      'config',
      'get',
      '-h',
      GITHUB_HOST,
      'user',
    ]);
    return code === 0 ? stdout.trim() || null : null;
  }

  /** Why the account cannot be used now, and whether its folder offers its login. */
  private async standingOf(
    login: string,
    gh: string | null,
  ): Promise<{
    problem: string | null;
    usable: boolean;
    keychainWaitMs: number;
  }> {
    const abilities = gh === null ? null : await this.tools.ghAbilities();
    const keychainWaitMs = abilities?.keychainWaitMs ?? 0;
    const unusable = (problem: string) => ({
      problem,
      usable: false,
      keychainWaitMs,
    });
    const uses = `This thread uses the GitHub account ${login}`;
    if (gh === null) {
      return unusable(
        `${uses}, and gh is not installed. Its GitHub commands fail until you install it in Settings → Integrations.`,
      );
    }
    if (abilities?.knowsAccounts !== true) {
      return unusable(
        `${uses}, and gh on this ${HOST_NOUN} is too old to use a chosen account. Its GitHub commands fail until you update it in Settings → Integrations.`,
      );
    }
    const held = await this.holdsToken(login, await this.noAccountFolder());
    if (held === true) {
      return { problem: null, usable: true, keychainWaitMs };
    }
    if (held === null) {
      return {
        problem: `${uses}, and gh didn’t say whether it is signed in. Its GitHub commands may fail until it does.`,
        // An older one would go on to the active account's.
        usable: abilities.keepsToAccount,
        keychainWaitMs,
      };
    }
    if (environment.windowless) {
      return unusable(
        `${uses}, and gh on this server works as another account or as none. Its GitHub commands fail until you run gh auth login on the server as ${login}.`,
      );
    }
    return unusable(
      (await this.holdsToken(login))
        ? `${uses}, and gh keeps its login in a file, not in the Keychain, where one project alone can’t use it. Its GitHub commands fail until you sign in again in Settings → Integrations.`
        : `${uses}, and it is signed out. Its GitHub commands fail until you sign in again in Settings → Integrations.`,
    );
  }

  /**
   * Whether `gh` finds a token of `login`'s own. Asked under settings that name
   * no account, it finds one in the Keychain alone, which is all an account's
   * folder has: one kept in the user's own settings file would pass there and
   * be missing here, and `gh` would then answer with the active account's.
   * Null when it did not answer.
   */
  private async holdsToken(
    login: string,
    settings?: string,
  ): Promise<boolean | null> {
    const askedAt = Date.now();
    const { code, stderr } = await this.tools.readLogin(
      ['auth', 'token', '--hostname', GITHUB_HOST, '--user', login],
      {
        discardStdout: true,
        ...(settings === undefined ? {} : { env: { GH_CONFIG_DIR: settings } }),
      },
    );
    if (code === 0) {
      return true;
    }
    const took = Date.now() - askedAt;
    return NO_TOKEN.test(stderr) && (await this.tools.ghStillWaited(took))
      ? false
      : null;
  }

  private async noAccountFolder(): Promise<string> {
    const folder = join(this.folder, 'github', NO_ACCOUNT_FOLDER);
    try {
      await this.write(folder, { 'config.yml': 'version: "1"\n' });
    } catch (err) {
      throw unusable(
        `GitHub accounts could not be checked, so nothing was started: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return folder;
  }

  private async write(
    folder: string,
    files: Record<string, string>,
  ): Promise<void> {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await chmod(folder, 0o700);
    for (const [name, text] of Object.entries(files)) {
      const path = join(folder, name);
      if ((await readFile(path, 'utf8').catch(() => null)) !== text) {
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        await atomicWrite(path, text, {
          preserveTarget: {
            fallbackMode: text.startsWith('#!')
              ? PRIVATE_PROGRAM
              : PRIVATE_FILE,
          },
        });
      }
      if (name === GH_HOSTS_FILE) {
        await chmod(path, KEPT_FROM_GH);
      }
    }
  }

  private choicePath(): string {
    return join(this.folder, 'accounts.json');
  }

  private choiceUnreadable(): BadRequestException {
    return unusable(
      `Which GitHub account to use could not be read from ${this.choicePath()}, so nothing was started. Choose an account again in Settings → Integrations.`,
    );
  }
}
