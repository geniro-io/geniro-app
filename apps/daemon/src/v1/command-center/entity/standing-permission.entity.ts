import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { PermissionEnd } from '../command-center.types';

/**
 * The user let one thread go on without them, in a message they typed to the
 * manager; threads that one message let go on share a `groupId`.
 */
@Entity({ tableName: 'standing_permissions' })
@Index({ properties: ['threadRunId', 'endedAt'] })
export class StandingPermission extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', index: true })
  groupId!: string;

  @Property({ type: 'string', index: true })
  managerRunId!: string;

  @Property({ type: 'string' })
  threadRunId!: string;

  /** The thread's handle when it was given, by which the words may name it. */
  @Property({ type: 'string' })
  handle!: string;

  /** The user's whole message. */
  @Property({ type: 'text' })
  words!: string;

  /** The newest row of the manager's chat they stand in. */
  @Property({ type: 'string' })
  wordsRowId!: string;

  @Property({ type: DateTimeType })
  expiresAt!: Date;

  /** The machine the thread runs on, and its name then: both outlive a copy of the chat and the machine in the list. Null for this Geniro. */
  @Property({ type: 'string', nullable: true })
  machineId: string | null = null;

  @Property({ type: 'text', nullable: true })
  machineName: string | null = null;

  /** Nobody knows yet whether the thread's Geniro took it. */
  @Property({ type: 'boolean', default: false })
  unconfirmed: boolean = false;

  /** When it was asked to end, and by whom. It ends when the thread's Geniro took the word, or by its time. */
  @Property({ type: DateTimeType, nullable: true })
  endAskedAt: Date | null = null;

  @Property({ type: 'string', nullable: true })
  endAskedBy: PermissionEnd | null = null;

  @Property({ type: DateTimeType, nullable: true })
  endedAt: Date | null = null;

  @Property({ type: 'string', nullable: true })
  endedBy: PermissionEnd | null = null;
}
