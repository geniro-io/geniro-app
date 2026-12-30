import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { SLACK_API_URL, type SlackChannel } from '../slack.types';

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

const WORDS: Record<string, string> = {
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
  ) {
    super(
      WORDS[code] ??
        (passing ? 'Slack did not answer' : `Slack refused: ${code}`),
    );
  }
}

const AnswerSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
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
  constructor(@Inject(SLACK_API_URL) private readonly baseUrl: string) {}

  async identity(botToken: string): Promise<SlackIdentity> {
    const { body, scopes } = await this.call('auth.test', botToken, {});
    const identity = read(IdentitySchema, body);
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
    const { url } = read(z.object({ url: z.string() }), body);
    if (!this.isSlackSocket(url)) {
      throw new SlackApiError('unexpected_address', false);
    }
    return url;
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
      const answer = read(ChannelsSchema, body);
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
    return read(z.object({ ts: z.string() }), body).ts;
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
      const answer = read(RepliesSchema, body);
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
    token: string,
    fields: Record<string, string>,
  ): Promise<{ body: unknown; scopes: string[] | null }> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${this.baseUrl}/${method}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: new URLSearchParams(fields),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch {
      throw new SlackApiError('unreachable', true);
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      throw new SlackApiError(
        'ratelimited',
        true,
        Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
      );
    }
    if (response.status >= 500) {
      throw new SlackApiError('service_unavailable', true);
    }
    const body = parsed(text);
    const { ok, error = 'unknown_error' } = read(AnswerSchema, body);
    if (!ok) {
      throw new SlackApiError(error, PASSING.has(error));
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

  private isSlackSocket(address: string): boolean {
    const own = new URL(this.baseUrl);
    const url = URL.canParse(address) ? new URL(address) : null;
    return own.protocol === 'https:'
      ? url?.protocol === 'wss:' && url.hostname.endsWith('.slack.com')
      : url?.hostname === own.hostname;
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new SlackApiError('unexpected_answer', true);
  }
  return parsed.data;
}
