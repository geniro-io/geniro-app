import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { TriggerMark } from '../triggers.types';

/**
 * Opens the id of a start, which names its worktree beside those of schedule
 * fires. TWIN: `TRIGGER_START_PREFIX` in `apps/ui/src/main/trigger-conductor.ts`.
 */
export const TRIGGER_START_PREFIX = 'msg-';

/** `stale` waits for its sender's word, `queued` for its chat, `starting` has been taken by the start. */
export type TriggerMessageState =
  'stale' | 'queued' | 'starting' | 'delivered' | 'skipped' | 'failed';

/** One message of the owner's, kept until its chat has it. */
@Entity({ tableName: 'trigger_messages' })
export class TriggerMessage extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = `${TRIGGER_START_PREFIX}${randomUUID()}`;

  @Property({ type: 'string', index: true })
  threadId!: string;

  /** The source's own id of the event, which it sends again when it hears no answer. */
  @Property({ type: 'string', unique: true })
  externalId!: string;

  /** The source's id of the message itself. */
  @Property({ type: 'string', default: '' })
  messageId!: string;

  @Property({ type: 'text' })
  text!: string;

  @Property({ type: DateTimeType })
  sentAt!: Date;

  @Property({ type: 'string', index: true })
  state!: TriggerMessageState;

  /** The question it was written under, which it answers; null for an instruction. */
  @Property({ type: 'string', nullable: true })
  cardId: string | null = null;

  /** When its sender said to run it although it was late. */
  @Property({ type: DateTimeType, nullable: true })
  approvedAt: Date | null = null;

  /** The project and folder its start was handed out with: it starts there or not at all. */
  @Property({ type: 'string', nullable: true })
  projectId: string | null = null;

  @Property({ type: 'text', nullable: true })
  folder: string | null = null;

  /** The id its chat takes, kept before the chat is made, so a stop between the two never makes a second one. */
  @Property({ type: 'string', nullable: true })
  runId: string | null = null;

  /** What stands on it at the source; `none` once it is over and nothing is put there any more, null before the first. */
  @Property({ type: 'string', nullable: true })
  mark: TriggerMark | 'none' | null = null;

  /** Whether its sender was asked since it last became `stale`. */
  @Property({ type: 'boolean', default: false })
  asked: boolean = false;

  /** The source's id of the message its sender was asked in. */
  @Property({ type: 'string', nullable: true })
  askedIn: string | null = null;

  @Property({ type: 'text', nullable: true })
  reason: string | null = null;
}
