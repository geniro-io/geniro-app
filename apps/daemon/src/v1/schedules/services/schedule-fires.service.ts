import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import { environment } from '../../../environments';
import { detailOf } from '../../../utils/error-detail';
import { RunDao } from '../../agents/dao/run.dao';
import { ProjectDao } from '../../projects/dao/project.dao';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import { ScheduleFireDao } from '../dao/schedule-fire.dao';
import type { StartScheduleFireInput } from '../dto/schedules.dto';
import type { Schedule } from '../entity/schedule.entity';
import { ScheduleFire } from '../entity/schedule-fire.entity';
import {
  type ApprovedRun,
  type DueScheduleFire,
  SCHEDULE_MISSED_GRACE_MS,
  type ScheduleFireWire,
} from '../schedules.types';
import {
  dueAfterZoneChange,
  missedFiresBetween,
  nextFireAfter,
} from '../utils/next-fire';
import {
  currentTimeZone,
  scheduleBranchName,
  scheduleTimeLabel,
} from '../utils/schedule-names';
import { ScheduleEventBus } from './schedule-events.bus';
import { ScheduleRunsService } from './schedule-runs.service';
import {
  repeatOf,
  ScheduleChangedException,
  SchedulesService,
  standsAsShown,
  targetOf,
} from './schedules.service';

const SKIPPED_BUSY_REASON = 'previous run still working';

type ApprovalLapsedListener = (
  approved: ApprovedRun,
  scheduleName: string,
  why: ScheduleChangedException,
) => void;

/**
 * What a claimed fire stands on once another press joins it: the newest
 * approval, told to every card. The clock's fire and the user's own press need
 * none, so they drop it.
 */
function joinedApproval(
  waiting: string | null,
  approved: ApprovedRun | null,
): string | null {
  if (waiting === null || approved === null) {
    return null;
  }
  const { cards } = JSON.parse(waiting) as ApprovedRun;
  return JSON.stringify({ ...approved, cards: [...cards, ...approved.cards] });
}

/**
 * When a schedule fires: the clock's claims, Run now, and the start of each
 * claimed fire by Electron main, which cuts its worktree.
 *
 * Every claim and start goes through one in-process queue, so two ticks or a
 * tick and a Run now press never claim the same fire twice; a start also moves
 * the fire from `claimed` with a compare-and-set, so a second start of one
 * fire is refused. One daemon per userData dir makes the queue sufficient.
 */
