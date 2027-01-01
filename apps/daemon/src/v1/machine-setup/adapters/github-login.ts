import { mkdir, rm } from 'node:fs/promises';

import { z } from 'zod';

import {
  firstUrlIn,
  lastProgressLine,
  plainTerminalText,
} from '../../auth/utils/login-output';
import {
  ONE_TIME_CODE,
  SIGNED_IN_AS,
} from '../../code-accounts/services/code-sign-in.service';
import { redactSecrets, registerSecret } from '../../diagnostics/utils/redact';
import {
  decoded,
  encoded,
  type LoginBlock,
  type LoginOffer,
  type LoginReading,
  MachineLogin,
  type MachineLoginTools,
  type MachineRef,
  markOfSecret,
  type SignInAsk,
} from '../../machines/adapters/machine-login';
import type {
  HostCliAnswer,
  HostCliOptions,
  HostCliRunner,
} from '../utils/host-cli';

const GITHUB = 'github.com';
const HOST = ['--hostname', GITHUB];
/** What a `gh` says of a flag newer than it. */
const UNKNOWN_FLAG = /unknown flag/iu;
/** GitHub itself refused the token, which no silence says. */
const TOKEN_REFUSED = /HTTP 401/u;
/** `gh` was given a token for eight hours, though it asked for a lasting one. */
const SHORT_LIVED = /expiring refreshable token/iu;
/** How long GitHub takes a one-time code. */
const CODE_MINUTES = 15;
/** `gh auth status` asks GitHub itself. */
const ASK_AGAIN_MS = 10 * 60_000;

const grantSchema = z.object({
  /** Null once `gh` has it: this Geniro keeps no second copy. */
  token: z.string().min(10).nullable(),
  mark: z.string(),
  /** Whose it is, so that it is taken back from that account of `gh` and no other. */
  user: z.string().regex(/^[\w-]{1,100}$/),
  /** `gh` may have it and git may not go by it yet. */
  half: z.boolean().default(false),
  /** What Geniro gave before, while `gh` may still hold that. */
  before: z.string().nullable().default(null),
});
export type GithubGrant = z.infer<typeof grantSchema>;

/** What this Mac signed in to for the machines alone, newest last. */
const madeSchema = z.array(
  z.object({ user: grantSchema.shape.user, token: z.string().min(10) }),
);
type MadeAccount = z.infer<typeof madeSchema>[number];

const statusSchema = z.object({
  hosts: z.record(
    z.string(),
    z.array(
      z.object({
        login: z.string().optional(),
        active: z.boolean().optional(),
        refreshable: z.boolean().optional(),
      }),
    ),
  ),
});

/**
 * One token for every machine, of the account chosen in Settings, else of any.
 * A lasting one of this Mac's own `gh` is handed on as it is. Since 2.108 `gh`
 * holds one for eight hours and renews it by spending the one before, so no
 * copy of that can live elsewhere: then the user signs in once more, for the
 * machines alone, and that token is kept apart from `gh` and never renewed.
 */
export class GithubMachineLogin extends MachineLogin<GithubGrant> {
  readonly id = 'github';
  readonly title = 'GitHub';
  readonly lacks = null;
  readonly everyServer = true;
  readonly vendor = {
    account: 'GitHub',
    vendor: 'GitHub',
    endUrl: 'https://github.com/settings/applications',
    endWhere: 'in GitHub under Settings → Applications → Authorized OAuth Apps',
  };
  protected readonly grantSchema = grantSchema;

  constructor(
    tools: MachineLoginTools,
    /** Null where no `gh` may be run: on a stand without a fake one. */
    private readonly gh: HostCliRunner | null,
    private readonly chosen: () => Promise<string | null>,
    /** Where `gh` keeps its settings for as long as a sign-in for the machines takes. */
    private readonly signInFolder: string,
    now: () => number = Date.now,
  ) {
    let asked: { at: number; works: boolean | null } | null = null;
    super(tools, async () => {
      if (asked === null || now() - asked.at >= ASK_AGAIN_MS) {
        const answer = await gh?.(['auth', 'status', ...HOST]);
        asked = {
          at: now(),
          works:
            answer?.code === undefined || answer.code === null
              ? null
              : answer.code === 0,
        };
      }
      return asked.works;
    });
    this.askAgain = () => {
      asked = null;
    };
  }

  private readonly askAgain: () => void;

