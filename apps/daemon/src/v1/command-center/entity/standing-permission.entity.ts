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
 * What the user allowed one thread ahead of time, in words they typed to the
 * manager; threads allowed by one call share a `groupId`.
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

  /** The sentences the user typed, whole. */
  @Property({ type: 'text' })
  words!: string;

  /** The row of the manager's chat they stand in. */
  @Property({ type: 'string' })
  wordsRowId!: string;

  /** `Permit[]` as JSON. */
  @Property({ type: 'text' })
  allows!: string;

  @Property({ type: DateTimeType })
  expiresAt!: Date;

  @Property({ type: DateTimeType, nullable: true })
  endedAt: Date | null = null;

  @Property({ type: 'string', nullable: true })
  endedBy: PermissionEnd | null = null;

  /** `PermissionAnswer[]` as JSON: every question answered under it, oldest first. */
  @Property({ type: 'text' })
  answers!: string;
}
