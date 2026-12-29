import { z } from 'zod';

import type {
  InboundMessage,
  InboundPress,
} from '../../triggers/triggers.types';
import { pressOf } from './slack-blocks';
import { typedText } from './slack-text';

const EventSchema = z.object({
  team_id: z.string(),
  authorizations: z.array(z.object({ user_id: z.string() })).optional(),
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
  const parsed = EventSchema.safeParse(payload);
  const authorized = parsed.data?.authorizations ?? [];
  return (
    authorized.length > 0 &&
    !authorized.some((bot) => bot.user_id === botUserId)
  );
}

/** A person's own message to the bot: a direct one or a mention. Null for every other event. */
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
  if (
    (!direct && event.type !== 'app_mention') ||
    event.bot_id !== undefined ||
    event.user === botUserId ||
    (event.subtype !== undefined && event.subtype !== 'file_share')
  ) {
    return null;
  }
  return {
    source: 'slack',
    sender: { workspaceId: event.user_team ?? teamId, userId: event.user },
    direct,
    placeId: event.channel,
    rootId: event.thread_ts ?? event.ts,
    externalId: `slack:${teamId}:${event.channel}:${event.ts}`,
    text: typedText(event.text, botUserId),
    sentAt: writtenAt(event.ts),
    hasFiles: (event.files ?? []).length > 0,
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
