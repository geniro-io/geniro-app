import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { environment } from '../../../environments';
import { ItemDao } from '../../agents/dao/item.dao';
import { type QueueRunFacts, RunDao } from '../../agents/dao/run.dao';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { librarySlugOf } from '../../agents/utils/run-kind';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { Task } from '../../tasks/entity/task.entity';
import { TASK_STATUSES, type TaskStatus } from '../../tasks/tasks.types';
import { takesCardsFrom } from '../../tasks/utils/armed-intake';
import { isRunAttached } from '../../tasks/utils/run-attached';
import { ProjectDao } from '../dao/project.dao';
import { Project } from '../entity/project.entity';
import type { ProjectQueueRaw, RawActiveTask } from '../projects.types';
import { isBreakerOpen, limitHoldUntil } from '../utils/breaker';
import { taskIdentifier } from '../utils/project-key';

/** What says whether a run whose turn ended still holds a slot. */
export type SlotRun = Pick<QueueRunFacts, 'id' | 'location' | 'remoteState'>;

/**
 * What one project's autopilot may start right now.
 *
 * The daemon answers this rather than the conductor working it out, because
 * the conductor can only see its own window. Two armed windows both polling
 * would each count their own runs and each start up to the cap — so the count
 * is taken here, over the rows, and the handout is already narrowed to the
 * slots that are actually free.
 *
 * That narrowing is not the whole guard and is not meant to be: a conductor
 * that ignored it, or two that polled in the same instant, are refused again
 * at the start route. This is the fast answer; that is the line.
 *
 * This service answers RAW state only — it does not decide which waiting
 * cards may actually start. See `ProjectQueueRaw`'s own doc for why that
 * split moved to `TaskQueueService`.
 */
@Injectable()
export class ProjectQueueService {
  private holdsSlotBetweenTurns: (run: SlotRun) => boolean = () => false;
  private decisionsStanding: (
    runIds: readonly string[],
  ) => Promise<ReadonlySet<string>> = () => Promise.resolve(new Set());

  /** Cards picked whose chat on a server is not made yet, by project. */
  private readonly starting = new Map<string, Set<string>>();

  constructor(
    private readonly em: EntityManager,
    private readonly projectDao: ProjectDao,
    private readonly taskDao: TaskDao,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
  ) {}

  /**
   * Keeps a slot for a card whose start waits for a machine, from the moment it
   * was picked; the returned function gives it back.
   */
  holdSlot(projectId: string, taskId: string): () => void {
    const held = this.starting.get(projectId) ?? new Set<string>();
    held.add(taskId);
    this.starting.set(projectId, held);
    return () => {
      held.delete(taskId);
      if (held.size === 0) {
        this.starting.delete(projectId);
      }
    };
  }

  /**
   * What says a run whose turn ended still holds its card's slot: a card of
   * it waits on the user, or work it left running (a monitor, a background
   * command or sub-agent) is still out. Installed by `v1/agents`, which this
   * module may not import.
   */
  useSlotHoldsBetweenTurns(reader: (run: SlotRun) => boolean): void {
    this.holdsSlotBetweenTurns = reader;
  }

  /**
   * Which of these settled runs' threads wait on the user's decision, as the
   * Inbox and the header read it. Installed by `v1/command-center`, which
   * owns that reading.
   */
  useDecisionHolds(
    reader: (runIds: readonly string[]) => Promise<ReadonlySet<string>>,
  ): void {
    this.decisionsStanding = reader;
  }

  /**
   * The run at work on a card right now, whatever column the card is in — one
   * of those `working` lists — or null. Read off the row at the call, so it
   * holds for a caller whose own reading is old or missing.
   */
  async runAtWorkOn(task: Task): Promise<QueueRunFacts | null> {
    if (task.runId === null) {
      return null;
    }
    const [run] = await this.runDao.queueFactsOf([task.runId], this.em.fork());
    return run !== undefined && mayWork(run, task) && this.isAtWork(run)
      ? run
      : null;
  }

  /** A run in a turn, or one whose ended turn left something that holds it. */
  private isAtWork(run: QueueRunFacts): boolean {
    return !isTerminalRunStatus(run.status) || this.holdsSlotBetweenTurns(run);
  }

