import { z } from 'zod';

import type {
  InboundMessage,
  InboundPress,
  InboundStop,
  ThreadRemark,
} from '../../triggers/triggers.types';
import type { SlackReply } from '../services/slack-api.client';
import { pressOf } from './slack-blocks';
import { typedText } from './slack-text';

const EnvelopeSchema = z.object({
  authorizations: z.array(z.object({ user_id: z.string() })).optional(),
});

const StopSchema = z.object({
  team_id: z.string(),
  event: z.object({
    type: z.literal('agent_session_stopped'),
    channel: z.string(),
    thread_ts: z.string(),
    user: z.string(),
  }),
});

const EventSchema = z.object({
  team_id: z.string(),
  event: z.object({
    type: z.string(),
    subtype: z.string().optional(),
    channel_type: z.string().optional(),
    bot_id: z.string().optional(),
    user: z.string(),
    /** The author's own workspace, when it is not the one that received the message. */
    user_team: z.string().optional(),
    text: z.string().default(''),
    ts: z.string(),
    thread_ts: z.string().optional(),
    channel: z.string(),
    files: z.array(z.unknown()).optional(),
  }),
});

const PressSchema = z.object({
  type: z.literal('block_actions'),
  user: z.object({ id: z.string(), team_id: z.string().optional() }),
  team: z.object({ id: z.string() }).nullable(),
  container: z.object({
    message_ts: z.string(),
    channel_id: z.string(),
  }),
  state: z
    .object({
      values: z.record(z.string(), z.record(z.string(), z.unknown())),
    })
    .optional(),
  actions: z
    .array(z.object({ action_id: z.string(), value: z.string().optional() }))
    .min(1),
});

/** When a message was written, by Slack's own clock: its id is that time. */
export function writtenAt(ts: string): Date {
  return new Date(Number(ts) * 1000);
}

/** Whether Slack sent this to another app's bot, so the two tokens belong to different apps. */
export function isForAnotherBot(payload: unknown, botUserId: string): boolean {
  const parsed = EnvelopeSchema.safeParse(payload);
  const authorized = parsed.data?.authorizations ?? [];
  return (
    authorized.length > 0 &&
    !authorized.some((bot) => bot.user_id === botUserId)
  );
}

/** The subtypes of a message a person typed; every other one is Slack's own notice or a bot's. */
const TYPED: ReadonlySet<string | undefined> = new Set([
  undefined,
  'file_share',
  'thread_broadcast',
]);

/**
 * A person's own message: a direct one, a mention, or a reply in a channel's
 * thread, which counts only where the bot already works. Null for every other
 * event. A mention in a channel comes twice, as both, under one id.
 */
export function messageOf(
  payload: unknown,
  botUserId: string,
): InboundMessage | null {
  const parsed = EventSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  const { team_id: teamId, event } = parsed.data;
  const direct = event.type === 'message' && event.channel_type === 'im';
  const addressed = direct || event.type === 'app_mention';
  const reply =
    event.type === 'message' &&
    (event.channel_type === 'channel' || event.channel_type === 'group') &&
    event.thread_ts !== undefined &&
    event.thread_ts !== event.ts;
  if (
    (!addressed && !reply) ||
    event.bot_id !== undefined ||
    event.user === botUserId ||
    !TYPED.has(event.subtype)
  ) {
    return null;
  }
  return {
    source: 'slack',
    sender: { workspaceId: event.user_team ?? teamId, userId: event.user },
    direct,
    addressed,
    placeId: event.channel,
    rootId: event.thread_ts ?? event.ts,
    externalId: `slack:${teamId}:${event.channel}:${event.ts}`,
    messageId: event.ts,
    text: typedText(event.text, botUserId),
    sentAt: writtenAt(event.ts),
    hasFiles: (event.files ?? []).length > 0,
  };
}

/** Somebody else's message in a thread, or the owner's own beside the bot; null for the bot's and for Slack's notices. */
export function remarkOf(
  reply: SlackReply,
  botUserId: string,
): ThreadRemark | null {
  const { ts, subtype, user, bot_id: botId, text, attachments, files } = reply;
  const authorId = user ?? botId;
  if (
    authorId === undefined ||
    user === botUserId ||
    (!TYPED.has(subtype) && subtype !== 'bot_message')
  ) {
    return null;
  }
  const { user_profile: person, bot_profile: bot, username } = reply;
  const written =
    typedText(text, botUserId) ||
    (attachments ?? []).flatMap(({ fallback }) => fallback ?? []).join('\n');
  const attached = files?.length ?? 0;
  return written === '' && attached === 0
    ? null
    : {
        messageId: ts,
        authorId,
        authorName:
          person?.display_name ||
          person?.real_name ||
          bot?.name ||
          username ||
          null,
        text: written,
        files: attached,
      };
}

/** Slack's own Stop on the sign that the bot works; null for anything else. */
export function stopOf(payload: unknown): InboundStop | null {
  const parsed = StopSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  const { team_id: workspaceId, event } = parsed.data;
  return {
    source: 'slack',
    sender: { workspaceId, userId: event.user },
    placeId: event.channel,
    rootId: event.thread_ts,
  };
}

/** A press on one of Geniro's own buttons; null for anything else. */
export function buttonPressOf(payload: unknown): InboundPress | null {
  const parsed = PressSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  const { user, team, container, state, actions } = parsed.data;
  const [{ action_id: actionId, value }] = actions as [
    (typeof actions)[number],
  ];
  const action = pressOf(actionId, state?.values ?? {});
  const workspaceId = user.team_id ?? team?.id;
  return action === null || value === undefined || workspaceId === undefined
    ? null
    : {
        source: 'slack',
        sender: { workspaceId, userId: user.id },
        placeId: container.channel_id,
        messageId: container.message_ts,
        cardId: value,
        action,
      };
}
