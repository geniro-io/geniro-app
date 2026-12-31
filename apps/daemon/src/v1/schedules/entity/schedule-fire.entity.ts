import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { ScheduleFireState } from '../schedules.types';

/**
 * One time a schedule came due, or was run by hand: started, skipped, missed
 * or failed. Kept as the schedule's history after the schedule is deleted.
 */
@Entity({ tableName: 'schedule_fires' })
export class ScheduleFire extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', index: true })
  scheduleId!: string;

  @Property({ type: DateTimeType })
  dueAt!: Date;

  @Property({ type: 'string' })
  state!: ScheduleFireState;

  @Property({ type: 'text', nullable: true })
  reason: string | null = null;

  /** The technical text behind {@link reason}, for a Details press. */
  @Property({ type: 'text', nullable: true })
  detail: string | null = null;

  @Property({ type: 'string', nullable: true, index: true })
  runId: string | null = null;

  /**
   * The id its chat was asked under on another machine, written before the ask
   * leaves; {@link runId} is null until that chat is known to be there.
   */
  @Property({ type: 'string', nullable: true })
  askedRunId: string | null = null;

  /** The words that chat was asked to open with, kept while its answer is awaited: the schedule may be edited since. */
  @Property({ type: 'text', nullable: true })
  askedPrompt: string | null = null;

  @Property({ type: 'string', nullable: true })
  branch: string | null = null;

  /** The `ApprovedRun` a claimed fire was approved as, as JSON; null for the clock's and the user's own. */
  @Property({ type: 'text', nullable: true })
  approvedRun: string | null = null;

  /** How many fires a missed row stands for. */
  @Property({ type: 'integer', default: 0 })
  missedCount: number = 0;
}
