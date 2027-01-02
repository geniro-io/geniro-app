import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { ChatApprovalMode } from '../../agents/chat.types';
import type { AgentKind } from '../../runs/runs.types';
import type { ScheduleRepeatKind } from '../schedules.types';

/**
 * A project's prompt run at a set time or cadence: each fire opens a new chat
 * in its own worktree. Deleted with its project; its fires stay as history.
 */
@Entity({ tableName: 'schedules' })
export class Schedule extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', index: true })
  projectId!: string;

  @Property({ type: 'text' })
  name!: string;

  @Property({ type: 'text' })
  prompt!: string;

  @Property({ type: 'string', nullable: true })
  agentKind: AgentKind | null = null;

  @Property({ type: 'string', nullable: true })
  teamSlug: string | null = null;

  /** A saved agent (`agents/<id>.agent.yaml`) instead of a team or a bare CLI. */
  @Property({ type: 'string', nullable: true })
  agentId: string | null = null;

  @Property({ type: 'string', nullable: true })
  model: string | null = null;

  @Property({ type: 'string', nullable: true })
  effort: string | null = null;

  @Property({ type: 'string', nullable: true })
  contextWindow: string | null = null;

  /** JSON `{parameterId: value}`, as a project row stores it. */
  @Property({ type: 'text', nullable: true })
  modelParameters: string | null = null;

  @Property({ type: 'string', nullable: true })
  approval: ChatApprovalMode | null = null;

  @Property({ type: 'string', nullable: true })
  configDir: string | null = null;

  /** Where its runs work (`RunPlaceSchema`); null says nothing. */
  @Property({ type: 'text', nullable: true })
  location: string | null = null;

  @Property({ type: 'string' })
  repeatKind!: ScheduleRepeatKind;

  @Property({ type: 'string', nullable: true })
  repeatTime: string | null = null;

  @Property({ type: 'string', nullable: true })
  repeatDate: string | null = null;

  @Property({ type: 'integer', nullable: true })
  repeatWeekday: number | null = null;

  @Property({ type: 'integer', nullable: true })
  repeatEveryHours: number | null = null;

  @Property({ type: 'boolean', default: true })
  enabled: boolean = true;

  @Property({ type: 'string', nullable: true })
  pausedReason: 'failures' | null = null;

  @Property({ type: 'integer', default: 0 })
  failureStreak: number = 0;

  @Property({ type: DateTimeType, nullable: true, index: true })
  nextFireAt: Date | null = null;

  /**
   * The time zone `nextFireAt` was computed in. A different zone at the next
   * look means the Mac moved, and the wall time is computed again.
   */
  @Property({ type: 'string', nullable: true })
  nextFireZone: string | null = null;

  /** The first fire of the current missed streak; null when none stands. */
  @Property({ type: DateTimeType, nullable: true })
  missedDueAt: Date | null = null;

  @Property({ type: 'integer', default: 0 })
  missedCount: number = 0;

  @Property({ type: DateTimeType, nullable: true })
  missedNotifiedAt: Date | null = null;

  @Property({ type: DateTimeType, nullable: true })
  pausedNotifiedAt: Date | null = null;
}