  async offer(): Promise<LoginOffer> {
    const chosen = await this.chosen();
    const made = await this.madeFor(chosen);
    if (made !== null) {
      return ready(made.token);
    }
    const mac = await this.token(chosen);
    if (typeof mac === 'string') {
      return (await this.lasts(mac, chosen)) ? ready(mac) : SIGN_IN_ONCE;
    }
    return mac.noCli ? { kind: 'unavailable', ...mac.block } : SIGN_IN_ONCE;
  }

  async grant(_machine: MachineRef, ask: SignInAsk): Promise<GithubGrant> {
    const chosen = await this.chosen();
    const { user, token } =
      (await this.madeFor(chosen)) ??
      (await this.lastingOfMac(chosen)) ??
      (await this.signIn(chosen, ask));
    return {
      token,
      mark: markOfSecret(token),
      user,
      half: false,
      before: null,
    };
  }

  /** A machine may say so while GitHub was out of its reach, so GitHub is asked from here. */
  override async refused(mark: string | null): Promise<void> {
    const refused = (await this.made()).find(
      ({ token }) => markOfSecret(token) === mark,
    );
    if (refused === undefined) {
      return;
    }
    const answer = await this.gh?.(
      ['api', ...HOST, 'user', '--silent'],
      undefined,
      { env: { GH_TOKEN: refused.token } },
    );
    if (answer !== undefined && TOKEN_REFUSED.test(answer.stderr)) {
      await this.keepMade((known) =>
        known.filter(({ token }) => token !== refused.token),
      );
    }
  }

  override async dropLeftovers(): Promise<void> {
    await rm(this.signInFolder, { recursive: true, force: true });
  }

  private async made(): Promise<MadeAccount[]> {
    const stored = madeSchema.safeParse(
      decoded(await this.given.read(this.id)),
    );
    for (const { token } of stored.data ?? []) {
      registerSecret(token, 'GitHub token');
    }
    return stored.data ?? [];
  }

  private async madeFor(chosen: string | null): Promise<MadeAccount | null> {
    return (
      (await this.made()).findLast(
        ({ user }) => chosen === null || isSameUser(user, chosen),
      ) ?? null
    );
  }

  private async keepMade(
    next: (known: MadeAccount[]) => MadeAccount[],
  ): Promise<void> {
    await this.inOrder(async () =>
      this.given.write(this.id, encoded(next(await this.made()))),
    );
  }

  private async lastingOfMac(
    chosen: string | null,
  ): Promise<MadeAccount | null> {
    const token = await this.token(chosen);
    if (typeof token !== 'string') {
      if (token.noCli) {
        throw new Error(token.block.reason);
      }
      return null;
    }
    if (!(await this.lasts(token, chosen))) {
      return null;
    }
    if (chosen !== null) {
      return { user: chosen, token };
    }
    const answer = await this.gh?.(['api', ...HOST, 'user', '--jq', '.login']);
    if (answer?.code !== 0) {
      throw new Error(
        'GitHub did not say whose sign-in this Mac has. Try again, or run gh auth status.',
      );
    }
    return { user: answer.stdout.trim(), token };
  }

  /** Whether a token of this Mac's `gh` goes on by itself; asked once for each. */
  private async lasts(token: string, chosen: string | null): Promise<boolean> {
    const mark = markOfSecret(token);
    if (this.known?.mark !== mark) {
      const { code, stdout } = await this.askLocal([
        'auth',
        'status',
        ...HOST,
        '--json',
        'hosts',
      ]);
      // A `gh` without `--json` knows no token that ends.
      const entry =
        code === 0
          ? statusSchema
              .parse(JSON.parse(stdout))
              .hosts[GITHUB]?.find(({ login, active }) =>
                chosen === null
                  ? active === true
                  : isSameUser(login ?? '', chosen),
              )
          : undefined;
      this.known = { mark, lasts: entry?.refreshable !== true };
    }
    return this.known.lasts;
  }

  private known: { mark: string; lasts: boolean } | null = null;

