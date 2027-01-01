import { isDeepStrictEqual } from 'node:util';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import {
  madeByEarlierPress,
  type RepeatedCreate,
} from '../../../utils/repeated-create';
import { RunDao } from '../../agents/dao/run.dao';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { readModelParameters } from '../../agents/utils/model-parameters';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import {
  isRunTargetProblem,
  resolveRunTarget,
  RUN_TARGET_PROBLEM_REASON,
} from '../../tasks/utils/run-target';
import {
  namedWorker,
  projectLevel,
  settleWorker,
} from '../../tasks/utils/worker';
import { ScheduleDao } from '../dao/schedule.dao';
import { ScheduleFireDao } from '../dao/schedule-fire.dao';
import type {
  CreateScheduleInput,
  UpdateScheduleInput,
} from '../dto/schedules.dto';
import { Schedule } from '../entity/schedule.entity';
import type { ScheduleFire } from '../entity/schedule-fire.entity';
import {
  SCHEDULE_FAILURE_PAUSE_THRESHOLD,
  type ScheduleNotifiedKind,
  type ScheduleRepeat,
  type ScheduleTarget,
  type ScheduleWire,
  type ShownSchedule,
} from '../schedules.types';
import { nextFireAfter } from '../utils/next-fire';
import { currentTimeZone } from '../utils/schedule-names';
import { normalizedRepeat, repeatProblem } from '../utils/schedule-repeat';
import { ScheduleEventBus } from './schedule-events.bus';
import { ScheduleRunsService } from './schedule-runs.service';

/** A schedule's own settings, read back as the repeat `nextFireAfter` takes. */
export function repeatOf(row: Schedule): ScheduleRepeat {
  return {
    kind: row.repeatKind,
    time: row.repeatTime,
    date: row.repeatDate,
    weekday: row.repeatWeekday,
    everyHours: row.repeatEveryHours,
  };
}

/** A schedule's settings as they stand, or would stand, once a change is saved. */
export interface ScheduleDraft {
  name: string;
  prompt: string;
  repeat: ScheduleRepeat;
  target: ScheduleTarget;
  enabled: boolean;
}

/** A create's target: what the input leaves out falls back, approval to `auto`. */
function targetOfInput(input: CreateScheduleInput['target']): ScheduleTarget {
  return {
    agentKind: input?.agentKind ?? null,
    teamSlug: input?.teamSlug ?? null,
    agentId: input?.agentId ?? null,
    model: input?.model ?? null,
    effort: input?.effort ?? null,
    contextWindow: input?.contextWindow ?? null,
    modelParameters: input?.modelParameters ?? {},
    approval: input?.approval ?? 'auto',
    configDir: input?.configDir ?? null,
    location: input?.location ?? null,
  };
}

export function targetOf(row: Schedule): ScheduleTarget {
  return {
    agentKind: row.agentKind,
    teamSlug: row.teamSlug,
    agentId: row.agentId,
    model: row.model,
    effort: row.effort,
    contextWindow: row.contextWindow,
    modelParameters: readModelParameters(row.modelParameters),
    approval: row.approval,
    configDir: row.configDir,
    location: row.location,
  };
}

/** Refusal of an approval whose card showed another prompt, project or target than the schedule has now. */
export class ScheduleChangedException extends ConflictException {
  constructor() {
    super(
      'SCHEDULE_CHANGED',
      'its prompt or run settings changed after the card was shown',
    );
  }
}

/** Refusal of an approved run whose schedule, or its project, was deleted before the run started. */
export class ScheduleGoneException extends NotFoundException {
  constructor() {
    super('SCHEDULE_NOT_FOUND', 'its schedule or project was deleted');
  }
}

export function standsAsShown(row: Schedule, shown: ShownSchedule): boolean {
  return (
    row.projectId === shown.projectId &&
    row.prompt === shown.prompt &&
    isDeepStrictEqual(targetOf(row), shown.target)
  );
}

