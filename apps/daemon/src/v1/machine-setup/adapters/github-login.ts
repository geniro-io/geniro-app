import { z } from 'zod';

import type { ProcessRegistry } from '../../agents/services/process-registry';
import {
  type ManagedCommandResult,
  runManagedCommand,
} from '../../agents/utils/managed-command';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  type LoginBlock,
  type LoginOffer,
  type LoginReading,
  MachineLogin,
  type MachineLoginTools,
  markOfSecret,
} from '../../machines/adapters/machine-login';

const HOST = ['--hostname', 'github.com'];
/**
 * `gh` renews a login while it answers, and one killed in the middle loses it.
 * Longer than it takes by its own limits: a minute for its lock, two for GitHub,
 * one for each of its three turns at the Keychain.
 */
const TIMEOUT_MS = 10 * 60_000;
/** What a `gh` before 2.106 says of `--no-revoke`; that one never revokes. */
const UNKNOWN_FLAG = /unknown flag/iu;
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

type GhAnswer = Pick<
  ManagedCommandResult,
  'code' | 'stdout' | 'stderr' | 'spawnError'
>;
export type GhRunner = (args: string[], stdin?: string) => Promise<GhAnswer>;

/** The account chosen in Settings, else whatever `gh` of this Mac is signed in with, handed to `gh` on a machine: one token, so ending it at GitHub ends both. */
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
    private readonly gh: GhRunner | null,
    private readonly chosen: () => Promise<string | null>,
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
    const token = await this.token(await this.chosen());
    return typeof token === 'string'
      ? { kind: 'ready', mark: markOfSecret(token), until: null }
      : { kind: 'unavailable', ...token };
  }

  async grant(): Promise<GithubGrant> {
    const chosen = await this.chosen();
    const token = await this.token(chosen);
    if (typeof token !== 'string') {
      throw new Error(token.reason);
    }
    const answer =
      chosen === null
        ? await this.gh?.(['api', ...HOST, 'user', '--jq', '.login'])
        : { code: 0, stdout: chosen, stderr: '' };
    if (answer?.code !== 0) {
      throw new Error(
        'GitHub did not say whose sign-in this Mac has. Try again, or run gh auth status.',
      );
    }
    return {
      token,
      mark: markOfSecret(token),
      user: answer.stdout.trim(),
      half: false,
      before: null,
    };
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
  private async ask(args: string[], stdin?: string): Promise<GhAnswer> {
    const answer = await this.gh?.(args, stdin);
    if (answer === undefined || answer.code === null) {
      throw new Error('GitHub CLI did not answer there');
    }
    return answer;
  }

  private async must(args: string[], stdin?: string): Promise<void> {
    if ((await this.ask(args, stdin)).code !== 0) {
      throw new Error(`gh ${args.slice(0, 2).join(' ')} did not work there`);
    }
  }

  private async token(login: string | null): Promise<string | LoginBlock> {
    const answer = await this.gh?.([
      'auth',
      'token',
      ...HOST,
      ...(login === null ? [] : ['--user', login]),
    ]);
    const token = answer?.stdout.trim() ?? '';
    if (answer?.code === 0 && token !== '') {
      registerSecret(token, 'GitHub token');
      return token;
    }
    return answer === undefined || answer.spawnError !== undefined
      ? {
          reason:
            'GitHub CLI is not on this Mac, so there is no sign-in to give.',
          fix: 'brew install gh && gh auth login',
        }
      : {
          reason:
            login === null
              ? 'GitHub CLI is not signed in on this Mac.'
              : `GitHub CLI is not signed in as ${login} on this Mac.`,
          fix: 'gh auth login',
        };
  }
}

function isGiven(mark: string | null, grant: GithubGrant | null): boolean {
  return mark !== null && (mark === grant?.mark || mark === grant?.before);
}

export function ghRunner(
  program: string,
  processes: ProcessRegistry,
): GhRunner {
  return (args, stdin) =>
    runManagedCommand({
      label: 'machine-login:gh',
      command: program,
      args,
      ...(stdin === undefined ? {} : { stdin }),
      env: { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      timeoutMs: TIMEOUT_MS,
      endGroupOnExit: true,
      processes,
    });
}
