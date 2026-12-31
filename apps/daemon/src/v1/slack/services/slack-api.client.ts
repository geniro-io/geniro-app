import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import {
  SLACK_API_URL,
  type SlackChannel,
  type SlackCompanyKey,
  type SlackTokens,
} from '../slack.types';
import { registerCompanyKey, registerTokens } from './slack-secrets.service';

const TIMEOUT_MS = 10_000;
const CHANNEL_PAGES = 10;
const REPLY_PAGES = 10;

/** Refusals of a reaction that stands, or is gone, already. */
const AS_ASKED: ReadonlySet<string> = new Set([
  'already_reacted',
  'no_reaction',
]);

/** Refusals that end the connection: the tokens themselves are no good any more. */
export const TOKEN_GONE: ReadonlySet<string> = new Set([
  'invalid_auth',
  'not_authed',
  'account_inactive',
  'token_revoked',
  'token_expired',
]);

/** Refusals that say nothing about the request itself. */
const PASSING: ReadonlySet<string> = new Set([
  'ratelimited',
  'rate_limited',
  'internal_error',
  'fatal_error',
  'service_unavailable',
  'request_timeout',
]);

const OWN_TROUBLE = 'Slack has a problem of its own right now';

const WORDS: Record<string, string> = {
  unreachable: 'Slack did not answer',
  unexpected_answer: 'Slack gave an answer Geniro does not understand',
  ratelimited: 'Slack asked to wait',
  rate_limited: 'Slack asked to wait',
  internal_error: OWN_TROUBLE,
  fatal_error: OWN_TROUBLE,
  service_unavailable: OWN_TROUBLE,
  request_timeout: 'Slack did not get the whole request',
  invalid_auth: 'Slack does not accept this token',
  not_authed: 'Slack does not accept this token',
  not_allowed_token_type: 'this is the wrong kind of Slack token',
  account_inactive: 'the Slack app was removed from the workspace',
  token_revoked: 'the Slack token was revoked',
  token_expired: 'the Slack token has expired',
  missing_scope: 'the Slack app lacks a permission it needs',
  not_in_channel: 'the bot is not in this channel',
  channel_not_found: 'the bot cannot see this channel',
  is_archived: 'the Slack channel is archived',
};

export class SlackApiError extends Error {
  constructor(
    readonly code: string,
    /** Whether the same call may be answered later. */
    readonly passing: boolean,
    readonly retryAfterMs: number | null = null,
    /** Slack's page where the user can do by hand what was refused. */
    readonly page: string | null = null,
    /** What was asked for. */
    readonly method: string | null = null,
  ) {
    super(WORDS[code] ?? `Slack refused: ${code}`);
  }
}

const AnswerSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  oauth_authorize_url: z.string().optional().catch(undefined),
});

const IdentitySchema = z.object({
  team: z.string(),
  team_id: z.string(),
  user: z.string(),
  user_id: z.string(),
});

const ChannelsSchema = z.object({
  channels: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      is_private: z.boolean().optional(),
    }),
  ),
  response_metadata: z.object({ next_cursor: z.string() }).partial().optional(),
});

const RepliesSchema = z.object({
  messages: z.array(
    z.object({
      ts: z.string(),
      subtype: z.string().optional(),
      user: z.string().optional(),
      bot_id: z.string().optional(),
      username: z.string().optional(),
      user_profile: z
        .object({ display_name: z.string(), real_name: z.string() })
        .partial()
        .optional(),
      bot_profile: z.object({ name: z.string() }).partial().optional(),
      text: z.string().default(''),
      attachments: z
        .array(z.object({ fallback: z.string().optional() }))
        .optional(),
      files: z.array(z.unknown()).optional(),
    }),
  ),
  response_metadata: z.object({ next_cursor: z.string() }).partial().optional(),
});
export type SlackReply = z.infer<typeof RepliesSchema>['messages'][number];

const UserKeySchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
});

const SignInSchema = z.object({
  team: z.object({ id: z.string() }),
  authed_user: UserKeySchema.extend({ id: z.string() }),
});