  async readRaw(projectId: string): Promise<ProjectQueueRaw> {
    const em = this.em.fork();
    const slice = eventLoopSlicer();
    const project = await this.require(projectId, em);
    const tasks = await this.taskDao.listForProject(projectId, em);
    await slice();

    const {
      active,
      working,
      stopped: cancelled,
      finished,
      attached,
    } = await this.readRuns(tasks, project.taskKey, em);
    // The CARD's own record first — it outlives the user carrying the thread
    // on, which moves the run past `cancelled` (see `Task.stoppedAt`). The
    // run's status still counts while it holds: it is the same fact, read off
    // the other end of the edge.
    const stopped = [
      ...new Set([
        ...tasks.filter((task) => task.stoppedAt !== null).map((t) => t.id),
        ...cancelled,
      ]),
    ];
    const pending = [...(this.starting.get(projectId) ?? [])].filter(
      (taskId) => !active.some((entry) => entry.id === taskId),
    );
    const running = active.length + pending.length;
    const breakerOpen = isBreakerOpen(project);
    const heldUntil = limitHoldUntil(project);
    const freeSlots = Math.max(0, project.autopilotMaxConcurrent - running);
    // A stand starts no card by itself (`GENIRO_STAND`): its board may be a
    // copy of a real one, whose cards name the user's real folders.
    const handOutWork =
      !environment.standMode &&
      project.autopilotEnabled &&
      !breakerOpen &&
      heldUntil === null &&
      freeSlots > 0;

    const waitingTasks = takesCardsFrom(project.autopilotIntakeStatus)
      ? tasks.filter((task) => task.status === project.autopilotIntakeStatus)
      : [];

    return {
      projectId: project.id,
      enabled: project.autopilotEnabled,
      intakeStatus: project.autopilotIntakeStatus,
      cap: project.autopilotMaxConcurrent,
      running,
      startingTaskIds: pending,
      statusCounts: countByStatus(tasks),
      breakerOpen,
      failureStreak: project.autopilotFailureStreak,
      limitHoldUntil: heldUntil,
      active,
      working,
      folder: project.folder,
      teamSlug: project.teamSlug,
      agentId: project.agentId,
      location: project.location,
      createWorktree: project.createWorktree,
      runSettings: JSON.stringify([
        project.folder,
        project.teamSlug,
        project.agentId,
        project.location,
        project.createWorktree,
      ]),
      waitingTasks,
      cardsById: new Map(tasks.map((task) => [task.id, task])),
      epicsById: await this.epicsOf(waitingTasks, em),
      taskKey: project.taskKey,
      stoppedTaskIds: stopped,
      finishedTaskIds: finished,
      attachedRuns: attached,
      interruptedTasks: new Map(
        tasks.flatMap((task) =>
          task.stoppedAt !== null && task.interruptedBy !== null
            ? [[task.id, task.interruptedBy] as const]
            : [],
        ),
      ),
      freeSlots,
      handOutWork,
    };
  }

  private async epicsOf(
    tasks: readonly Task[],
    em: EntityManager,
  ): Promise<ReadonlyMap<string, Task>> {
    const ids = new Set(
      tasks.flatMap((task) => (task.parentId === null ? [] : [task.parentId])),
    );
    return new Map(
      ids.size === 0
        ? []
        : (await this.taskDao.listByIds([...ids], em)).map((epic) => [
            epic.id,
            epic,
          ]),
    );
  }