  /**
   * By `gh` itself, in a folder of its own and out of reach of the Keychain:
   * there `gh` would put this login in the place of the Mac's. So the token
   * stands in a file of that folder from the moment `gh` has it until it is
   * read, and the folder goes whatever came of it.
   */
  private async signIn(
    chosen: string | null,
    ask: SignInAsk,
  ): Promise<MadeAccount> {
    await this.dropLeftovers();
    await mkdir(this.signInFolder, { recursive: true, mode: 0o700 });
    const apart: HostCliOptions = {
      withoutKeychain: true,
      env: { GH_CONFIG_DIR: this.signInFolder },
    };
    try {
      const said = await this.askForCode(apart, ask);
      const user = SIGNED_IN_AS.exec(said)?.groups?.login;
      const token = (
        await this.ask(['auth', 'token', ...HOST], undefined, apart)
      ).stdout.trim();
      registerSecret(token, 'GitHub token');
      if (user === undefined || token === '') {
        throw new Error('gh did not say who signed in to GitHub. Try again.');
      }
      const unfit = SHORT_LIVED.test(said)
        ? 'GitHub gave a sign-in for eight hours only, and a server needs one that lasts.'
        : chosen !== null && !isSameUser(user, chosen)
          ? `You signed in to GitHub as ${user}, and Settings → Integrations uses ${chosen}. Sign in as ${chosen}, or choose ${user} there.`
          : null;
      if (unfit !== null) {
        // Nobody will use it, so it is ended at GitHub too.
        await this.ask(['auth', 'logout', ...HOST], undefined, apart);
        throw new Error(unfit);
      }
      const account = { user, token };
      await this.keepMade((known) => [
        ...known.filter((other) => !isSameUser(other.user, user)),
        account,
      ]);
      return account;
    } finally {
      await this.dropLeftovers();
    }
  }

  /** Answers everything `gh` said, once the user typed the code. */
  private async askForCode(
    apart: HostCliOptions,
    ask: SignInAsk,
  ): Promise<string> {
    const args = [
      'auth',
      'login',
      ...HOST,
      '--web',
      '--skip-ssh-key',
      '--insecure-storage',
      '--scopes',
      'workflow',
    ];
    let said = '';
    let code: string | null = null;
    let page: string | null = null;
    let shown = false;
    const options: HostCliOptions = {
      ...apart,
      signal: ask.signal,
      onOutput: (raw) => {
        const line = plainTerminalText(raw);
        said += `${line}\n`;
        code ??= ONE_TIME_CODE.exec(line)?.groups?.code ?? null;
        const url = firstUrlIn(line);
        page ??= url?.startsWith(`https://${GITHUB}/`) === true ? url : null;
        if (!shown && code !== null && page !== null) {
          shown = true;
          ask.code({
            host: GITHUB,
            code,
            url: page,
            minutes: CODE_MINUTES,
          });
        }
      },
    };
    let answer = await this.ask([...args, '--no-expiring'], undefined, options);
    if (answer.code !== 0 && UNKNOWN_FLAG.test(answer.stderr)) {
      said = '';
      answer = await this.ask(args, undefined, options);
    }
    if (answer.code !== 0) {
      const why = lastProgressLine(said, (line) => ONE_TIME_CODE.test(line));
      throw new Error(
        why === null
          ? 'gh did not finish the sign-in to GitHub.'
          : `gh did not finish the sign-in to GitHub: ${redactSecrets(why).slice(0, 240)}`,
      );
    }
    return said;
  }

  /** Reads what `gh` of this Mac holds without having it renewed. */
  private async askLocal(args: string[]): Promise<HostCliAnswer> {
    const answer = await this.gh?.([...args, '--no-refresh']);
    return (
      (answer !== undefined && !UNKNOWN_FLAG.test(answer.stderr)
        ? answer
        : await this.gh?.(args)) ?? NO_ANSWER
    );
  }

  /** The account `gh` works by there is one Geniro did not sign in to. */
  protected override async ownSignIn(): Promise<boolean> {
    const mark = await this.markThere();
    return mark !== null && !isGiven(mark, this.trace());
  }

  /** What stopped halfway is brought to its end, with nothing given anew. */
  override async read(): Promise<LoginReading> {
    await this.inOrder(async () => {
      const grant = this.grantHeld();
      if (grant?.half === true && (await this.markThere()) === grant.mark) {
        await this.useForGit(grant);
      }
    }).catch(() => undefined);
    const reading = await super.read();
    return reading.standing === 'held' && this.grantHeld()?.half === true
      ? { ...reading, standing: 'refused' }
      : reading;
  }

  protected markOf({ mark }: GithubGrant): string {
    return mark;
  }

