import { chmod, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BadRequestException } from '@packages/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWrite } from '../../../utils/atomic-file';
import { CodeAccountService } from '../../agents/services/code-account.service';
import {
  type CodeAccount,
  codeAccountEnv,
  codeAccountFiles,
} from '../../agents/utils/code-account-env';
import { ProjectDao } from '../../projects/dao/project.dao';
import {
  type CodePushAccess,
  GITHUB_HOST,
  GithubLoginSchema,
} from '../code-accounts.types';
import { CodeToolsService } from './code-tools.service';

const FOLDER_NAME = 'code-accounts';
const ACCESS_FRESH_MS = 5 * 60_000;
const NO_ACCESS = /HTTP 40[34]/u;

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
  private readonly access = new Map<
    string,
    { at: number; push: CodePushAccess }
  >();

  constructor(
    private readonly em: EntityManager,
    private readonly projects: ProjectDao,
    private readonly tools: CodeToolsService,
    private readonly runs: CodeAccountService,
  ) {}

  onModuleInit(): void {
    this.runs.use({
      chosenFor: (projectId) => this.chosenFor(projectId),
      anyChosen: () => this.anyChosen(),
      prepare: (login) => this.prepare(login),
    });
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
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    await atomicWrite(
      this.choicePath(),
      `${JSON.stringify({ github: { default: login } })}\n`,
      { preserveTarget: { fallbackMode: 0o600 } },
    );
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

  /** Whether `login` still has a token is asked every time: `gh` would answer for one without with the active account's. */
  async prepare(login: string): Promise<CodeAccount> {
    if (!GithubLoginSchema.safeParse(login).success) {
      throw unusable(`“${login}” is not a GitHub user name.`);
    }
    const gh = this.tools.find('gh');
    const problem = await this.problemOf(login, gh);
    const folder = join(this.folder, 'github', login);
    try {
      await this.write(
        folder,
        codeAccountFiles(login, { gh, usable: problem === null }),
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

  private async accessOf(
    login: string,
    repository: string,
  ): Promise<CodePushAccess> {
    const key = `${login}\u0000${repository}`.toLowerCase();
    const known = this.access.get(key);
    if (known !== undefined && Date.now() - known.at < ACCESS_FRESH_MS) {
      return known.push;
    }
    const account = await this.prepare(login);
    if (account.problem !== null) {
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
    const push =
      code === 0
        ? stdout.trim() === 'true'
          ? 'yes'
          : 'no'
        : NO_ACCESS.test(stderr) && !/rate limit/iu.test(stderr)
          ? 'no'
          : 'unread';
    if (push !== 'unread') {
      this.access.set(key, { at: Date.now(), push });
    }
    return push;
  }

  private async problemOf(
    login: string,
    gh: string | null,
  ): Promise<string | null> {
    const uses = `This thread uses the GitHub account ${login}`;
    if (gh === null) {
      return `${uses}, and gh is not installed. Its GitHub commands fail until you install it in Settings → GitHub and GitLab.`;
    }
    if ((await this.tools.ghKnowsAccounts()) !== true) {
      return `${uses}, and gh on this Mac is too old to use a chosen account. Its GitHub commands fail until you update it in Settings → GitHub and GitLab.`;
    }
    const { code } = await this.tools.run(
      'gh',
      ['auth', 'token', '--hostname', GITHUB_HOST, '--user', login],
      { discardStdout: true },
    );
    return code === 0
      ? null
      : `${uses}, and it is signed out. Its GitHub commands fail until you sign in again in Settings → GitHub and GitLab.`;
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
        await atomicWrite(path, text, {
          preserveTarget: { fallbackMode: 0o600 },
        });
      }
    }
  }

  private choicePath(): string {
    return join(this.folder, 'accounts.json');
  }

  private choiceUnreadable(): BadRequestException {
    return unusable(
      `Which GitHub account to use could not be read from ${this.choicePath()}, so nothing was started. Choose an account again in Settings → GitHub and GitLab.`,
    );
  }
}