const RenewedSchema = z.union([
  z.object({ authed_user: UserKeySchema }).transform((it) => it.authed_user),
  UserKeySchema,
]);

const InstalledSchema = z.object({
  api_access_tokens: z.object({
    bot_access_token: z.string().min(1),
    app_level_token: z.string().min(1),
  }),
});

/** Who signed in through a company app, and the key it was given for them. */
export interface SlackSignIn {
  teamId: string;
  userId: string;
  key: SlackCompanyKey;
}

export type SlackSessionStatus = 'processing' | 'suspended' | 'active';

export interface SlackIdentity {
  teamId: string;
  teamName: string;
  botUserId: string;
  botName: string;
  /** What the app may do, as Slack says it; null when it does not say. */
  scopes: string[] | null;
}

/** Slack's Web API, only the calls Geniro makes. Never follows a redirect and never quotes a token. */
@Injectable()
export class SlackApiClient {
  private readonly logger = new Logger(SlackApiClient.name);

  constructor(@Inject(SLACK_API_URL) private readonly baseUrl: string) {}

  async identity(botToken: string): Promise<SlackIdentity> {
    const { body, scopes } = await this.call('auth.test', botToken, {});
    const identity = this.read('auth.test', IdentitySchema, body);
    return {
      teamId: identity.team_id,
      teamName: identity.team,
      botUserId: identity.user_id,
      botName: identity.user,
      scopes,
    };
  }

  /** A one-time address for one connection. It is a credential: never log it. */
  async socketUrl(appToken: string): Promise<string> {
    const { body } = await this.call('apps.connections.open', appToken, {});
    const { url } = this.read(
      'apps.connections.open',
      z.object({ url: z.string() }),
      body,
    );
    if (!this.isSlackSocket(url)) {
      throw new SlackApiError('unexpected_address', false);
    }
    return url;
  }

  /** Slack's page where a person lets a company app act for them. */
  authorizeUrl(fields: Record<string, string>): string {
    const url = new URL('/oauth/v2/authorize', this.baseUrl);
    url.search = new URLSearchParams(fields).toString();
    return url.toString();
  }

  /** Trade the code of a sign-in for its key. PKCE stands in for the client secret, which Geniro never has. */
  async signIn(exchange: {
    clientId: string;
    code: string;
    verifier: string;
    redirectUri: string;
  }): Promise<SlackSignIn> {
    const { body } = await this.call('oauth.v2.access', null, {
      client_id: exchange.clientId,
      code: exchange.code,
      code_verifier: exchange.verifier,
      redirect_uri: exchange.redirectUri,
    });
    const { team, authed_user: user } = this.read(
      'oauth.v2.access',
      SignInSchema,
      body,
    );
    return { teamId: team.id, userId: user.id, key: keyOf(user) };
  }

  /** A fresh key for one that runs out; the refresh token given is spent by it. */
  async renewKey(clientId: string, refresh: string): Promise<SlackCompanyKey> {
    const { body } = await this.call('oauth.v2.access', null, {
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });
    return keyOf(this.read('oauth.v2.access', RenewedSchema, body));
  }

  /** An answer without `revoked` is no word that the token ended. */
  async revoke(key: string): Promise<void> {
    const { body } = await this.call('auth.revoke', key, {});
    if (!z.object({ revoked: z.literal(true) }).safeParse(body).success) {
      throw this.failed('auth.revoke', 'not_revoked', { passing: true });
    }
  }

  /** The id of the app made. Its client and signing secrets are in the answer too, and are left there unread. */
  async createApp(key: string, manifest: object): Promise<string> {
    const { body } = await this.call('apps.manifest.create', key, {
      manifest: JSON.stringify(manifest),
    });
    return this.read(
      'apps.manifest.create',
      z.object({ app_id: z.string() }),
      body,
    ).app_id;
  }

  /** Install an app the company app controls; where an admin has to approve it, the call asks them and is refused. */
  async installApp(key: string, appId: string): Promise<SlackTokens> {
    const { body } = await this.call('apps.managedInstall', key, {
      app_id: appId,
      request_approval: 'true',
    });
    const { api_access_tokens: given } = this.read(
      'apps.managedInstall',
      InstalledSchema,
      body,
    );
    const tokens = {
      appToken: given.app_level_token,
      botToken: given.bot_access_token,
    };
    registerTokens(tokens);
    return tokens;
  }

