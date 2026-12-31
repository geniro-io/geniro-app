import { z } from 'zod';

import type { CardQuestion } from '../agents/adapters/adapter.types';

/** An older message is not run by itself: its sender is asked first. */
export const TRIGGER_STALE_MS = 10 * 60_000;

/** The place of messages written to the bot itself rather than in a channel. */
export const DIRECT_PLACE = 'direct';

export const TriggerSourceSchema = z
  .enum(['slack'])
  .meta({ id: 'TriggerSource' });
export type TriggerSource = z.infer<typeof TriggerSourceSchema>;

export const SOURCE_NAME: Record<TriggerSource, string> = { slack: 'Slack' };

const TriggerTeamSchema = z
  .object({ slug: z.string(), name: z.string() })
  .meta({ id: 'TriggerTeam' });

export const TriggerWireSchema = z
  .object({
    id: z.string(),
    source: TriggerSourceSchema,
    team: TriggerTeamSchema.describe('The team it belongs to'),
    runs: TriggerTeamSchema.nullable().describe(
      "The team a message starts now: the project's own one based on `team`, else `team` itself; null when it would start none",
    ),
    problem: z
      .string()
      .nullable()
      .describe('Why a message would start no team, null when it would'),
    projectId: z.string(),
    place: z
      .string()
      .describe('The channel it listens in, or `direct` for direct messages'),
    placeName: z.string(),
    enabled: z.boolean(),
    createdAt: z.string(),
  })
  .meta({ id: 'Trigger' });
export type TriggerWire = z.infer<typeof TriggerWireSchema>;

/**
 * One chat Electron main starts, as it does a schedule's fire.
 *
 * TWIN PARSER: `DueStart` in `apps/ui/src/main/trigger-conductor.ts`.
 */
export const DueTriggerStartSchema = z
  .object({
    startId: z.string(),
    triggerId: z.string(),
    name: z.string(),
    projectId: z.string(),
    folder: z.string(),
    branch: z.string(),
  })
  .meta({ id: 'DueTriggerStart' });
export type DueTriggerStart = z.infer<typeof DueTriggerStartSchema>;

export interface TriggerSender {
  workspaceId: string;
  userId: string;
}

/** A conversation at the source: one chat of Geniro's answers in it. */
export interface TriggerThreadRef {
  placeId: string;
  rootId: string;
}

export interface InboundMessage extends TriggerThreadRef {
  source: TriggerSource;
  sender: TriggerSender;
  direct: boolean;
  /** Written to the bot: a direct message or one that names it. Any other counts only in a conversation it already has. */
  addressed: boolean;
  /** The source's id of the event, the same each time it sends it. */
  externalId: string;
  /** The source's id of the message itself, by which it is marked and its thread is read. */
  messageId: string;
  text: string;
  /** Files came with it, which are not passed on. */
  hasFiles: boolean;
  sentAt: Date;
}

/** The source's own Stop, pressed in a conversation. */
export interface InboundStop extends TriggerThreadRef {
  source: TriggerSource;
  sender: TriggerSender;
}

export type PressAction =
  | { kind: 'allow' | 'deny' | 'run' | 'skip' | 'stop' }
  | { kind: 'answer'; picks: readonly (readonly number[])[] };

export interface InboundPress {
  source: TriggerSource;
  sender: TriggerSender;
  placeId: string;
  /** The message the pressed button stands in. */
  messageId: string;
  /** The conversation itself for `stop`. */
  cardId: string;
  action: PressAction;
}

/** What a conversation's chat does now, as its source shows it. */
export type TriggerState = 'working' | 'waiting' | 'idle';

/** On the user's own message: `seen` once Geniro has it, `read` once the agent at work has it. */
export type TriggerMark = 'seen' | 'read';

export interface ProgressStep {
  title: string;
  state: 'open' | 'current' | 'done';
}

/** A message of the thread that was not written to the chat. Every word of it is somebody else's text. */
export interface ThreadRemark {
  messageId: string;
  /** The source's own id of who wrote it, which nobody can choose. */
  authorId: string;
  /** What they call themselves, when the source says it. */
  authorName: string | null;
  text: string;
  files: number;
}

/** What the source draws; every id in it is one a press brings back. */
export type TriggerView =
  | { kind: 'note'; text: string }
  | { kind: 'answer'; text: string }
  | { kind: 'question'; cardId: string; questions: readonly CardQuestion[] }
  | { kind: 'permission'; cardId: string; toolName: string; request: string }
  | { kind: 'stale'; cardId: string; text: string }
  /** `by`: who pressed Stop. */
  | { kind: 'stopped'; by: string; text: string }
  /** `state` and `stopId` stand only where the source has no state and no Stop of its own. */
  | {
      kind: 'progress';
      steps: readonly ProgressStep[];
      state: Exclude<TriggerState, 'idle'> | null;
      stopId: string | null;
    };

export class TriggerPostError extends Error {
  constructor(
    message: string,
    /** Whether the same post may go through later. */
    readonly passing: boolean,
    /** How long the source asked to wait first. */
    readonly retryAfterMs: number | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** A message as the source has it. */
export interface WrittenMessage {
  messageId: string;
  /** By the source's own clock, as {@link InboundMessage.sentAt} is. */
  at: Date;
}

/**
 * Where a source's conversations are written to. One stands for one connection,
 * and nothing is written over one that is no longer the source's own.
 */
export interface TriggerPort {
  readonly source: TriggerSource;
  /** Where the owner has to be from. */
  readonly workspaceId: string;
  /** Whether `view` can be shown there whole; a request cut short is never offered for approval. */
  fits(view: TriggerView): boolean;
  post(thread: TriggerThreadRef, view: TriggerView): Promise<WrittenMessage>;
  update(
    thread: TriggerThreadRef,
    messageId: string,
    view: TriggerView,
  ): Promise<void>;
  remove(thread: TriggerThreadRef, messageId: string): Promise<void>;
  /** The source's own sign that the chat works, with its own Stop. A refusal means it has none here. */
  setState(thread: TriggerThreadRef, state: TriggerState): Promise<void>;
  mark(
    thread: TriggerThreadRef,
    messageId: string,
    mark: TriggerMark,
    on: boolean,
  ): Promise<void>;
  /** What others, and the owner beside the chat, wrote in the thread before `before`, oldest first; none of the bot's own. */
  remarks(
    thread: TriggerThreadRef,
    between: { after: string | null; before: string },
  ): Promise<ThreadRemark[]>;
}

/** TWIN PARSER: `onTriggersChanged` in `apps/ui/src/renderer/daemon-client.ts`; it carries nothing. */
export type TriggersChanged = Record<string, never>;
