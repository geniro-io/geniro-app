import { z } from 'zod';

import { registerSecret } from '../../../diagnostics/utils/redact';
import {
  decoded,
  encoded,
  type LaunchExtras,
  type LoginOffer,
  MachineLogin,
  type MachineLoginTools,
  type MachineRef,
  markOfSecret,
  NO_EXTRAS,
  type SignInAsk,
} from '../../../machines/adapters/machine-login';
import { SetupTokenScreen } from './utils/claude-setup-token.utils';

const TOKEN_ENV = 'CLAUDE_CODE_OAUTH_TOKEN';
/** What `claude setup-token` says of itself; the CLI never tells the day. */
const TOKEN_LIFE_MS = 365 * 24 * 60 * 60_000;
const BUTTON = 'Sign in to Claude';

const grantSchema = z.object({
  token: z.string().min(20).max(1_000),
  until: z.iso.datetime(),
});
export type ClaudeGrant = z.infer<typeof grantSchema>;

/** Runs `claude setup-token` in a terminal of its own; resolves when it ended. */
export type SetupTokenRunner = (options: {
  signal: AbortSignal;
  onOutput: (chunk: string) => void;
}) => Promise<void>;

/**
 * A token for a year, made by the CLI itself on the user's Mac and shared by
 * every machine: nothing in it is renewed, so machines never get in each
 * other's way.
 */
export class ClaudeMachineLogin extends MachineLogin<ClaudeGrant> {
  readonly id = 'claude';
  readonly title = 'Claude';
  readonly lacks = 'claude.ai connectors';
  readonly everyServer = true;
  readonly vendor = {
    account: 'Claude',
    vendor: 'Anthropic',
    endUrl: null,
    endWhere: 'in the settings of your account on claude.ai',
  };
  protected readonly grantSchema = grantSchema;
  protected override readonly outranking = [TOKEN_ENV];

  constructor(
    tools: MachineLoginTools,
    works: () => Promise<boolean | null>,
    private readonly runSetupToken: SetupTokenRunner,
    private readonly now: () => number = Date.now,
  ) {
    super(tools, works);
  }

  async offer(): Promise<LoginOffer> {
    const token = await this.issued();
    return token === null
      ? { kind: 'ask', button: BUTTON, why: null }
      : { kind: 'ready', mark: this.markOf(token), until: token.until };
  }

  async grant(_machine: MachineRef, ask: SignInAsk): Promise<ClaudeGrant> {
    const known = await this.issued();
    if (known !== null && !ask.renew) {
      return known;
    }
    const token = await this.newToken(ask);
    await this.given.write(this.id, encoded(token));
    return token;
  }

  override async refused(mark: string | null): Promise<void> {
    const token = await this.issued();
    if (token !== null && this.markOf(token) === mark) {
      await this.given.delete(this.id);
    }
  }

  protected markOf({ token }: ClaudeGrant): string {
    return markOfSecret(token);
  }

  protected override async settle(grant: ClaudeGrant): Promise<ClaudeGrant> {
    registerSecret(grant.token, 'Claude token');
    return grant;
  }

  protected override launchWith(grant: ClaudeGrant | null): LaunchExtras {
    if (grant === null) {
      return NO_EXTRAS;
    }
    registerSecret(grant.token, 'Claude token');
    return { args: [], env: { [TOKEN_ENV]: grant.token } };
  }

  /** The token this Mac gives out, while it has a day left. */
  private async issued(): Promise<ClaudeGrant | null> {
    const stored = grantSchema.safeParse(
      decoded(await this.given.read(this.id)),
    );
    if (!stored.success || Date.parse(stored.data.until) <= this.now()) {
      return null;
    }
    registerSecret(stored.data.token, 'Claude token');
    return stored.data;
  }

  private async newToken(ask: SignInAsk): Promise<ClaudeGrant> {
    const screen = new SetupTokenScreen();
    const failed = new AbortController();
    ask.waits();
    try {
      let drawn = Promise.resolve();
      await this.runSetupToken({
        signal: AbortSignal.any([ask.signal, failed.signal]),
        onOutput: (chunk) => {
          drawn = drawn.then(async () => {
            await screen.write(chunk);
            const problem = screen.problem();
            if (problem !== null) {
              failed.abort(
                new Error(
                  `Claude could not finish the sign-in: ${problem}. Start it again.`,
                ),
              );
            }
          });
        },
      });
      await drawn;
      const token = screen.token();
      if (token === null) {
        throw new Error(endedEarly(screen.lastWords()));
      }
      registerSecret(token, 'Claude token');
      return {
        token,
        until: new Date(this.now() + TOKEN_LIFE_MS).toISOString(),
      };
    } finally {
      screen.dispose();
    }
  }
}

function endedEarly(words: string | null): string {
  return [
    'Claude ended the sign-in before it was finished',
    words === null ? ' and did not say why.' : `. It said: “${words}”`,
    ' Start it again, or check Claude in Settings → Agent apps.',
  ].join('');
}
