import { join } from 'node:path';

import { z } from 'zod';

import { registerSecret } from '../../../diagnostics/utils/redact';
import {
  decoded,
  encoded,
  type LaunchExtras,
  LoginNotAllowedError,
  type LoginOffer,
  MachineLogin,
  type MachineLoginTools,
  type MachineRef,
  type SignInAsk,
} from '../../../machines/adapters/machine-login';
import { awaitBrowserReturn } from '../../../machines/utils/browser-return';
import { CODEX_CONFIG_FLAG } from './codex.const';
import {
  allowsPlan,
  authorizeUrl,
  type ChatGptAccount,
  type ChatGptEndpoints,
  type ChatGptTokens,
  endpointsSchema,
  errorCode,
  hostIdOf,
  inBrackets,
  isSpent,
  keysSchema,
  type KnownClient,
  newAttempt,
  readIdToken,
  readReturn,
  tokensSchema,
} from './utils/chatgpt-oauth.utils';

export const CHATGPT_ISSUER = 'https://auth.openai.com';
export const CHATGPT_API = 'https://api.openai.com/v1';
export const CODEX_PLAN_PROVIDER = 'geniro_chatgpt';

const CALLBACK_PATH = '/auth/callback';
const BUTTON = 'Continue with ChatGPT';
const REQUEST_TIMEOUT_MS = 20_000;
/** Longer than codex goes between two asks, so a token it was given never ends in its hands. */
const RENEW_AHEAD_MS = 10 * 60_000;
const HELPER_EVERY_MS = 5 * 60_000;
const HELPER_TIMEOUT_MS = 30_000;
/** What OpenAI answers a good code of a registration that may not use the plan, or not yet. */
const REFUSED_GRANT = 'invalid_grant';
const REFUSED_TWICE =
  'OpenAI refused this account twice. It may need a Plus or Pro plan.';
const NOT_ALLOWED =
  'OpenAI does not let this ChatGPT account be used this way. Sign in to Codex on each server instead.';

/** Https, or this computer: a stand plays the vendor there. */
const vendorUrl = z.url().refine((text) => {
  const { protocol, hostname } = new URL(text);
  return protocol === 'https:' || hostname === '127.0.0.1';
});
const grantSchema = z.object({
  issuer: vendorUrl,
  api: vendorUrl,
  clientId: z.string().min(1),
  accessToken: z.string().min(10),
  refreshToken: z.string().min(10),
  expiresAt: z.iso.datetime(),
});
export type CodexGrant = z.infer<typeof grantSchema>;

const accountSchema: z.ZodType<ChatGptAccount> = z.object({
  clientId: z.string().min(1),
  subject: z.string().min(1),
  email: z.string().nullable(),
  idToken: z.string().min(1),
});

export interface CodexMachineLoginOptions {
  userDataDir: string;
  /** OpenAI's own addresses, or a stand's. */
  issuer?: string;
  api?: string;
  fetch?: typeof fetch;
  now?: () => number;
}

/**
 * Sign in with ChatGPT for an app that runs on the user's own machines
 * (developers.openai.com/siwc/token-sharing-open-source). Every machine gets a
 * session of its own and renews it itself; this Mac keeps only which
 * registration the account gave Geniro.
 */
export class CodexMachineLogin extends MachineLogin<CodexGrant> {
  readonly id = 'codex';
  readonly title = 'Codex';
  readonly lacks = 'ChatGPT connectors and pictures';
  readonly everyServer = false;
  /** OpenAI's help names the menu, not an address (help.openai.com/en/articles/20001542). */
  readonly vendor = {
    account: 'ChatGPT',
    vendor: 'OpenAI',
    endUrl: null,
    endWhere:
      'in ChatGPT under Settings → Security and login → Sign in with ChatGPT',
  };
  protected readonly grantSchema = grantSchema;

  private readonly issuer: string;
  private readonly api: string;
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private notAllowed = false;