  /**
   * Which of this project's cards hold a run that is still live.
   *
   * Asked of the RUNS rather than read off the `in_progress` column, for the
   * reason `TaskRunsService.assertNotAlreadyRunning` gives: a card dragged out
   * of `in_progress` by hand still points at the agent working it, and a count
   * that believed the column would hand out a slot that is not free.
   *
   * It returns the LIST rather than a count because the board needs both, and
   * one query answering both is what keeps them from disagreeing — a card
   * drawn with a spinner while the header counts one fewer is the same class
   * of defect as the `waiting` that counted refused cards.
   *
   * One query for every run at once — the alternative is a read per card, on a
   * path a timer walks for every armed project.
   *
   * The same read also names the cards whose run the user STOPPED (`stopped`),
   * because the answer is on the very rows it already has: a cancelled run is
   * one somebody pressed Stop on, and the splitter needs to know that. It is
   * only half the answer — a run stays `cancelled` only until the user types
   * into its thread — so `readRaw` joins it with the card's own
   * `Task.stoppedAt`, which is what survives that.
   *
   * Only somebody: a run the daemon's own shutdown cut off is deliberately NOT
   * written `cancelled` (`ChatService.shuttingDown` and its executor twin) —
   * it is closed `failed` with an `interrupted` row at the next boot, and its
   * card goes back to the intake column to be picked up again, so quitting the
   * app mid-run never lands a card here.
   *
   * A run that COMPLETED is named as `finished`: its card stays where the agent
   * left it, so it can sit in an intake column the autopilot starts from.
   *
   * `working` is `active` and the cards whose column handed the slot back
   * under an agent still at work.
   */
  private async readRuns(
    tasks: readonly Task[],
    taskKey: string | null,
    em: EntityManager,
  ): Promise<{
    active: RawActiveTask[];
    working: RawActiveTask[];
    stopped: string[];
    finished: string[];
    attached: Map<string, Run>;
  }> {
    const byRunId = new Map(
      tasks
        .filter((task) => task.runId !== null)
        .map((task) => [task.runId as string, task]),
    );
    if (byRunId.size === 0) {
      return {
        active: [],
        working: [],
        stopped: [],
        finished: [],
        attached: new Map(),
      };
    }
    const runs = await this.runDao.queueFactsOf([...byRunId.keys()], em);
    const candidates = runs.filter((run) => {
      const task = byRunId.get(run.id);
      return task !== undefined && this.mayHoldSlot(run, task);
    });
    const unheld = candidates
      .filter((run) => !this.isAtWork(run))
      .map((run) => run.id);
    const deciding =
      unheld.length === 0 ? new Set() : await this.decisionsStanding(unheld);
    const holding = candidates.filter(
      (run) => this.isAtWork(run) || deciding.has(run.id),
    );
    const holdingIds = new Set(holding.map((run) => run.id));
    const workingIds = new Set([
      ...holdingIds,
      ...runs
        .filter((run) => {
          const task = byRunId.get(run.id);
          return task !== undefined && mayWork(run, task) && this.isAtWork(run);
        })
        .map((run) => run.id),
    ]);
    const lastGivenWork = await this.itemDao.lastUserMessageAt(
      [...workingIds],
      em,
    );
    const active: RawActiveTask[] = [];
    const working: RawActiveTask[] = [];
    const stopped: string[] = [];
    const finished: string[] = [];
    const attachedRunIds: string[] = [];
    for (const run of runs) {
      const task = byRunId.get(run.id);
      if (task === undefined) {
        continue;
      }
      const taskId = task.id;
      if (isRunAttached(task, run.archivedAt !== null)) {
        attachedRunIds.push(run.id);
      }
      if (run.status === 'cancelled') {
        stopped.push(taskId);
      }
      if (run.status === 'completed') {
        finished.push(taskId);
      }
      if (!workingIds.has(run.id)) {
        continue;
      }
      // The RUN's own kind, not the card's: the card may have been re-pointed
      // at another agent since, and what is on screen is what is working.
      const entry: RawActiveTask = {
        id: taskId,
        runId: run.id,
        agentKind: run.agentKind,
        title: run.title,
        taskIdentifier: taskIdentifier(taskKey, task.number),
        taskTitle: task.title,
        teamSlug: librarySlugOf(run.teamId),
        startedAt: (lastGivenWork.get(run.id) ?? run.createdAt).toISOString(),
      };
      working.push(entry);
      if (holdingIds.has(run.id)) {
        active.push(entry);
      }
    }
    const attached = await this.attachedRows(attachedRunIds, byRunId, em);
    return { active, working, stopped, finished, attached };
  }

  /**
   * Whether a card's run may take one of the project's slots. None does once
   * its card reaches a column that hands the slot back, whatever the run still
   * does; elsewhere it is {@link mayWork}'s answer.
   */
  private mayHoldSlot(run: QueueRunFacts, task: Task): boolean {
    return !SLOT_RELEASING_STATUSES.has(task.status) && mayWork(run, task);
  }

  /** The attached cards' threads whole: `mayAsk` reads their team copy, and no other card's run needs more than its facts. */
  private async attachedRows(
    runIds: readonly string[],
    byRunId: ReadonlyMap<string, Task>,
    em: EntityManager,
  ): Promise<Map<string, Run>> {
    const attached = new Map<string, Run>();
    for (const run of await this.runDao.rowsInOrder(runIds, em)) {
      const task = byRunId.get(run.id);
      if (task !== undefined) {
        attached.set(task.id, run);
      }
    }
    return attached;
  }

  private async require(
    projectId: string,
    em: EntityManager,
  ): Promise<Project> {
    const project = await this.projectDao.getById(projectId, em);
    if (!project) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `project ${projectId} does not exist`,
      );
    }
    return project;
  }
}

const SLOT_RELEASING_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'in_review',
  'done',
  'canceled',
  'failed',
]);

/**
 * Whether a card's run may be at work, whatever column the card is in. Not an
 * archived run, whatever its status — a pending one would otherwise read as
 * working for good — nor an attached thread that has never had a turn. A live
 * run may; a completed one only while it waits on the user or its work is
 * still out.
 */
function mayWork(run: QueueRunFacts, task: Task): boolean {
  if (run.archivedAt !== null) {
    return false;
  }
  if (!isTerminalRunStatus(run.status)) {
    return !(run.status === 'pending' && isRunAttached(task, false));
  }
  return run.status === 'completed';
}

function countByStatus(
  tasks: readonly { status: TaskStatus }[],
): Record<TaskStatus, number> {
  const counts = Object.fromEntries(
    TASK_STATUSES.map((status) => [status, 0]),
  ) as Record<TaskStatus, number>;
  for (const task of tasks) {
    counts[task.status] += 1;
  }
  return counts;
}
