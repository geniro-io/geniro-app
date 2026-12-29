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
  MachineLogin,
  type MachineLoginTools,
  markOfSecret,
} from '../../machines/adapters/machine-login';

const HOST = ['--hostname', 'github.com'];
const TIMEOUT_MS = 30_000;
/** `gh auth status` asks GitHub itself. */
const ASK_AGAIN_MS = 10 * 60_000;

const grantSchema = z.object({
  /** Null once `gh` has it: this Geniro keeps no second copy. */
  token: z.string().min(10).nullable(),
  mark: z.string(),
});
export type GithubGrant = z.infer<typeof grantSchema>;

export type GhRunner = (
  args: string[],
  stdin?: string,
) => Promise<Pick<ManagedCommandResult, 'code' | 'stdout' | 'spawnError'>>;

/** Whatever `gh` of this Mac is signed in with, handed to `gh` on a machine: one token, so taking it back ends both. */
export class GithubMachineLogin extends MachineLogin<GithubGrant> {
  readonly id = 'github';
  readonly title = 'GitHub';
  readonly lacks = null;
  protected readonly grantSchema = grantSchema;

  constructor(
    tools: MachineLoginTools,
    /** Null where no `gh` may be run: on a stand without a fake one. */
    private readonly gh: GhRunner | null,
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
    const token = await this.token();
    return typeof token === 'string'
      ? { kind: 'ready', mark: markOfSecret(token), until: null }
      : { kind: 'unavailable', ...token };
  }

  async grant(): Promise<GithubGrant> {
    const token = await this.token();
    if (typeof token !== 'string') {
      throw new Error(token.reason);
    }
    return { token, mark: markOfSecret(token) };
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
    mark,
  }: GithubGrant): Promise<GithubGrant> {
    if (token === null) {
      throw new Error('nothing was given');
    }
    registerSecret(token, 'GitHub token');
    await this.must(
      ['auth', 'login', ...HOST, '--git-protocol', 'https', '--with-token'],
      token,
    );
    await this.must(['auth', 'setup-git', ...HOST]);
    this.askAgain();
    return { token: null, mark };
  }

  protected override async revoke(): Promise<void> {
    await this.must(['auth', 'logout', ...HOST]);
    this.askAgain();
  }

  private async must(args: string[], stdin?: string): Promise<void> {
    const answer = await this.gh?.(args, stdin);
    if (answer?.code !== 0) {
      throw new Error(`gh ${args.slice(0, 2).join(' ')} did not work there`);
    }
  }

  private async token(): Promise<string | LoginBlock> {
    const answer = await this.gh?.(['auth', 'token', ...HOST]);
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
          reason: 'GitHub CLI is not signed in on this Mac.',
          fix: 'gh auth login',
        };
  }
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
      processes,
    });
}