  protected override async blockedBy(): Promise<LoginBlock | null> {
    const answer = await this.gh?.(['--version']);
    return answer?.code === 0
      ? null
      : {
          reason:
            'GitHub CLI is not installed there, so private code and pull requests are out of reach.',
          fix: 'sudo apt-get install -y gh',
        };
  }

  protected override async settle({
    token,
    ...given
  }: GithubGrant): Promise<GithubGrant> {
    if (token === null) {
      throw new Error('nothing was given');
    }
    registerSecret(token, 'GitHub token');
    const before = this.trace();
    if (before !== null && before.user !== given.user) {
      await this.erase(before);
    }
    const grant = {
      ...given,
      token: null,
      half: true,
      before: before?.user === given.user ? before.mark : null,
    };
    // Before `gh` has it: whatever breaks off from here on, it is known whose it is.
    await this.keep(grant);
    await this.must(
      ['auth', 'login', ...HOST, '--git-protocol', 'https', '--with-token'],
      token,
    );
    return this.useForGit(grant);
  }

  /** Out of the account it was given for; what the owner signed in with there stays. */
  protected override async erase(grant: GithubGrant): Promise<void> {
    const named = ['--user', grant.user];
    const ofUser = await this.ask(['auth', 'token', ...HOST, ...named]);
    if (ofUser.code === 0) {
      if (isGiven(markOfSecret(ofUser.stdout.trim()), grant)) {
        await this.signOut(named);
      }
    } else if (isGiven(await this.markThere(), grant)) {
      // A `gh` that keeps one account knows no `--user`.
      await this.signOut([]);
    }
    this.askAgain();
  }

  /** Of this computer alone: the Mac goes on by the same token. */
  private async signOut(named: string[]): Promise<void> {
    const args = ['auth', 'logout', ...HOST, ...named];
    const { code, stderr } = await this.ask([...args, '--no-revoke']);
    if (code !== 0) {
      if (!UNKNOWN_FLAG.test(stderr)) {
        throw new Error('gh auth logout did not work there');
      }
      await this.must(args);
    }
  }

  private async useForGit(grant: GithubGrant): Promise<GithubGrant> {
    await this.must(['auth', 'setup-git', ...HOST]);
    this.askAgain();
    const whole = { ...grant, half: false, before: null };
    await this.keep(whole);
    return whole;
  }

  /** Names the token `gh` works by there, or null when nobody signed in. */
  private async markThere(): Promise<string | null> {
    const { code, stdout } = await this.ask(['auth', 'token', ...HOST]);
    return code === 0 && stdout.trim() !== ''
      ? markOfSecret(stdout.trim())
      : null;
  }

  /** An answer of `gh`, a refusal too. Its silence says nothing of what it holds, so it is a failure. */
  private async ask(
    args: string[],
    stdin?: string,
    options?: HostCliOptions,
  ): Promise<HostCliAnswer> {
    const answer = await this.gh?.(args, stdin, options);
    options?.signal?.throwIfAborted();
    if (answer === undefined || answer.code === null) {
      throw new Error('GitHub CLI did not answer');
    }
    return answer;
  }

  private async must(args: string[], stdin?: string): Promise<void> {
    if ((await this.ask(args, stdin)).code !== 0) {
      throw new Error(`gh ${args.slice(0, 2).join(' ')} did not work there`);
    }
  }

  private async token(
    login: string | null,
  ): Promise<string | { noCli: boolean; block: LoginBlock }> {
    const answer = await this.askLocal([
      'auth',
      'token',
      ...HOST,
      ...(login === null ? [] : ['--user', login]),
    ]);
    const token = answer.stdout.trim();
    if (answer.code === 0 && token !== '') {
      registerSecret(token, 'GitHub token');
      return token;
    }
    return {
      noCli: answer === NO_ANSWER || answer.spawnError !== undefined,
      block: {
        reason:
          'GitHub CLI is not on this Mac, and the sign-in for your servers is made with it.',
        fix: 'brew install gh',
      },
    };
  }
}

const NO_ANSWER: HostCliAnswer = { code: null, stdout: '', stderr: '' };

const SIGN_IN_ONCE: LoginOffer = { kind: 'ask', button: 'Sign in', why: null };

function ready(token: string): LoginOffer {
  return { kind: 'ready', mark: markOfSecret(token), until: null };
}

function isSameUser(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

function isGiven(mark: string | null, grant: GithubGrant | null): boolean {
  return mark !== null && (mark === grant?.mark || mark === grant?.before);
}
