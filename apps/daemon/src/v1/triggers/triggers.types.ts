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
  externalId: string;
  text: string;
  /** Files came with it, which are not passed on. */
  hasFiles: boolean;
  sentAt: Date;
}

export type PressAction =
  | { kind: 'allow' | 'deny' | 'run' | 'skip' }
  | { kind: 'answer'; picks: readonly (readonly number[])[] };

export interface InboundPress {
  source: TriggerSource;
  sender: TriggerSender;
  placeId: string;
  /** The message the pressed button stands in. */
  messageId: string;
  cardId: string;
  action: PressAction;
}

/** What the source draws; every id in it is one a press brings back. */
export type TriggerView =
  | { kind: 'note'; text: string }
  | { kind: 'answer'; text: string }
  | { kind: 'question'; cardId: string; questions: readonly CardQuestion[] }
  | { kind: 'permission'; cardId: string; toolName: string; request: string }
  | { kind: 'stale'; cardId: string; text: string };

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
}

/** TWIN PARSER: `onTriggersChanged` in `apps/ui/src/renderer/daemon-client.ts`; it carries nothing. */
export type TriggersChanged = Record<string, never>;
