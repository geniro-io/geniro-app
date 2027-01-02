import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type {
  PermissionOver,
  ThreadMessageReason,
  ThreadMessageStatus,
} from '../../agents/chat.types';

/**
 * One message an agent sent to another thread. The durable mailbox: written
 * before anything is delivered, so a message survives a restart, and flipped
 * to `delivered` once a turn took it. `fromRunId` is a plain string and the
 * sender's title is copied, so a message outlives a deleted sender; the rows
 * addressed to a deleted thread go with it (`RunTeardownService`).
 */
@Entity({ tableName: 'thread_messages' })
@Index({ properties: ['toRunId', 'status'] })
@Index({ properties: ['fromRunId', 'toRunId', 'createdAt'] })
@Index({ properties: ['toRunId', 'createdAt'] })
export class ThreadMessage extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  fromRunId!: string;

  @Property({ type: 'text' })
  fromTitle!: string;

  /** The sending member's name; null for a chat's agent. */
  @Property({ type: 'text', nullable: true })
  fromMember: string | null = null;

  /** The sender runs in another Geniro of the user's, where no message from here reaches it. */
  @Property({ type: 'boolean' })
  fromElsewhere: boolean = false;

  /** A sender that is in another Geniro passed on the user's own words. */
  @Property({ type: 'boolean' })
  forUser: boolean = false;

  /** The sender's conversation, owed a note when this message is not delivered. */
  @Property({ type: 'string' })
  fromSessionKey!: string;

  @Index()
  @Property({ type: 'string' })
  toRunId!: string;

  @Property({ type: 'text' })
  text!: string;

  /** Written true and read by nothing: the column is NOT NULL on existing profiles. */
  @Property({ type: 'boolean' })
  wake!: boolean;

  @Property({ type: 'string' })
  status: ThreadMessageStatus = 'waiting';

  /** Why it still waits; null while a wake carrying it is under way. */
  @Property({ type: 'string', nullable: true })
  reason: ThreadMessageReason | null = null;

  /** `ThreadPermission` as JSON: what the user allowed the receiver. */
  @Property({ type: 'text', nullable: true })
  permission: string | null = null;

  /** The thread has {@link permission} already, with a question it was given back, whatever became of this message. */
  @Property({ type: 'boolean', default: false })
  permissionRead: boolean = false;

  /** Set on the word that {@link permission} is over; it waits for the next turn and opens none. */
  @Property({ type: 'string', nullable: true })
  permissionEnded: PermissionOver | null = null;

  /** Names the message to the running turn it was joined into. */
  @Property({ type: 'string', nullable: true })
  deliveryId: string | null = null;

  /** When a wake was last spent on it. */
  @Property({ type: DateTimeType, nullable: true })
  wokeAt: Date | null = null;

  /** How many wakes were spent on it — what the per-thread wake limit sums. */
  @Property({ type: 'integer' })
  wakes: number = 0;

  @Property({ type: DateTimeType, nullable: true })
  deliveredAt: Date | null = null;

  /**
   * Set on a command-center manager's message that expects a reply: until
   * then, the first reply from the receiver wakes the manager past its wake
   * and join budgets, once (`ThreadDeliveryService`).
   */
  @Property({ type: DateTimeType, nullable: true })
  replyCreditUntil: Date | null = null;

  /** When a reply spent {@link replyCreditUntil}; a credit is used at most once. */
  @Property({ type: DateTimeType, nullable: true })
  replyCreditSpentAt: Date | null = null;
}
