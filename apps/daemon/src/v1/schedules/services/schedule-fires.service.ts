import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import {
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import { detailOf } from '../../../utils/error-detail';
import { RunDao } from '../../agents/dao/run.dao';
import { MachineStartDao } from '../../machines/dao/machine-start.dao';
import { isMachineSilence } from '../../machines/utils/machine-refusals';
import { branchThere } from '../../machines/utils/machine-state';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Run } from '../../runs/entity/run.entity';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import { RUN_PLACE_CHANGED } from '../../tasks/tasks.types';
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
  ScheduleGoneException,
  SchedulesService,
  standsAsShown,
  targetOf,
} from './schedules.service';

const SKIPPED_BUSY_REASON = 'previous run still working';

type RunRefusedListener = (approved: ApprovedRun, why: Error) => void;
type RunFoundListener = (run: Run) => Promise<void>;

const taken = (fireId: string): ConflictException =>
  new ConflictException(
    'SCHEDULE_FIRE_TAKEN',
    `fire ${fireId} is not waiting to be started`,
  );

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Whether a fire approved on a card would still run what the card showed. */
function stillApproved(fire: ScheduleFire, schedule: Schedule): boolean {
  if (fire.approvedRun === null) {
    return true;
  }
  const { shown } = JSON.parse(fire.approvedRun) as ApprovedRun;
  return shown === null || standsAsShown(schedule, shown);
}

/**
 * What a claimed fire stands on once another press joins it: the newest
 * approval, told to every card. The clock's fire and the user's own press need
 * none, so with either of them nothing is required and the cards are kept.
 */
