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

  /** When it was to end, and by whom; it stands until the thread's Geniro took the word. */
  @Property({ type: DateTimeType, nullable: true })
  endAskedAt: Date | null = null;

  @Property({ type: 'string', nullable: true })
  endAskedBy: PermissionEnd | null = null;

  @Property({ type: DateTimeType, nullable: true })
  endedAt: Date | null = null;

  @Property({ type: 'string', nullable: true })
  endedBy: PermissionEnd | null = null;
}