@Injectable()
export class ScheduleFiresService {
  private readonly logger = new Logger(ScheduleFiresService.name);
  private queue: Promise<unknown> = Promise.resolve();
  /** Fires claimed before this are not a stand's own to start. */
  private readonly launchedAt = new Date();
  private approvalLapsed: ApprovalLapsedListener | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly fireDao: ScheduleFireDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly schedules: SchedulesService,
    private readonly runs: ScheduleRunsService,
    private readonly taskRuns: TaskRunsService,
    private readonly events: ScheduleEventBus,
  ) {}

  /**
   * Claim every fire that has come due, record the ones that cannot start,
   * and hand main the claimed fires to start — those just claimed and those
   * an earlier pass claimed that main has not started yet.
   */
  claimDue(
    now: Date = new Date(),
  ): Promise<{ fires: DueScheduleFire[]; anyEnabled: boolean }> {
    return this.serialized(() => this.claimDueNow(now));
  }

  /** Told when a claimed run is refused because its schedule changed after the approval. */
  onApprovalLapsed(listener: ApprovalLapsedListener): void {
    this.approvalLapsed = listener;
  }

  /**
   * Start a schedule by hand: a claimed fire, unless its last run is still at
   * work. `approved` is a card's approval, which covers the schedule only as
   * the card showed it, now and when the fire starts.
   */
  runNow(
    scheduleId: string,
    approved: ApprovedRun | null = null,
  ): Promise<ScheduleFireWire> {
    return this.serialized(async () => {
      const em = this.em.fork();
      const schedule = await this.schedules.require(scheduleId, em);
      if (approved !== null && !standsAsShown(schedule, approved.shown)) {
        throw new ScheduleChangedException();
      }
      const waiting = await this.fireDao.claimedOf(scheduleId, em);
      if (waiting !== null) {
        waiting.approvedRun = joinedApproval(waiting.approvedRun, approved);
        await em.flush();
        return this.toWire(waiting, new Set());
      }
      const now = new Date();
      if (await this.runs.previousRunBusy(scheduleId, em)) {
        this.record(em, schedule, now, 'skipped', SKIPPED_BUSY_REASON);
        await em.flush();
        this.events.publish({ scheduleId, reason: 'skipped' });
        throw new ConflictException(
          'SCHEDULE_RUN_ACTIVE',
          'the previous run of this schedule is still working',
        );
      }
      const fire = this.record(em, schedule, now, 'claimed', null);
      fire.approvedRun = approved === null ? null : JSON.stringify(approved);
      await em.flush();
      this.events.publish({ scheduleId, reason: 'fired' });
      return this.toWire(fire, new Set());
    });
  }

  /** Start a claimed fire's run in the worktree main cut for it. */
  start(
    fireId: string,
    input: StartScheduleFireInput,
  ): Promise<ScheduleFireWire> {
    return this.serialized(async () => {
      const fire = await this.fireDao.read(fireId);
      if (fire === null) {
        throw new NotFoundException(
          'SCHEDULE_FIRE_NOT_FOUND',
          `no fire ${fireId}`,
        );
      }
      return this.runs.whileStarting(fire.scheduleId, () =>
        this.startNow(fire, input),
      );
    });
  }

  /** Main could not cut the fire's worktree: the fire fails and counts against the schedule. */
  async failed(fireId: string, reason: string): Promise<void> {
    const fire = await this.fireDao.read(fireId);
    if (fire === null) {
      throw new NotFoundException(
        'SCHEDULE_FIRE_NOT_FOUND',
        `no fire ${fireId}`,
      );
    }
    if (
      await this.fireDao.transition(fireId, 'claimed', {
        state: 'failed',
        reason,
      })
    ) {
      await this.countFailure(fire.scheduleId);
    }
  }

  /**
   * Which fires' worktrees main may collect: a fire that is not being
   * started, whose chat is archived or gone — or that opened none. A fire
   * this daemon does not know is not finished: a stray worktree costs disk,
   * a guess costs a run its folder.
   */
  async finishedWorktrees(fireIds: readonly string[]): Promise<string[]> {
    const fires = await this.fireDao.listByIds(fireIds);
    const em = this.em.fork();
    const finished: string[] = [];
    for (const fire of fires) {
      // A fire being claimed or started has no run yet, and its worktree is
      // about to be worked in.
      if (
        fire.state === 'claimed' ||
        (fire.state === 'started' && fire.runId === null)
      ) {
        continue;
      }
      const run =
        fire.runId === null ? null : await this.runDao.getById(fire.runId, em);
      if (run === null || run.archivedAt !== null) {
        finished.push(fire.id);
      }
    }
    return finished;
  }

  async page(
    scheduleId: string,
    before: Date | null,
    limit: number,
  ): Promise<{ fires: ScheduleFireWire[]; more: boolean }> {
    const rows = await this.fireDao.page(scheduleId, before, limit + 1);
    const shown = rows.slice(0, limit);
    const live = await this.runDao.existingIds(
      shown.flatMap((fire) => (fire.runId === null ? [] : [fire.runId])),
    );
    return {
      fires: shown.map((fire) => this.toWire(fire, live)),
      more: rows.length > limit,
    };
  }

  private async claimDueNow(
    now: Date,
  ): Promise<{ fires: DueScheduleFire[]; anyEnabled: boolean }> {
    const em = this.em.fork();
    const zone = currentTimeZone();
    // A stand starts nothing by itself: no schedule comes due there, and only
    // a Run now pressed in this launch is handed out.
    const timed = environment.standMode
      ? []
      : await this.schedules.listTimed(em);
    const changed = new Map<string, 'fired' | 'skipped' | 'missed'>();
    for (const schedule of timed) {
      const repeat = repeatOf(schedule);
      let due = schedule.nextFireAt;
      if (schedule.nextFireZone !== zone) {
        if (due !== null && schedule.nextFireZone !== null) {
          due = dueAfterZoneChange(repeat, due, schedule.nextFireZone, now);
        }
        schedule.nextFireAt = nextFireAfter(repeat, now);
        schedule.nextFireZone = zone;
      }
      if (due === null || due > now) {
        continue;
      }
      if (now.getTime() - due.getTime() > SCHEDULE_MISSED_GRACE_MS) {
        await this.markMissed(
          em,
          schedule,
          due,
          1 + missedFiresBetween(repeat, due, now),
        );
        changed.set(schedule.id, 'missed');
      } else if (
        (await this.fireDao.claimedOf(schedule.id, em)) !== null ||
        (await this.runs.previousRunBusy(schedule.id, em))
      ) {
        this.record(em, schedule, due, 'skipped', SKIPPED_BUSY_REASON);
        changed.set(schedule.id, 'skipped');
      } else {
        this.record(em, schedule, due, 'claimed', null);
        changed.set(schedule.id, 'fired');
      }
      schedule.nextFireAt = nextFireAfter(repeat, now);
      if (repeat.kind === 'once') {
        schedule.enabled = false;
      }
    }
    await em.flush();
    const due = await this.handOut(em, now);
    for (const [scheduleId, reason] of changed) {
      this.events.publish({ scheduleId, reason });
    }
    return {
      fires: due,
      anyEnabled: timed.some((schedule) => schedule.enabled) || due.length > 0,
    };
  }

  /**
   * The claimed fires main should start. One claimed longer ago than the
   * grace was never started — Geniro quit mid-start — and is missed instead.
   */
  private async handOut(
    em: EntityManager,
    now: Date,
  ): Promise<DueScheduleFire[]> {
    const stalled = await this.fireDao.listStartedWithoutRun(
      new Date(now.getTime() - SCHEDULE_MISSED_GRACE_MS),
      em,
    );
    for (const fire of stalled) {
      fire.state = 'failed';
      fire.reason = 'Geniro stopped while it was starting';
    }
    const listed = await this.fireDao.listClaimed(em);
    const claimed = environment.standMode
      ? listed.filter((fire) => fire.createdAt >= this.launchedAt)
      : listed;
    const out: DueScheduleFire[] = [];
    const stale: string[] = [];
    for (const fire of claimed) {
      const schedule = await this.schedules.find(fire.scheduleId, em);
      const project =
        schedule === null
          ? null
          : await this.projectDao.getById(schedule.projectId, em);
      if (schedule === null || project === null) {
        fire.state = 'failed';
        fire.reason = 'its schedule or project was deleted';
        continue;
      }
      if (now.getTime() - fire.createdAt.getTime() > SCHEDULE_MISSED_GRACE_MS) {
        fire.state = 'missed';
        fire.reason = 'Geniro could not start it in time';
        fire.missedCount = 1;
        const streak = schedule.missedDueAt !== null;
        await this.markMissed(em, schedule, fire.dueAt, 0);
        if (streak) {
          schedule.missedCount += 1;
        }
        stale.push(schedule.id);
        continue;
      }
      out.push({
        fireId: fire.id,
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        projectId: project.id,
        folder: project.folder,
        dueAt: fire.dueAt.toISOString(),
        branch: scheduleBranchName(schedule.name, fire.dueAt),
      });
    }
    await em.flush();
    for (const scheduleId of stale) {
      this.events.publish({ scheduleId, reason: 'missed' });
    }
    return out;
  }

  private async startNow(
    fire: ScheduleFire,
    input: StartScheduleFireInput,
  ): Promise<ScheduleFireWire> {
    const fireId = fire.id;
    if (
      !(await this.fireDao.transition(fireId, 'claimed', {
        state: 'started',
        branch: input.branch,
      }))
    ) {
      throw new ConflictException(
        'SCHEDULE_FIRE_TAKEN',
        `fire ${fireId} is not waiting to be started`,
      );
    }
    const em = this.em.fork();
    const schedule = await this.schedules.find(fire.scheduleId, em);
    if (schedule === null) {
      await this.fireDao.transition(fireId, 'started', {
        state: 'failed',
        reason: 'its schedule was deleted',
      });
      throw new NotFoundException(
        'SCHEDULE_NOT_FOUND',
        `no schedule ${fire.scheduleId}`,
      );
    }
    await this.assertStillApproved(fire, schedule);
    const at = scheduleTimeLabel(fire.dueAt);
    const place =
      input.branch === null ? 'project folder' : `branch ${input.branch}`;
    let runId: string;
    try {
      ({ runId } = await this.taskRuns.startProjectRun({
        projectId: schedule.projectId,
        title: `${schedule.name} — ${at}`,
        prompt: schedule.prompt,
        target: {
          ...targetOf(schedule),
          modelParameters: schedule.modelParameters,
        },
        startedBy: 'schedule',
        schedule: {
          scheduleId: schedule.id,
          fireId,
          worktree: input.branch !== null,
          firstRow: `Scheduled run of '${schedule.name}' · ${at} · ${place}`,
        },
        startSha: input.startSha,
        startDirty: input.startDirty,
        customInstructions: input.customInstructions,
        replyLanguage: input.replyLanguage,
        agentOptions: input.agentOptions,
      }));
    } catch (error) {
      await this.fireDao.transition(fireId, 'started', {
        state: 'failed',
        reason: error instanceof Error ? error.message : String(error),
        detail: detailOf(error),
      });
      await this.countFailure(schedule.id);
      throw error;
    }
    await this.fireDao.linkRun(fireId, runId);
    schedule.missedDueAt = null;
    schedule.missedCount = 0;
    schedule.missedNotifiedAt = null;
    await em.flush();
    this.events.publish({ scheduleId: schedule.id, reason: 'fired' });
    void this.runs.archiveBeyondKept(schedule.id).catch((error: unknown) => {
      this.logger.warn(
        `could not put away old chats of schedule ${schedule.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    const started = await this.fireDao.read(fireId);
    return this.toWire(started ?? fire, new Set([runId]));
  }

  private async assertStillApproved(
    fire: ScheduleFire,
    schedule: Schedule,
  ): Promise<void> {
    if (fire.approvedRun === null) {
      return;
    }
    const approved = JSON.parse(fire.approvedRun) as ApprovedRun;
    if (standsAsShown(schedule, approved.shown)) {
      return;
    }
    const lapsed = new ScheduleChangedException();
    await this.fireDao.transition(fire.id, 'started', {
      state: 'skipped',
      reason: lapsed.message,
    });
    this.events.publish({ scheduleId: schedule.id, reason: 'skipped' });
    this.approvalLapsed?.(approved, schedule.name, lapsed);
    throw lapsed;
  }

  /** A failed start or run: the streak grows, and at the threshold the schedule pauses. */
  async countFailure(scheduleId: string): Promise<void> {
    if (await this.schedules.recordFailure(scheduleId)) {
      this.events.publish({ scheduleId, reason: 'paused' });
    } else {
      this.events.publish({ scheduleId, reason: 'settled' });
    }
  }

  /**
   * One missed marker per streak: the first missed fire starts it with a
   * history row, later ones add to its count.
   */
  private async markMissed(
    em: EntityManager,
    schedule: Schedule,
    due: Date,
    count: number,
  ): Promise<void> {
    if (schedule.missedDueAt === null) {
      schedule.missedDueAt = due;
      schedule.missedCount = Math.max(count, 1);
      schedule.missedNotifiedAt = null;
      if (count > 0) {
        const row = this.record(
          em,
          schedule,
          due,
          'missed',
          'Geniro was closed',
        );
        row.missedCount = count;
      }
      return;
    }
    schedule.missedCount += count;
    const row = await this.fireDao.missedSince(
      schedule.id,
      schedule.missedDueAt,
      em,
    );
    if (row !== null) {
      row.missedCount += count;
    }
  }

  private record(
    em: EntityManager,
    schedule: Schedule,
    dueAt: Date,
    state: ScheduleFire['state'],
    reason: string | null,
  ): ScheduleFire {
    const fire = Object.assign(new ScheduleFire(), {
      scheduleId: schedule.id,
      dueAt,
      state,
      reason,
    });
    em.persist(fire);
    return fire;
  }

  private toWire(
    fire: ScheduleFire,
    liveRuns: ReadonlySet<string>,
  ): ScheduleFireWire {
    const chatLives = fire.runId !== null && liveRuns.has(fire.runId);
    return {
      id: fire.id,
      scheduleId: fire.scheduleId,
      dueAt: fire.dueAt.toISOString(),
      state: fire.state,
      reason: fire.reason,
      detail: fire.detail,
      runId: chatLives ? fire.runId : null,
      chatDeleted: fire.runId !== null && !chatLives,
      branch: fire.branch,
      missedCount: fire.missedCount,
      createdAt: fire.createdAt.toISOString(),
    };
  }

  private serialized<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