function joinedApproval(
  waiting: string | null,
  approved: ApprovedRun | null,
): string | null {
  const held = waiting === null ? null : (JSON.parse(waiting) as ApprovedRun);
  const newest = approved ?? held;
  if (newest === null) {
    return null;
  }
  const unconditional =
    held === null || approved === null || held.shown === null;
  return JSON.stringify({
    name: newest.name,
    shown: unconditional ? null : newest.shown,
    cards: [...(held?.cards ?? []), ...(approved?.cards ?? [])],
  });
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
  private runRefused: RunRefusedListener | null = null;
  private runFound: RunFoundListener | null = null;
  private settlingAsked: Promise<void> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly fireDao: ScheduleFireDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly schedules: SchedulesService,
    private readonly runs: ScheduleRunsService,
    private readonly taskRuns: TaskRunsService,
    private readonly events: ScheduleEventBus,
    private readonly machineStarts: MachineStartDao,
  ) {}

  /**
   * Claim every fire that has come due, record the ones that cannot start,
   * and hand main the claimed fires to start — those just claimed and those
   * an earlier pass claimed that main has not started yet.
   */
  claimDue(
    now: Date = new Date(),
  ): Promise<{ fires: DueScheduleFire[]; anyEnabled: boolean }> {
    void this.settleAsked();
    return this.serialized(() => this.claimDueNow(now));
  }

  /** Told when an approved run does not start after its claim, with what stopped it. */
  onRunRefused(listener: RunRefusedListener): void {
    this.runRefused = listener;
  }

  /** Told of a run found on its server after its start was not heard to the end: it may be over already. */
  onRunFound(listener: RunFoundListener): void {
    this.runFound = listener;
  }

  /**
   * Finds out what became of each start another machine never answered to the
   * end. Until the machine says so its fire neither ran nor was skipped, and
   * its schedule starts nothing else.
   */
  settleAsked(): Promise<void> {
    this.settlingAsked ??= this.settleEachAsked()
      .catch((error: unknown) => {
        this.logger.warn(
          `could not settle the starts of other machines: ${messageOf(error)}`,
        );
      })
      .finally(() => {
        this.settlingAsked = null;
      });
    return this.settlingAsked;
  }

  private async settleEachAsked(): Promise<void> {
    for (const fire of await this.fireDao.listAsked(this.em.fork())) {
      if (this.runs.isStarting(fire.scheduleId)) {
        continue;
      }
      const run = await this.runDao.getById(fire.askedRunId!, this.em.fork());
      if (run === null) {
        if ((await this.machineStarts.read(fire.askedRunId!)) === null) {
          await this.neverStarted(fire);
        }
        continue;
      }
      try {
        const schedule = await this.schedules.find(
          fire.scheduleId,
          this.em.fork(),
        );
        if (schedule !== null) {
          await this.taskRuns.openFound(run, schedule.prompt);
        }
      } catch (error) {
        this.logger.warn(
          `scheduled chat ${run.id} was found and not opened: ${messageOf(error)}`,
        );
        continue;
      }
      await this.link(fire, run.id);
      await this.runFound?.(run);
    }
  }

  private async neverStarted(fire: ScheduleFire): Promise<void> {
    const why = new Error(
      fire.reason ?? 'Geniro stopped while it was starting',
    );
    if (
      await this.fireDao.transition(fire.id, 'started', {
        state: 'skipped',
        reason: why.message,
      })
    ) {
      this.events.publish({ scheduleId: fire.scheduleId, reason: 'skipped' });
      this.tellCards(fire, why);
    }
  }

  /** The fire's chat is there: the schedule's streak of missed runs ends, and chats past the kept ones go. */
  async link(fire: ScheduleFire, runId: string): Promise<void> {
    const run =
      fire.askedRunId === null
        ? null
        : await this.runDao.getById(runId, this.em.fork());
    await this.fireDao.transition(fire.id, 'started', {
      reason: null,
      detail: null,
    });
    await this.fireDao.linkRun(
      fire.id,
      runId,
      branchThere(run?.remoteState ?? null) ?? undefined,
    );
    await this.schedules.recordStart(fire.scheduleId);
    this.events.publish({ scheduleId: fire.scheduleId, reason: 'fired' });
    void this.runs
      .archiveBeyondKept(fire.scheduleId)
      .catch((error: unknown) => {
        this.logger.warn(
          `could not put away old chats of schedule ${fire.scheduleId}: ${messageOf(error)}`,
        );
      });
  }

  /** Whether the chat asked under this id is there, or may yet turn out to be. */
  private async mayBeThere(runId: string): Promise<boolean> {
    return (
      (await this.machineStarts.read(runId)) !== null ||
      (await this.runDao.getById(runId, this.em.fork())) !== null
    );
  }

  private tellCards(fire: ScheduleFire, why: Error): void {
    if (fire.approvedRun !== null) {
      this.runRefused?.(JSON.parse(fire.approvedRun) as ApprovedRun, why);
    }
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
      if (approved?.shown && !standsAsShown(schedule, approved.shown)) {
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
    return this.serialized(async (leaveLine) => {
      const fire = await this.fireDao.read(fireId);
      if (fire === null) {
        throw new NotFoundException(
          'SCHEDULE_FIRE_NOT_FOUND',
          `no fire ${fireId}`,
        );
      }
      return this.runs.whileStarting(fire.scheduleId, () =>
        this.startNow(fire, input, leaveLine),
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
      this.tellCards(fire, new Error(reason));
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
    await this.releaseLapsed(em);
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

  /** The claimed fires this daemon may start: on a stand, those of this launch. */
  private async startable(em: EntityManager): Promise<ScheduleFire[]> {
    const claimed = await this.fireDao.listClaimed(em);
    return environment.standMode
      ? claimed.filter((fire) => fire.createdAt >= this.launchedAt)
      : claimed;
  }

  /** Let go of the claims whose approval no longer covers the schedule, so a run due now is not held off by one that will not start. */
  private async releaseLapsed(em: EntityManager): Promise<void> {
    const lapsed: ScheduleFire[] = [];
    const why = new ScheduleChangedException();
    for (const fire of await this.startable(em)) {
      const schedule = await this.schedules.find(fire.scheduleId, em);
      if (schedule !== null && !stillApproved(fire, schedule)) {
        fire.state = 'skipped';
        fire.reason = why.message;
        lapsed.push(fire);
      }
    }
    await em.flush();
    for (const fire of lapsed) {
      this.events.publish({ scheduleId: fire.scheduleId, reason: 'skipped' });
      this.tellCards(fire, why);
    }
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
    const dropped: { fire: ScheduleFire; why: Error }[] = [];
    const stalledWhy = new Error('Geniro stopped while it was starting');
    for (const fire of stalled) {
      if (this.runs.isStarting(fire.scheduleId)) {
        continue;
      }
      fire.state = 'failed';
      fire.reason = stalledWhy.message;
      dropped.push({ fire, why: stalledWhy });
    }
    const goneWhy = new ScheduleGoneException();
    const lateWhy = new Error('Geniro could not start it in time');
    const out: DueScheduleFire[] = [];
    const stale: string[] = [];
    for (const fire of await this.startable(em)) {
      const schedule = await this.schedules.find(fire.scheduleId, em);
      const project =
        schedule === null
          ? null
          : await this.projectDao.getById(schedule.projectId, em);
      if (schedule === null || project === null) {
        fire.state = 'failed';
        fire.reason = goneWhy.message;
        dropped.push({ fire, why: goneWhy });
        continue;
      }
      if (now.getTime() - fire.createdAt.getTime() > SCHEDULE_MISSED_GRACE_MS) {
        fire.state = 'missed';
        fire.reason = lateWhy.message;
        dropped.push({ fire, why: lateWhy });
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
        elsewhere: await this.taskRuns.worksElsewhere(schedule, project),
      });
    }
    await em.flush();
    for (const scheduleId of stale) {
      this.events.publish({ scheduleId, reason: 'missed' });
    }
    for (const { fire, why } of dropped) {
      this.tellCards(fire, why);
    }
    return out;
  }

  private async startNow(
    fire: ScheduleFire,
    input: StartScheduleFireInput,
    leaveLine: () => void,
  ): Promise<ScheduleFireWire> {
    const fireId = fire.id;
    fire.askedRunId = input.elsewhere ? randomUUID() : null;
    if (
      !(await this.fireDao.transition(fireId, 'claimed', {
        state: 'started',
        branch: input.branch,
        askedRunId: fire.askedRunId,
      }))
    ) {
      throw taken(fireId);
    }
    const em = this.em.fork();
    const schedule = await this.schedules.find(fire.scheduleId, em);
    const project =
      schedule === null
        ? null
        : await this.projectDao.getById(schedule.projectId, em);
    if (schedule === null || project === null) {
      const gone = new ScheduleGoneException();
      await this.fireDao.transition(fireId, 'started', {
        state: 'failed',
        reason: gone.message,
      });
      this.tellCards(fire, gone);
      throw gone;
    }
    if (!stillApproved(fire, schedule)) {
      throw await this.refuseLapsed(fire);
    }
    // A server start waits for its code to get there: other schedules go on.
    if (input.elsewhere) {
      leaveLine();
    }
    const at = scheduleTimeLabel(fire.dueAt, input.twelveHourClock ?? false);
    const place =
      input.branch !== null
        ? `branch ${input.branch}`
        : input.elsewhere
          ? 'another machine'
          : 'project folder';
    let runId: string;
    try {
      ({ runId } = await this.taskRuns.startProjectRun({
        projectId: schedule.projectId,
        folder: input.folder,
        elsewhere: input.elsewhere,
        runId: fire.askedRunId ?? undefined,
        title: `${schedule.name} — ${at}`,
        prompt: schedule.prompt,
        target: {
          ...targetOf(schedule),
          modelParameters: schedule.modelParameters,
        },
        location: schedule.location,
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
      if (
        error instanceof BaseException &&
        error.errorCode === RUN_PLACE_CHANGED
      ) {
        await this.fireDao.transition(fireId, 'started', {
          state: 'claimed',
          branch: null,
          askedRunId: null,
        });
        throw taken(fireId);
      }
      const why = error instanceof Error ? error : new Error(String(error));
      if (
        fire.askedRunId !== null &&
        (await this.mayBeThere(fire.askedRunId))
      ) {
        await this.fireDao.transition(fireId, 'started', {
          reason: why.message,
          detail: detailOf(error),
        });
        this.events.publish({ scheduleId: schedule.id, reason: 'busy' });
        return this.toWire(
          (await this.fireDao.read(fireId)) ?? fire,
          new Set(),
        );
      }
      const silent = isMachineSilence(error);
      await this.fireDao.transition(fireId, 'started', {
        state: silent ? 'skipped' : 'failed',
        reason: why.message,
        detail: detailOf(error),
      });
      this.tellCards(fire, why);
      if (silent) {
        this.events.publish({ scheduleId: schedule.id, reason: 'skipped' });
      } else {
        await this.countFailure(schedule.id);
      }
      throw error;
    }
    await this.link(fire, runId);
    const started = await this.fireDao.read(fireId);
    return this.toWire(started ?? fire, new Set([runId]));
  }

  /** Refuse a run whose schedule changed while main cut its worktree; a run the clock held back for it is claimed again. */
  private async refuseLapsed(
    fire: ScheduleFire,
  ): Promise<ScheduleChangedException> {
    const why = new ScheduleChangedException();
    await this.fireDao.transition(fire.id, 'started', {
      state: 'skipped',
      reason: why.message,
    });
    const heldBack = await this.fireDao.skippedSince(
      fire.scheduleId,
      fire.createdAt,
      SKIPPED_BUSY_REASON,
    );
    if (heldBack !== null) {
      await this.fireDao.transition(heldBack.id, 'skipped', {
        state: 'claimed',
        reason: null,
      });
    }
    this.events.publish({ scheduleId: fire.scheduleId, reason: 'skipped' });
    this.tellCards(fire, why);
    return why;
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

  private serialized<T>(work: (leave: () => void) => Promise<T>): Promise<T> {
    let leave!: () => void;
    const left = new Promise<void>((resolve) => {
      leave = resolve;
    });
    const run = () => work(leave);
    const next = this.queue.then(run, run);
    this.queue = Promise.race([left, next.catch(() => undefined)]);
    return next;
  }
}