/** The columns {@link standsAsShown} reads, as `row` holds them. */
function shownColumns(row: Schedule): Partial<Schedule> {
  const target = Object.keys(targetOf(row)) as (keyof ScheduleTarget)[];
  return Object.fromEntries(
    (['projectId', 'prompt', ...target] as const).map((key) => [key, row[key]]),
  );
}

/**
 * A project's schedules: saved, edited, switched on and off, deleted with
 * their project. Firing them is `ScheduleFiresService`'s.
 */
@Injectable()
export class SchedulesService implements OnModuleInit {
  private readonly logger = new Logger(SchedulesService.name);
  private readonly creates = new KeyedChain();

  constructor(
    private readonly em: EntityManager,
    private readonly dao: ScheduleDao,
    private readonly fireDao: ScheduleFireDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly projectEvents: ProjectEventBus,
    private readonly events: ScheduleEventBus,
    private readonly runs: ScheduleRunsService,
  ) {}

  onModuleInit(): void {
    // A deleted project takes its schedules with it; their fires stay as
    // history. Asked on every project write, the project being gone is what
    // says it was a delete.
    this.projectEvents.allChanges().subscribe((event) => {
      void this.dropIfProjectGone(event.projectId).catch((error: unknown) => {
        this.logger.warn(
          `could not drop the schedules of project ${event.projectId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  }

  async list(projectId?: string): Promise<ScheduleWire[]> {
    return this.toWires(await this.dao.list(projectId));
  }

  async read(id: string): Promise<ScheduleWire> {
    return (await this.toWires([await this.require(id)]))[0]!;
  }

  /** {@link create} for a client's press, which may be repeated: what one of its presses already made is the answer, as it stands. */
  createOnce({
    id,
    earlierIds,
    ...input
  }: CreateScheduleInput & RepeatedCreate): Promise<ScheduleWire> {
    return this.creates.run('schedule', async () => {
      const em = this.em.fork();
      const { made, ...named } = await madeByEarlierPress(
        { id, earlierIds },
        (sent) => this.dao.getOne({ id: sent }, { filters: false }, em),
      );
      return made === null
        ? this.create({ ...input, ...named })
        : this.read(made.id);
    });
  }

  async create(
    input: CreateScheduleInput & { id?: string },
  ): Promise<ScheduleWire> {
    const em = this.em.fork();
    const now = new Date();
    const repeat = normalizedRepeat(input.repeat, null, now);
    const target = targetOfInput(input.target);
    await this.assertRunnable(input.projectId, target, em);
    const next = nextFireAfter(repeat, now);
    this.assertRepeat(repeat, next);
    const row = Object.assign(new Schedule(), {
      ...(input.id === undefined ? {} : { id: input.id }),
      projectId: input.projectId,
      name: input.name.trim(),
      prompt: input.prompt,
      enabled: input.enabled ?? true,
    });
    this.applyTarget(row, target);
    this.applyRepeat(row, repeat);
    row.nextFireAt = row.enabled ? next : null;
    row.nextFireZone = currentTimeZone();
    em.persist(row);
    await em.flush();
    this.events.publish({ scheduleId: row.id, reason: 'saved' });
    return this.read(row.id);
  }

  async update(id: string, input: UpdateScheduleInput): Promise<ScheduleWire> {
    const em = this.em.fork();
    const row = await this.require(id, em);
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    if (input.prompt !== undefined) {
      row.prompt = input.prompt;
    }
    if (input.projectId !== undefined) {
      row.projectId = input.projectId;
    }
    if (input.target !== undefined || input.projectId !== undefined) {
      const target = { ...targetOf(row), ...input.target };
      await this.assertRunnable(row.projectId, target, em);
      this.applyTarget(row, target);
    }
    const repeatChanged = input.repeat !== undefined;
    const repeat =
      input.repeat === undefined
        ? repeatOf(row)
        : normalizedRepeat(input.repeat, repeatOf(row), new Date());
    const enabled = await this.enabledAfter(row, input.enabled, repeat);
    const switchedOn = enabled && !row.enabled;
    this.applyRepeat(row, repeat);
    row.enabled = enabled;
    if (switchedOn) {
      row.pausedReason = null;
      row.failureStreak = 0;
      row.pausedNotifiedAt = null;
    }
    if (repeatChanged || input.enabled !== undefined) {
      const next = row.enabled
        ? nextFireAfter(repeatOf(row), new Date())
        : null;
      if (row.enabled) {
        this.assertRepeat(repeatOf(row), next);
      }
      row.nextFireAt = next;
      row.nextFireZone = currentTimeZone();
    }
    await em.flush();
    this.events.publish({ scheduleId: id, reason: 'saved' });
    return this.read(id);
  }

  /**
   * What `create` would save, held to the same checks and written nowhere:
   * the schedule an agent's proposal shows on its card.
   */
  async previewCreate(input: CreateScheduleInput): Promise<ScheduleDraft> {
    const repeat = normalizedRepeat(input.repeat, null, new Date());
    const target = targetOfInput(input.target);
    await this.assertRunnable(input.projectId, target, this.em.fork());
    this.assertRepeat(repeat, nextFireAfter(repeat, new Date()));
    return {
      name: input.name.trim(),
      prompt: input.prompt,
      repeat,
      target,
      enabled: input.enabled ?? true,
    };
  }

  /** {@link previewCreate} for `update`: the schedule as it is, and as it would be. */
  async previewUpdate(
    id: string,
    input: Omit<UpdateScheduleInput, 'projectId'>,
  ): Promise<{
    projectId: string;
    before: ScheduleDraft;
    after: ScheduleDraft;
  }> {
    const em = this.em.fork();
    const row = await this.require(id, em);
    const before: ScheduleDraft = {
      name: row.name,
      prompt: row.prompt,
      repeat: repeatOf(row),
      target: targetOf(row),
      enabled: row.enabled,
    };
    const repeat =
      input.repeat === undefined
        ? before.repeat
        : normalizedRepeat(input.repeat, before.repeat, new Date());
    const after: ScheduleDraft = {
      name: input.name?.trim() ?? before.name,
      prompt: input.prompt ?? before.prompt,
      repeat,
      target: { ...before.target, ...input.target },
      enabled: await this.enabledAfter(row, input.enabled, repeat),
    };
    if (input.target !== undefined) {
      await this.assertRunnable(row.projectId, after.target, em);
    }
    if (
      after.enabled &&
      (input.repeat !== undefined || input.enabled !== undefined)
    ) {
      this.assertRepeat(after.repeat, nextFireAfter(after.repeat, new Date()));
    }
    return { projectId: row.projectId, before, after };
  }

  /**
   * Whether a schedule is on once a change is saved. A one-off switched itself
   * off when it fired, so giving it a new time still ahead switches it on; one
   * the user paused before it ever ran stays paused.
   */
  private async enabledAfter(
    row: Schedule,
    asked: boolean | undefined,
    repeat: ScheduleRepeat,
  ): Promise<boolean> {
    if (asked !== undefined || row.enabled) {
      return asked ?? row.enabled;
    }
    if (
      row.repeatKind !== 'once' ||
      row.pausedReason !== null ||
      isDeepStrictEqual(repeat, repeatOf(row)) ||
      nextFireAfter(repeat, new Date()) === null
    ) {
      return false;
    }
    return (await this.fireDao.latestOf([row.id])).has(row.id);
  }

  /** Delete a schedule, only as `shown` when an approval covers that. Its chats, their branches and its history stay. */
  async remove(id: string, shown?: ShownSchedule): Promise<void> {
    if (shown === undefined) {
      if (!(await this.dao.remove(id))) {
        throw new NotFoundException('SCHEDULE_NOT_FOUND', `no schedule ${id}`);
      }
    } else {
      const row = await this.require(id);
      if (
        !standsAsShown(row, shown) ||
        !(await this.dao.remove(id, shownColumns(row)))
      ) {
        await this.require(id);
        throw new ScheduleChangedException();
      }
    }
    this.events.publish({ scheduleId: id, reason: 'deleted' });
  }

  async dismissMissed(id: string): Promise<ScheduleWire> {
    const em = this.em.fork();
    const row = await this.require(id, em);
    row.missedDueAt = null;
    row.missedCount = 0;
    row.missedNotifiedAt = null;
    await em.flush();
    this.events.publish({ scheduleId: id, reason: 'saved' });
    return this.read(id);
  }

  /** Record that the missed or paused notification for the standing marker was posted. */
  async markNotified(
    id: string,
    kind: ScheduleNotifiedKind,
  ): Promise<ScheduleWire> {
    const em = this.em.fork();
    const row = await this.require(id, em);
    const now = new Date();
    if (kind === 'missed' && row.missedDueAt !== null) {
      row.missedNotifiedAt = now;
    }
    if (kind === 'paused' && row.pausedReason !== null) {
      row.pausedNotifiedAt = now;
    }
    await em.flush();
    return this.read(id);
  }

  async require(
    id: string,
    em: EntityManager = this.em.fork(),
  ): Promise<Schedule> {
    const row = await this.dao.load(id, em);
    if (row === null) {
      throw new NotFoundException('SCHEDULE_NOT_FOUND', `no schedule ${id}`);
    }
    return row;
  }

  find(id: string, em: EntityManager): Promise<Schedule | null> {
    return this.dao.load(id, em);
  }

  /** Schedules a clock can fire, tracked by `em` for the claim to advance. */
  listTimed(em: EntityManager): Promise<Schedule[]> {
    return this.dao.listTimed(em);
  }

  /**
   * One more failed run in a row; at the threshold the schedule switches
   * itself off. True when this failure paused it.
   */
  async recordFailure(id: string): Promise<boolean> {
    const em = this.em.fork();
    const row = await this.dao.load(id, em);
    if (row === null) {
      return false;
    }
    row.failureStreak += 1;
    const pauses =
      row.enabled && row.failureStreak >= SCHEDULE_FAILURE_PAUSE_THRESHOLD;
    if (pauses) {
      row.enabled = false;
      row.pausedReason = 'failures';
      row.pausedNotifiedAt = null;
      row.nextFireAt = null;
      this.logger.warn(
        `schedule ${id} failed ${row.failureStreak} runs in a row and paused itself`,
      );
    }
    await em.flush();
    return pauses;
  }

  /** A run began: what was missed before it is made up for. */
  async recordStart(id: string): Promise<void> {
    const em = this.em.fork();
    const row = await this.dao.load(id, em);
    if (row !== null) {
      row.missedDueAt = null;
      row.missedCount = 0;
      row.missedNotifiedAt = null;
      await em.flush();
    }
  }

  /** A run that worked clears the streak. */
  async recordSuccess(id: string): Promise<void> {
    const em = this.em.fork();
    const row = await this.dao.load(id, em);
    if (row === null || row.failureStreak === 0) {
      return;
    }
    row.failureStreak = 0;
    await em.flush();
  }

  private async toWires(rows: Schedule[]): Promise<ScheduleWire[]> {
    const latest = await this.fireDao.latestOf(rows.map((row) => row.id));
    const runIds = [...latest.values()].flatMap((fire) =>
      fire.runId === null ? [] : [fire.runId],
    );
    const live = await this.runDao.existingIds(runIds);
    const missedReasons = await this.fireDao.missedReasonsOf(
      rows.flatMap((row) =>
        row.missedDueAt === null
          ? []
          : [{ scheduleId: row.id, dueAt: row.missedDueAt }],
      ),
    );
    const holding = await Promise.all(
      rows.map((row) => this.runs.busyOf(row.id)),
    );
    return rows.map((row, index) =>
      this.toWire(
        row,
        latest.get(row.id),
        missedReasons.get(row.id) ?? null,
        live,
        holding[index]!,
      ),
    );
  }

  private toWire(
    row: Schedule,
    last: ScheduleFire | undefined,
    missedReason: string | null,
    liveRuns: ReadonlySet<string>,
    { busy, busyRun }: Pick<ScheduleWire, 'busy' | 'busyRun'>,
  ): ScheduleWire {
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      prompt: row.prompt,
      target: targetOf(row),
      repeat: repeatOf(row),
      enabled: row.enabled,
      pausedReason: row.pausedReason,
      failureStreak: row.failureStreak,
      nextFireAt: row.nextFireAt?.toISOString() ?? null,
      missed:
        row.missedDueAt === null
          ? null
          : {
              dueAt: row.missedDueAt.toISOString(),
              count: row.missedCount,
              reason: missedReason,
              notifiedAt: row.missedNotifiedAt?.toISOString() ?? null,
            },
      pausedNotifiedAt: row.pausedNotifiedAt?.toISOString() ?? null,
      lastRun:
        last === undefined
          ? null
          : {
              fireId: last.id,
              runId:
                last.runId !== null && liveRuns.has(last.runId)
                  ? last.runId
                  : null,
              state: last.state,
              reason: last.reason,
              at: last.dueAt.toISOString(),
            },
      busy,
      busyRun,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Refused when the project is gone or neither the schedule nor the project names who runs it. */
  private async assertRunnable(
    projectId: string,
    target: ScheduleTarget,
    em: EntityManager,
  ): Promise<void> {
    const project = await this.projectDao.getById(projectId, em);
    if (project === null) {
      throw new BadRequestException(
        'SCHEDULE_INVALID',
        `no project ${projectId}`,
      );
    }
    const resolved = resolveRunTarget(
      [
        {
          ...target,
          modelParameters: JSON.stringify(target.modelParameters),
        },
        projectLevel(project),
      ],
      'schedule',
    );
    if (isRunTargetProblem(resolved)) {
      throw new BadRequestException(
        'SCHEDULE_INVALID',
        RUN_TARGET_PROBLEM_REASON[resolved.reason],
      );
    }
  }

  private assertRepeat(repeat: ScheduleRepeat, next: Date | null): void {
    const problem = repeatProblem(repeat, next);
    if (problem !== null) {
      throw new BadRequestException('SCHEDULE_INVALID', problem);
    }
  }

  private applyTarget(row: Schedule, target: ScheduleTarget): void {
    row.agentKind = target.agentKind;
    row.teamSlug = target.teamSlug;
    row.agentId = target.agentId;
    row.model = target.model;
    row.effort = target.effort;
    row.contextWindow = target.contextWindow;
    row.modelParameters =
      Object.keys(target.modelParameters).length === 0
        ? null
        : JSON.stringify(target.modelParameters);
    row.approval = target.approval;
    row.configDir = target.configDir;
    row.location = target.location;
    const named = namedWorker(target);
    if (named === 'teamSlug' || named === 'agentId') {
      settleWorker(row, named);
      row.contextWindow = null;
    }
  }

  private applyRepeat(row: Schedule, repeat: ScheduleRepeat): void {
    row.repeatKind = repeat.kind;
    row.repeatTime = repeat.time;
    row.repeatDate = repeat.date;
    row.repeatWeekday = repeat.weekday;
    row.repeatEveryHours = repeat.everyHours;
  }

  private async dropIfProjectGone(projectId: string): Promise<void> {
    if ((await this.projectDao.getById(projectId, this.em.fork())) !== null) {
      return;
    }
    for (const id of await this.dao.deleteForProject(projectId)) {
      this.events.publish({ scheduleId: id, reason: 'deleted' });
    }
  }
}