  constructor(
    tools: MachineLoginTools,
    works: () => Promise<boolean | null>,
    /** The vendor ended this machine's session. */
    private readonly lapsed: () => void,
    private readonly options: CodexMachineLoginOptions,
  ) {
    super(tools, works);
    this.issuer = options.issuer ?? CHATGPT_ISSUER;
    this.api = options.api ?? CHATGPT_API;
    this.fetch = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async offer(): Promise<LoginOffer> {
    return this.notAllowed
      ? { kind: 'unavailable', reason: NOT_ALLOWED, fix: null }
      : { kind: 'ask', button: BUTTON, why: null };
  }

  async grant(machine: MachineRef, ask: SignInAsk): Promise<CodexGrant> {
    const account = await this.account();
    const endpoints = await this.endpoints();
    const hostId = hostIdOf(machine.geniroId);
    let known: KnownClient | null = account;
    let attempt = newAttempt();
    let redirectUri = '';
    const page = (): string =>
      authorizeUrl(endpoints.authorization_endpoint, {
        known,
        hostId,
        redirectUri,
        resource: this.api,
        attempt,
      });
    const granted = Promise.withResolvers<CodexGrant>();
    const back = await awaitBrowserReturn({
      to: { host: '127.0.0.1', port: 0, path: CALLBACK_PATH },
      signal: ask.signal,
      take: async (query) => {
        const returned = readReturn(query, {
          known,
          state: attempt.state,
          issuer: this.issuer,
        });
        if (!returned.ok) {
          throw new Error(returned.problem);
        }
        const { clientId, code } = returned;
        const answer = await this.post(endpoints.token_endpoint, {
          grant_type: 'authorization_code',
          client_id: clientId,
          code,
          code_verifier: attempt.verifier,
          redirect_uri: redirectUri,
          resource: this.api,
        });
        const said: unknown = await answer.json().catch(() => null);
        if (!answer.ok) {
          const why = errorCode(said);
          if (why === REFUSED_GRANT && known === null) {
            // OpenAI's guide: start afresh with the registration it issued. Its page then says what the account lacks.
            known = { clientId };
            attempt = newAttempt();
            return page();
          }
          throw new Error(
            why === REFUSED_GRANT && account === null
              ? REFUSED_TWICE
              : `OpenAI answered ${answer.status} to the sign-in${inBrackets(why)}`,
          );
        }
        const grant = await this.accepted(tokensSchema.parse(said), {
          account,
          clientId,
          nonce: attempt.nonce,
          keysUrl: endpoints.jwks_uri,
        });
        if (ask.signal.aborted) {
          await this.discard(grant);
        }
        granted.resolve(grant);
        return null;
      },
    });
    try {
      redirectUri = `http://127.0.0.1:${back.port}${CALLBACK_PATH}`;
      await ask.open(back.startAt(page()));
      await back.returned;
      return await granted.promise;
    } finally {
      back.close();
    }
  }

  /** What OpenAI gave, once it is proved to be of this account and to open its plan. */
  private async accepted(
    tokens: ChatGptTokens,
    {
      account,
      clientId,
      nonce,
      keysUrl,
    }: {
      account: ChatGptAccount | null;
      clientId: string;
      nonce: string;
      keysUrl: string;
    },
  ): Promise<CodexGrant> {
    const owner = readIdToken(tokens.id_token ?? '', {
      keys: keysSchema.parse(await this.json(keysUrl)),
      issuer: this.issuer,
      clientId,
      nonce,
      now: this.now(),
    });
    if (account !== null && account.subject !== owner.subject) {
      throw new Error('Another ChatGPT account answered in the browser.');
    }
    if (!allowsPlan(tokens)) {
      throw new Error(
        'ChatGPT was not allowed to share your plan with Geniro. Try again and leave that permission on.',
      );
    }
    await this.requireAllowed(tokens.access_token);
    await this.given.write(
      this.id,
      encoded({ clientId, ...owner, idToken: tokens.id_token }),
    );
    return this.grantOf(tokens, {
      issuer: this.issuer,
      api: this.api,
      clientId,
    });
  }

  /** Each machine has a session of its own, so one that reached none is nobody's. */
  override discard(grant: CodexGrant): Promise<void> {
    return this.revoke(grant);
  }

  protected markOf(): null {
    return null;
  }

  protected override async settle(grant: CodexGrant): Promise<CodexGrant> {
    keepOutOfLogs(grant);
    return grant;
  }

  protected override async revoke({
    clientId,
    refreshToken,
    issuer,
  }: CodexGrant): Promise<void> {
    const endpoints = await this.endpoints(issuer);
    const answer = await this.post(endpoints.revocation_endpoint, {
      token: refreshToken,
      token_type_hint: 'refresh_token',
      client_id: clientId,
    });
    if (!answer.ok) {
      throw new Error(`OpenAI answered ${answer.status} to the sign-out`);
    }
  }

  /**
   * The provider is described even where codex signs in by itself: a chat keeps
   * the one it began with, and codex opens none whose provider is not described.
   */
  protected override launchWith(grant: CodexGrant | null): LaunchExtras {
    const key = (name: string, value: unknown): string[] => [
      CODEX_CONFIG_FLAG,
      `model_providers.${CODEX_PLAN_PROVIDER}.${name}=${JSON.stringify(value)}`,
    ];
    const described = [
      ...key('name', 'ChatGPT plan'),
      ...key('wire_api', 'responses'),
    ];
    if (grant === null) {
      return {
        args: [...described, ...key('requires_openai_auth', true)],
        env: {},
      };
    }
    return {
      args: [
        CODEX_CONFIG_FLAG,
        `model_provider="${CODEX_PLAN_PROVIDER}"`,
        ...described,
        ...key('requires_openai_auth', false),
        ...key('supports_websockets', false),
        ...key('base_url', grant.api),
        ...key('auth.command', process.execPath),
        ...key('auth.args', [
          join(__dirname, 'codex-session-token.js'),
          this.options.userDataDir,
        ]),
        ...key('auth.timeout_ms', HELPER_TIMEOUT_MS),
        ...key('auth.refresh_interval_ms', HELPER_EVERY_MS),
      ],
      env: {},
    };
  }

  /** Has the token this machine holds last for a while yet. */
  protected override async lastOn(): Promise<void> {
    const grant = this.grantHeld();
    const left = Date.parse(grant?.expiresAt ?? '') - this.now();
    if (grant === null || left > RENEW_AHEAD_MS) {
      return;
    }
    try {
      await this.exchange(grant);
    } catch (error) {
      // The token in hand still works; the next ask tries again.
      if (!(left > 0)) {
        throw error;
      }
    }
  }

  private async exchange(grant: CodexGrant): Promise<void> {
    const endpoints = await this.endpoints(grant.issuer);
    const answer = await this.post(endpoints.token_endpoint, {
      grant_type: 'refresh_token',
      client_id: grant.clientId,
      refresh_token: grant.refreshToken,
      resource: grant.api,
    });
    const said: unknown = await answer.json().catch(() => null);
    if (!answer.ok) {
      if (isSpent(said)) {
        this.lapsed();
      }
      throw new Error(`OpenAI answered ${answer.status} to the renewal`);
    }
    await this.keep(this.grantOf(tokensSchema.parse(said), grant));
  }

  private grantOf(
    tokens: ChatGptTokens,
    { issuer, api, clientId }: Pick<CodexGrant, 'issuer' | 'api' | 'clientId'>,
  ): CodexGrant {
    const grant: CodexGrant = {
      issuer,
      api,
      clientId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: new Date(this.now() + tokens.expires_in * 1_000).toISOString(),
    };
    keepOutOfLogs(grant);
    return grant;
  }

  private async account(): Promise<ChatGptAccount | null> {
    const stored = accountSchema.safeParse(
      decoded(await this.given.read(this.id)),
    );
    return stored.success ? stored.data : null;
  }

  /** Asks for the list of models: it costs nothing, and an account that may not is refused there. */
  private async requireAllowed(accessToken: string): Promise<void> {
    const answer = await this.request(`${this.api}/models`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    await answer.body?.cancel();
    if (answer.status === 401 || answer.status === 403) {
      this.notAllowed = true;
      throw new LoginNotAllowedError(NOT_ALLOWED);
    }
  }

  private async endpoints(issuer = this.issuer): Promise<ChatGptEndpoints> {
    return endpointsSchema(issuer).parse(
      await this.json(`${issuer}/.well-known/openid-configuration`),
    );
  }

  private async json(url: string): Promise<unknown> {
    const answer = await this.request(url);
    if (!answer.ok) {
      throw new Error(`OpenAI answered ${answer.status}`);
    }
    return answer.json();
  }

  private post(url: string, form: Record<string, string>): Promise<Response> {
    return this.request(url, {
      method: 'POST',
      body: new URLSearchParams(form),
    });
  }

  private async request(
    url: string,
    init: RequestInit = {},
  ): Promise<Response> {
    try {
      return await this.fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(
        'OpenAI did not answer. Check the internet connection and try again.',
        { cause: error },
      );
    }
  }
}

function keepOutOfLogs({ accessToken, refreshToken }: CodexGrant): void {
  registerSecret(accessToken, 'ChatGPT token');
  registerSecret(refreshToken, 'ChatGPT token');
}