  async deleteApp(key: string, appId: string): Promise<void> {
    await this.call('apps.manifest.delete', key, { app_id: appId });
  }

  /** Put an app under the company app that once made it, with its owner's key. */
  async takeControl(key: string, appId: string): Promise<void> {
    await this.call('apps.connectManager', key, { app_id: appId });
  }

  /** The company app lets go of an app it made; the app keeps working. */
  async giveControl(key: string, appId: string): Promise<void> {
    await this.call('apps.disconnectManager', key, { app_id: appId });
  }

  /** The channels the bot was added to. */
  async channels(botToken: string): Promise<SlackChannel[]> {
    const found: SlackChannel[] = [];
    let cursor = '';
    for (let page = 0; page < CHANNEL_PAGES; page++) {
      const { body } = await this.call('users.conversations', botToken, {
        types: 'public_channel,private_channel',
        exclude_archived: 'true',
        limit: '200',
        ...(cursor === '' ? {} : { cursor }),
      });
      const answer = this.read('users.conversations', ChannelsSchema, body);
      found.push(
        ...answer.channels.map((channel) => ({
          id: channel.id,
          name: channel.name,
          isPrivate: channel.is_private === true,
        })),
      );
      cursor = answer.response_metadata?.next_cursor ?? '';
      if (cursor === '') {
        break;
      }
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The id of the message written. */
  async post(
    botToken: string,
    message: {
      channel: string;
      threadTs: string;
      text: string;
      blocks: object[];
    },
  ): Promise<string> {
    const { body } = await this.call('chat.postMessage', botToken, {
      channel: message.channel,
      thread_ts: message.threadTs,
      text: message.text,
      blocks: JSON.stringify(message.blocks),
      unfurl_links: 'false',
      unfurl_media: 'false',
    });
    return this.read('chat.postMessage', z.object({ ts: z.string() }), body).ts;
  }

  async update(
    botToken: string,
    message: { channel: string; ts: string; text: string; blocks: object[] },
  ): Promise<void> {
    await this.call('chat.update', botToken, {
      channel: message.channel,
      ts: message.ts,
      text: message.text,
      blocks: JSON.stringify(message.blocks),
    });
  }

  async remove(botToken: string, channel: string, ts: string): Promise<void> {
    await this.call('chat.delete', botToken, { channel, ts });
  }

  async setStatus(
    botToken: string,
    session: { channel: string; threadTs: string; status: SlackSessionStatus },
  ): Promise<void> {
    await this.call('agents.sessions.setStatus', botToken, {
      channel_id: session.channel,
      thread_ts: session.threadTs,
      status: session.status,
    });
  }

  async react(
    botToken: string,
    reaction: { channel: string; ts: string; name: string; on: boolean },
  ): Promise<void> {
    const { channel, ts, name, on } = reaction;
    try {
      await this.call(on ? 'reactions.add' : 'reactions.remove', botToken, {
        channel,
        timestamp: ts,
        name,
      });
    } catch (error) {
      if (!(error instanceof SlackApiError) || !AS_ASKED.has(error.code)) {
        throw error;
      }
    }
  }

  /** The messages of a thread written between two others, oldest first; its first message comes only when `after` is null. */
  async replies(
    botToken: string,
    thread: {
      channel: string;
      threadTs: string;
      after: string | null;
      before: string;
      /** Aborted, no further page is asked for. */
      signal: AbortSignal;
    },
  ): Promise<SlackReply[]> {
    const { channel, threadTs, after, before, signal } = thread;
    const found: SlackReply[] = [];
    let cursor = '';
    for (let page = 0; page < REPLY_PAGES; page++) {
      if (signal.aborted) {
        throw new SlackApiError('unreachable', true);
      }
      const { body } = await this.call('conversations.replies', botToken, {
        channel,
        ts: threadTs,
        latest: before,
        limit: '200',
        ...(after === null ? {} : { oldest: after }),
        ...(cursor === '' ? {} : { cursor }),
      });
      const answer = this.read('conversations.replies', RepliesSchema, body);
      found.push(...answer.messages);
      cursor = answer.response_metadata?.next_cursor ?? '';
      if (cursor === '') {
        break;
      }
    }
    // Slack gives the thread's first message with every page, whatever was asked for.
    return [...new Map(found.map((reply) => [reply.ts, reply])).values()]
      .filter(
        ({ ts }) =>
          Number(ts) < Number(before) &&
          (after === null || Number(ts) > Number(after)),
      )
      .sort((a, b) => Number(a.ts) - Number(b.ts));
  }

  private async call(
    method: string,
    token: string | null,
    fields: Record<string, string>,
  ): Promise<{ body: unknown; scopes: string[] | null }> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${this.baseUrl}/${method}`, {
        method: 'POST',
        headers: token === null ? {} : { authorization: `Bearer ${token}` },
        body: new URLSearchParams(fields),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch {
      throw this.failed(method, 'unreachable', { passing: true });
    }
    const { status } = response;
    if (status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      throw this.failed(method, 'ratelimited', {
        passing: true,
        status,
        retryAfterMs:
          Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
      });
    }
    if (status >= 500) {
      throw this.failed(method, 'service_unavailable', {
        passing: true,
        status,
      });
    }
    const body = parsed(text);
    const {
      ok,
      error = 'unknown_error',
      oauth_authorize_url: page = null,
    } = this.read(method, AnswerSchema, body);
    if (!ok) {
      throw this.failed(method, error, {
        passing: PASSING.has(error),
        status,
        page: page !== null && this.isSlackPage(page) ? page : null,
      });
    }
    return {
      body,
      scopes:
        response.headers
          .get('x-oauth-scopes')
          ?.split(',')
          .map((scope) => scope.trim()) ?? null,
    };
  }

  private read<T>(method: string, schema: z.ZodType<T>, body: unknown): T {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw this.failed(method, 'unexpected_answer', {
        passing: true,
        missed: parsed.error.issues.map(({ path }) => path.join('.')),
      });
    }
    return parsed.data;
  }

  /** The one place a call that came to nothing is written down: what was asked for and Slack's word, never a value it was given or gave. */
  private failed(
    method: string,
    code: string,
    why: {
      passing: boolean;
      status?: number;
      retryAfterMs?: number | null;
      page?: string | null;
      /** The fields of an answer that are not as expected, by name. */
      missed?: string[];
    },
  ): SlackApiError {
    if (!AS_ASKED.has(code)) {
      const more = [
        why.status === undefined ? null : `HTTP ${why.status}`,
        why.missed === undefined
          ? null
          : `not as expected: ${why.missed.join(', ') || 'the whole answer'}`,
      ].filter((part) => part !== null);
      this.logger.warn(
        `Slack ${method}: ${code}${more.length === 0 ? '' : ` (${more.join('; ')})`}`,
      );
    }
    return new SlackApiError(
      code,
      why.passing,
      why.retryAfterMs ?? null,
      why.page ?? null,
      method,
    );
  }

  private isSlackPage(address: string): boolean {
    const own = new URL(this.baseUrl);
    const url = URL.canParse(address) ? new URL(address) : null;
    return own.protocol === 'https:'
      ? url?.protocol === 'https:' &&
          (url.hostname === 'slack.com' || url.hostname.endsWith('.slack.com'))
      : url?.origin === own.origin;
  }

  private isSlackSocket(address: string): boolean {
    const own = new URL(this.baseUrl);
    const url = URL.canParse(address) ? new URL(address) : null;
    return own.protocol === 'https:'
      ? url?.protocol === 'wss:' && url.hostname.endsWith('.slack.com')
      : url?.hostname === own.hostname;
  }
}

function keyOf(user: z.infer<typeof UserKeySchema>): SlackCompanyKey {
  const key = {
    access: user.access_token,
    refresh: user.refresh_token ?? null,
    expiresAt:
      user.expires_in === undefined
        ? null
        : Date.now() + user.expires_in * 1000,
  };
  registerCompanyKey(key);
  return key;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
