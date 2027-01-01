import { realpath } from 'node:fs/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type {
  ChatApprovalMode,
  GoalProofCount,
  RunPullRequest,
  TaskStageLine,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { RunLiveWork } from '../../agents/services/run-live-work.service';
import {
  readModelParameters,
  writeModelParameters,
} from '../../agents/utils/model-parameters';
import { resolveValidDirectory } from '../../agents/utils/resolve-directory';
import type { IssueTrackerKind } from '../../mcp-registry/utils/issue-trackers';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { taskIdentifier } from '../../projects/utils/project-key';
import { taskIdOfWorktree } from '../../projects/utils/task-worktree';
import {
  type AgentKind,
  isTerminalRunStatus,
  type RunStatus,
  type TaskRunPlace,
} from '../../runs/runs.types';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import {
  isClosedStatus,
  type TaskHandoff,
  type TaskPrepareCause,
  type TaskPriority,
  type TaskSource,
  type TaskStatus,
  type TaskStatusMove,
  type TaskType,
  type TaskWire,
} from '../tasks.types';
import { releaseTaskRuns } from '../utils/release-task-runs';
import { isRunAttached } from '../utils/run-attached';
import {
  type CardFields,
  changedSince,
  without,
} from '../utils/standing-fields';
import { blockersRefusal, parseBlockedBy } from '../utils/task-blockers';
import { parseTaskFiles } from '../utils/task-files';
import { resolveTaskFolder } from '../utils/task-folder';
import { readHandoff } from '../utils/task-handoff';
import { parseLabels } from '../utils/task-labels';
import { tellsOfTracker, withTrackerUnlinked } from '../utils/task-prompt';
import {
  type CardTracker,
  type CardTrackerState,
  namesSameIssue,
  trackerOf,
  trackerTitle,
  trackerWireOf,
} from '../utils/task-tracker';
import { taskRunFolder, taskWorktreesRoot } from '../utils/task-worktree';
import { isWorkFinished } from '../utils/work-finished';
import { namedWorker, settleWorker, type WorkerFields } from '../utils/worker';
import {
  EpicReaderService,
  type EpicWireFacts,
  NO_EPIC_FACTS,
} from './epic-reader.service';
import { TaskAttachmentService } from './task-attachment.service';
import { TaskEventBus } from './task-events.bus';

/** A run's ending held off for the archive that is closing its card. */
export interface HeldSettle {
  runId: string;
  status: RunStatus;
  from: 'event' | 'reconcile';
}

/** What {@link TasksService.update} may change on a card. */
export type TaskUpdatePatch = {
  type?: TaskType;
  /** The epic to move the card into; `null` takes it out of its epic. */
  parentId?: string | null;
  handoff?: TaskHandoff;
  title?: string;
  description?: string | null;
  /** The description the writer started from; one that moved on refuses the patch. */
  expectedDescription?: string | null;
  labels?: string[];
  /** REPLACES the whole list; `[]` clears it. */
  blockedBy?: string[];
  priority?: TaskPriority;
  dueDate?: string | null;
  folder?: string | null;
  agentKind?: AgentKind | null;
  model?: string | null;
  effort?: string | null;
  contextWindow?: string | null;
  modelParameters?: Record<string, string> | null;
  approval?: ChatApprovalMode | null;
  configDir?: string | null;
  teamSlug?: string | null;
  agentId?: string | null;
  createWorktree?: boolean | null;
  location?: string | null;
  branch?: string | null;
  worktreePath?: string | null;
  runId?: string | null;
  /** The agent's report; `null` clears it. Stamps `reportedAt` either way. */
  report?: string | null;
};

/** What a new card is made from. */
export interface NewTask {
  /** Chosen by a caller whose cards name each other; made here otherwise. */
  id?: string;
  projectId: string;
  type?: TaskType;
  /** The epic it belongs to. */
  parentId?: string | null;
  title: string;
  description?: string;
  status?: TaskStatus;
  labels?: string[];
  /** Ids of cards of the same project this card waits on. */
  blockedBy?: string[];
  priority?: TaskPriority;
  dueDate?: string;
  /** Absent = run in the project's folder. See {@link Task.folder}. */
  folder?: string;
  /** The run configuration; absent throughout = inherit the project's. */
  agentKind?: AgentKind;
  model?: string;
  effort?: string;
  contextWindow?: string;
  modelParameters?: Record<string, string>;
  approval?: ChatApprovalMode;
  configDir?: string;
  teamSlug?: string;
  agentId?: string;
  createWorktree?: boolean;
  location?: string;
  source?: TaskSource;
  sourceRef?: string;
  /** The issue it is linked to; its key becomes the card's `sourceRef`. */
  tracker?: CardTracker;
}

/** What one reading found of a linked card's issue; `issue` null when the tracker has it no more. */
export interface TrackerReading {
  kind: IssueTrackerKind;
  issueId: string;
  readAt: string;
  connection: CardTrackerState['connection'];
  issue:
    | (Pick<CardTracker, 'key' | 'url'> &
        Pick<CardTrackerState, 'status' | 'cut'> & {
          title: string;
          /** Undefined when the tracker did not say: the card keeps its own. */
          description?: string | null;
        })
    | null;
}

/**
 * Tasks: the cards on a project's board.
 *
 * Every task names a project, so this module depends on `ProjectsModule` and
 * that module does not depend back — see `ProjectsModule`'s own note on why
 * the DAO it needs is provided rather than imported.
 */
@Injectable()
export class TasksService implements OnModuleInit {
  private readonly logger = new Logger(TasksService.name);

  /**
   * Tasks whose run start is in flight, claimed synchronously by
   * `TaskRunsService.start`.
   *
   * `TasksService.moveStatus` is a compare-and-set, and it is what stops two
   * BOARDS double-starting one card — but it reads and then writes with an
   * await between, so two requests arriving together can both find the card in
   * `todo` and both pass. `ChatService.sendMessage` closes the identical
   * window with the identical mechanism, and its reasoning applies unchanged:
   * reserve before the first await, since the cost of losing the race is two
   * agents in two worktrees working one task.
   *
   * Held HERE rather than on the starting service because the settle reads it
   * too (`isStarting`): a start moves the card to `in_progress` before its run
   * is working, and in that window the card still names a SETTLED run — the
   * previous one, or the very run the start is about to continue — which the
   * board's reconcile would otherwise settle the card out of again.
   */
  private readonly starting = new Set<string>();

  /**
   * Starting tasks a reconcile was held off for (`deferReconcile`), owed one
   * as soon as the start lets go — see `releaseStart`.
   */
  private readonly reconcileOwed = new Set<string>();

  /** What `releaseStart` calls for an owed reconcile — the settle's own. */
  private owedReconcile: ((taskId: string) => void) | null = null;

  /** Cards an archive is closing, each with the settle held off meanwhile. */
  private readonly closing = new Map<string, HeldSettle | null>();

  /**
   * Cards whose worktree may go once their run is done with it, by run id:
   * Done cards whose settled run still had live work when they would have
   * finished, and cards deleted while their agent worked. Asked again whenever
   * that work may have ended. In memory: a restart ends monitors and command
   * actions, and main's reaper asks `finishedAmong` at every daemon start.
   */
  private readonly finishWithheld = new Map<
    string,
    Pick<Task, 'id' | 'projectId' | 'status'>
  >();
  private readonly finishChecks = new Map<string, Promise<void>>();

  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly events: TaskEventBus,
    private readonly attachments: TaskAttachmentService,
    private readonly runDao: RunDao,
    private readonly liveWork: RunLiveWork,
    @Optional() private readonly epics?: EpicReaderService,
  ) {}

  /** What to do once a task of an epic came, went or changed its column; `EpicsService` owns it and depends on this service. */
  private epicTouched: (epicId: string) => void = () => undefined;

  useEpicTouched(touched: (epicId: string) => void): void {
    this.epicTouched = touched;
  }

  /** Tells the threads on other machines what an Unlink took back; `UnlinksThereService` owns it and depends on this service. */
  tellUnlinksThere: () => void = () => undefined;

  useUnlinksThere(tell: () => void): void {
    this.tellUnlinksThere = tell;
  }

  /** By thread of another machine, what is on its way to it. */
  private readonly toldThere = new Map<string, Promise<unknown>>();

  /**
   * Hands `send` the card as it stands when its turn comes. One thing after
   * another for one thread, so an older block never lands on a newer one; the
   * line of the project waits for no machine.
   */
  tellThere<T>(
    runId: string,
    taskId: string,
    send: (card: Task) => Promise<T>,
  ): Promise<T> {
    const mine = (this.toldThere.get(runId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => send(await this.require(taskId, this.em.fork())));
    this.toldThere.set(runId, mine);
    const done = (): void => {
      if (this.toldThere.get(runId) === mine) {
        this.toldThere.delete(runId);
      }
    };
    mine.then(done, done);
    return mine;
  }

  private touchEpics(...epicIds: (string | null)[]): void {
    for (const id of new Set(epicIds)) {
      if (id !== null) {
        this.epicTouched(id);
      }
    }
  }

  onModuleInit(): void {
    this.liveWork.changes().subscribe((runId) => {
      if (this.finishWithheld.has(runId)) {
        void this.recheckFinish(runId);
      }
    });
  }

  /** Claim `taskId`'s start; false when one is already in flight. */
  claimStart(taskId: string): boolean {
    if (this.starting.has(taskId)) {
      return false;
    }
    this.starting.add(taskId);
    return true;
  }

  /**
   * End `taskId`'s start, and hand on the reconcile it held off, if any.
   *
   * A start does not always leave the board an event to reconcile on: one
   * pressed from `in_progress` that then fails moves the card from
   * `in_progress` to `in_progress`, which announces nothing — so a reconcile
   * dropped during it would be lost until the board reloads, the card left
   * holding its slot on a settled run.
   */
  releaseStart(taskId: string): void {
    this.starting.delete(taskId);
    if (this.reconcileOwed.delete(taskId)) {
      this.owedReconcile?.(taskId);
    }
  }

  /** Whether a run start for `taskId` is in flight right now. */
  isStarting(taskId: string): boolean {
    return this.starting.has(taskId);
  }

  /** Record that a reconcile of `taskId` was held off by its start. */
  deferReconcile(taskId: string): void {
    if (this.starting.has(taskId)) {
      this.reconcileOwed.add(taskId);
    }
  }

  /**
   * Install the settle's reconcile of one card, for `releaseStart` to call —
   * installed rather than injected because the settle depends on this service.
   */
  useOwedReconcile(reconcile: (taskId: string) => void): void {
    this.owedReconcile = reconcile;
  }

  /** Claim `taskId` for an archive closing it; false when one already has. */
  claimClose(taskId: string): boolean {
    if (this.closing.has(taskId)) {
      return false;
    }
    this.closing.set(taskId, null);
    return true;
  }

  /**
   * True when an archive holds `taskId`, so `settle` waits for it. An `event`
   * is kept over a `reconcile`: only it counts the ending of a card that has
   * left In progress by then.
   */
  holdSettle(taskId: string, settle: HeldSettle): boolean {
    const held = this.closing.get(taskId);
    if (held === undefined) {
      return false;
    }
    if (held?.from !== 'event' || settle.from === 'event') {
      this.closing.set(taskId, settle);
    }
    return true;
  }

  /** End the archive's claim; answers the settle it held off. */
  releaseClose(taskId: string): HeldSettle | null {
    const held = this.closing.get(taskId) ?? null;
    this.closing.delete(taskId);
    return held;
  }

  /**
   * Which of these cards' work is FINISHED (`isWorkFinished`). A card that is
   * no longer there counts once no thread works in the worktree it left.
   *
   * Asked by the Electron main process about the worktrees its registry still
   * holds — the one reader that knows which directories exist and nothing
   * about what became of their cards — which is why it answers for a list.
   */
  async finishedAmong(
    taskIds: readonly string[],
  ): Promise<{ taskIds: string[] }> {
    const em = this.em.fork();
    const finished: string[] = [];
    for (const taskId of new Set(taskIds)) {
      const task = await this.taskDao.getById(taskId, em);
      const free =
        task === null
          ? !(await this.isWorktreeInUse(taskId, em))
          : await this.isFinished(task, em);
      if (free) {
        finished.push(taskId);
      }
    }
    return { taskIds: finished };
  }

  /**
   * A Done card's run has settled: tell every board its work is finished,
   * without moving the card (`TaskChangedEvent.reason`) — or, while the run
   * still has live work, once that work ends. True when it was announced now.
   */
  async finishWhenFree(
    task: Pick<Task, 'id' | 'projectId' | 'status' | 'runId'>,
  ): Promise<boolean> {
    if (await this.judgeFinish(task, this.em.fork())) {
      this.announceFinished(task);
      return true;
    }
    return false;
  }

  /**
   * A card changed with no column moved: its own run started or settled (the
   * board's running count moved), or its start request was filed, answered or
   * ended (`TaskWire.startRequest`).
   */
  announceInPlace(task: Pick<Task, 'id' | 'projectId' | 'status'>): void {
    this.events.publishTaskChanged({
      taskId: task.id,
      projectId: task.projectId,
      status: task.status,
    });
  }

  private announceFinished(
    task: Pick<Task, 'id' | 'projectId' | 'status'>,
  ): void {
    this.events.publishTaskChanged({
      taskId: task.id,
      projectId: task.projectId,
      status: task.status,
      reason: 'work-finished',
    });
  }

  /** A card was deleted; with a `reason` only once its worktree is free to go. */
  private announceDeleted(
    card: Pick<Task, 'id' | 'projectId' | 'status'>,
    free: boolean,
  ): void {
    this.events.publishTaskChanged({
      taskId: card.id,
      projectId: card.projectId,
      status: card.status,
      ...(free ? { reason: 'deleted' as const } : {}),
    });
  }

  /** Ask again whether the withheld card of this run is finished now. */
  async recheckFinish(runId: string): Promise<void> {
    const previous = this.finishChecks.get(runId) ?? Promise.resolve();
    const check = previous.then(async () => {
      const withheld = this.finishWithheld.get(runId);
      if (withheld === undefined) {
        return;
      }
      const em = this.em.fork();
      const task = await this.taskDao.getById(withheld.id, em);
      if (task === null) {
        if (!(await this.isWorktreeInUse(withheld.id, em))) {
          this.finishWithheld.delete(runId);
          this.announceDeleted(withheld, true);
        }
        return;
      }
      if (task.runId !== runId || !isClosedStatus(task.status)) {
        this.finishWithheld.delete(runId);
        return;
      }
      if (await this.judgeFinish(task, em)) {
        this.announceFinished(task);
      }
    });
    const settled = check.catch((error: unknown) => {
      this.logger.warn(
        `could not re-check whether run ${runId}'s card is finished: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    this.finishChecks.set(runId, settled);
    await settled;
    if (this.finishChecks.get(runId) === settled) {
      this.finishChecks.delete(runId);
    }
  }

  /**
   * Whether a card's work is finished now; a Done card whose settled run
   * still holds live work is withheld, to be asked again when that work ends.
   */
  private async judgeFinish(
    task: Pick<Task, 'id' | 'projectId' | 'status' | 'runId'>,
    em: EntityManager,
  ): Promise<boolean> {
    const { status, heldBy } = await this.workOf(task.runId, em);
    const wasWithheld =
      task.runId !== null && this.finishWithheld.delete(task.runId);
    if (isWorkFinished(task.status, status, heldBy !== null)) {
      return true;
    }
    if (
      isClosedStatus(task.status) &&
      task.runId !== null &&
      heldBy !== null &&
      (status === null || isTerminalRunStatus(status))
    ) {
      this.finishWithheld.set(task.runId, {
        id: task.id,
        projectId: task.projectId,
        status: task.status,
      });
      if (!wasWithheld) {
        this.logger.log(
          `card ${task.id} is closed but its run ${task.runId} still holds ${heldBy}: its worktree is kept until that ends`,
        );
      }
    }
    return false;
  }

  private async isFinished(task: Task, em: EntityManager): Promise<boolean> {
    const { status, heldBy } = await this.workOf(task.runId, em);
    return isWorkFinished(task.status, status, heldBy !== null);
  }

  /**
   * Whether a thread still works in a deleted card's worktree. Asked of the
   * folder, since the delete let go of the runs that worked the card.
   */
  private async isWorktreeInUse(
    taskId: string,
    em: EntityManager,
  ): Promise<boolean> {
    if (this.starting.has(taskId)) {
      return true;
    }
    // A run stores the resolved path of its folder, and the data folder may be
    // reached through a link.
    const root = taskWorktreesRoot();
    const roots = new Set([root, await realpath(root).catch(() => root)]);
    for (const place of roots) {
      const placed = await this.runDao.placedUnder(
        taskRunFolder(taskId, place),
        em,
      );
      if (
        placed.some(
          (run) =>
            run.status === 'running' || this.liveWork.heldBy(run.id) !== null,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  async listForProject(projectId: string): Promise<TaskWire[]> {
    const em = this.em.fork();
    await this.requireProject(projectId, em);
    return this.wiresOf(await this.taskDao.listBoard(projectId, em), em);
  }

  /** Every project's cards, for the board with no project picked. */
  async listAll(): Promise<TaskWire[]> {
    const em = this.em.fork();
    return this.wiresOf(await this.taskDao.listAll(em), em);
  }

  /**
   * Put one column's cards in the order a drag left them.
   *
   * Positions are rewritten `0..n-1` over the named cards alone. A card of the
   * same column the client did not name — another project's — keeps its
   * own, which leaves every project's internal order intact. The board writes an
   * order only while it shows one project.
   * A named card that has left `status` since the drag began is skipped rather
   * than pulled back into a column someone else moved it out of — decided by
   * the database per card, so a move landing mid-reorder keeps its position.
   */
  async reorder(
    status: TaskStatus,
    ids: readonly string[],
  ): Promise<TaskWire[]> {
    const em = this.em.fork();
    const unique = [...new Set(ids)];
    const byId = new Map(
      (await this.taskDao.listByIds(unique, em)).map((task) => [task.id, task]),
    );
    const at = new Date();
    const ordered: Task[] = [];
    // One transaction, so a column of thousands commits once rather than once
    // per card on the daemon's single thread.
    await em.transactional(async (tx) => {
      for (const id of unique) {
        const task = byId.get(id);
        if (task === undefined || task.status !== status) {
          continue;
        }
        const position = ordered.length;
        if (
          await this.taskDao.setPositionIfInStatus(id, status, position, at, tx)
        ) {
          // Carried by hand: the conditional UPDATE went around the UnitOfWork.
          task.position = position;
          task.updatedAt = at;
          ordered.push(task);
        }
      }
    });

    const announced = new Set<string>();
    for (const task of ordered) {
      if (!announced.has(task.projectId)) {
        announced.add(task.projectId);
        this.events.publishTaskChanged({
          taskId: task.id,
          projectId: task.projectId,
          status,
        });
      }
    }
    return this.wiresOf(ordered, em);
  }

  /**
   * Cards as the wire has them, with ONE pull-request query for the whole set
   * rather than one per card — {@link wireOf} is for the single-card paths.
   */
  private async wiresOf(
    tasks: readonly Task[],
    em: EntityManager,
  ): Promise<TaskWire[]> {
    const runIds = tasks
      .map((task) => task.runId)
      .filter((runId): runId is string => runId !== null);
    const facts = await this.runDao.boardFactsOf(runIds, em);
    const blockers = await this.blockersOf(tasks, em);
    const epics = await this.epicFacts(tasks, em);
    return tasks.map((task) =>
      task.runId === null
        ? toWire(task, [], null, null, blockers, false, null, epics)
        : toWire(
            task,
            facts.pullRequests.get(task.runId) ?? [],
            facts.stages.get(task.runId) ?? null,
            facts.proofs.get(task.runId) ?? null,
            blockers,
            facts.archived.has(task.runId),
            facts.workplaces.get(task.runId) ?? null,
            epics,
          ),
    );
  }

  private epicFacts(
    tasks: readonly Task[],
    em: EntityManager,
  ): Promise<EpicWireFacts> {
    return this.epics?.factsFor(tasks, em) ?? Promise.resolve(NO_EPIC_FACTS);
  }

  /** The live cards the given cards wait on, by id — one query for all of them. */
  private async blockersOf(
    tasks: readonly Task[],
    em: EntityManager,
  ): Promise<ReadonlyMap<string, Task>> {
    const ids = [
      ...new Set(tasks.flatMap((task) => parseBlockedBy(task.blockedBy))),
    ];
    if (ids.length === 0) {
      return new Map();
    }
    const found = await this.taskDao.listByIds(ids, em);
    return new Map(found.map((card) => [card.id, card]));
  }

  /**
   * Refuse a list of blockers the card cannot wait on: itself, a card of
   * another project, one that does not exist, or one that already waits on
   * this card — directly or through others — which would hold both forever.
   * `taskId` is null for a card being created.
   */
  private async refuseBadBlockers(
    taskId: string | null,
    project: Project,
    blockerIds: readonly string[],
    em: EntityManager,
  ): Promise<void> {
    if (blockerIds.length === 0) {
      return;
    }
    const board = await this.taskDao.listBoard(project.id, em);
    if (
      board.some(
        (card) =>
          card.type === 'epic' &&
          (blockerIds.includes(card.id) || card.id === taskId),
      )
    ) {
      throw epicCannotWait();
    }
    const byId = new Map(board.map((card) => [card.id, card]));
    const outside = blockerIds.filter((id) => !byId.has(id));
    const elsewhere = new Map<string, string>();
    for (const card of outside.length === 0
      ? []
      : await this.taskDao.listByIds(outside, em)) {
      const owner = await this.projectDao.getById(card.projectId, em);
      elsewhere.set(card.id, cardName(card, owner));
    }
    const refusal = blockersRefusal({
      taskId,
      blockerIds,
      cards: new Map(
        board.map((card) => [
          card.id,
          {
            id: card.id,
            title: card.title,
            status: card.status,
            blockedBy: parseBlockedBy(card.blockedBy),
          },
        ]),
      ),
      elsewhere,
      name: (card) => cardName(byId.get(card.id)!, project),
    });
    if (refusal !== null) {
      throw new BadRequestException(
        'TASK_BLOCKED_BY_INVALID',
        `blockedBy refused: ${refusal}. Nothing was saved.`,
      );
    }
  }

  async get(taskId: string): Promise<TaskWire> {
    const em = this.em.fork();
    return this.wireOf(await this.require(taskId, em), em);
  }

  /**
   * Record that the autopilot could not prepare this card's worktree, stamped
   * with the daemon's own clock — the backoff in `TaskQueueService` counts from
   * it. See `Task.prepareFailedAt`.
   *
   * Only for a card still in its project's intake column: a report that lands
   * after another start of the card won (a Run press preparing the same
   * worktree) would otherwise mark a card that is being worked. Announced,
   * because no run or move announces it and the board re-reads the queue only
   * on a card event.
   */
  async recordPrepareFailure(
    taskId: string,
    reason: string,
    cause: TaskPrepareCause = 'worktree',
  ): Promise<TaskWire> {
    const em = this.em.fork();
    const task = await this.require(taskId, em);
    const project = await this.requireProject(task.projectId, em);
    if (task.status !== project.autopilotIntakeStatus) {
      return this.wireOf(task, em);
    }
    await this.taskDao.setPrepareFailure(
      taskId,
      { at: new Date(), reason, cause },
      em,
    );
    this.events.publishTaskChanged({
      taskId,
      projectId: task.projectId,
      status: task.status,
    });
    return this.wireOf(task, em);
  }

  /**
   * One card as the wire has it, its run's pull requests included.
   *
   * Every single-task path goes through here rather than through {@link toWire}
   * directly, and that is what keeps the field honest on the paths that are NOT
   * the listing: a rename answers with the card the client then writes into its
   * board state, so a `toWire` that could not reach the run would have a saved
   * title silently take the card's pull requests off screen until the next
   * refetch.
   *
   * A card with no run costs no query at all.
   */
  private async wireOf(task: Task, em: EntityManager): Promise<TaskWire> {
    const blockers = await this.blockersOf([task], em);
    const epics = await this.epicFacts([task], em);
    if (task.runId === null) {
      return toWire(task, [], null, null, blockers, false, null, epics);
    }
    const facts = await this.runDao.boardFactsOf([task.runId], em);
    return toWire(
      task,
      facts.pullRequests.get(task.runId) ?? [],
      facts.stages.get(task.runId) ?? null,
      facts.proofs.get(task.runId) ?? null,
      blockers,
      facts.archived.has(task.runId),
      facts.workplaces.get(task.runId) ?? null,
      epics,
    );
  }

  async create(input: NewTask): Promise<TaskWire> {
    const em = this.em.fork();
    const created = await em.transactional((tx) => this.insertCard(input, tx));
    this.touchEpics(created.parentId);
    this.events.publishTaskChanged({
      taskId: created.id,
      projectId: created.projectId,
      status: created.status,
    });
    return this.wireOf(created, em);
  }

  /**
   * {@link create} for a client's press, which may be repeated under the same
   * `id`, or changed and sent under another with `earlierIds`. The card one of
   * them already made is the answer, as it stands: nothing is made or written.
   */
  createOnce({
    earlierIds = [],
    ...input
  }: NewTask & { earlierIds?: string[] }): Promise<TaskWire> {
    const { id, ...named } = input;
    if (id === undefined) {
      return this.create(named);
    }
    return this.serialized(input.projectId, async () => {
      const em = this.em.fork();
      for (const sent of [id, ...earlierIds]) {
        const made = await this.taskDao.getById(sent, em);
        if (made !== null) {
          return this.wireOf(made, em);
        }
      }
      const deleted = await this.taskDao.getByIdIncludingDeleted(id, em);
      return this.create(deleted === null ? input : named);
    });
  }

  /** File a card for the issue its `sourceRef` names, unless a live card of the project already stands for it. */
  createForRef(input: NewTask & { sourceRef: string }): Promise<TaskWire> {
    return this.serialized(input.projectId, async () => {
      const em = this.em.fork();
      const project = await this.requireProject(input.projectId, em);
      const held = (await this.taskDao.listIssueRefs(project.id, em)).find(
        (card) => namesSameIssue(card, input.sourceRef),
      );
      if (held !== undefined) {
        throw new ConflictException(
          'TASK_SOURCE_REF_TAKEN',
          `${input.sourceRef} is already on this board as ${taskIdentifier(project.taskKey, held.number) ?? held.id} (${held.status}). Nothing was created. Read it with get_task; if this is different work, leave sourceRef out`,
        );
      }
      return this.create(input);
    });
  }

  /**
   * The one writer of a linked card's title, description and tracker fields
   * once it exists: nothing else of the card moves. A card deleted, unlinked,
   * linked elsewhere or read more recently meanwhile is left as it is.
   */
  async applyTracker(
    taskId: string,
    reading: TrackerReading,
  ): Promise<'updated' | 'unchanged' | 'missing'> {
    const known = await this.taskDao.getById(taskId, this.em.fork());
    if (known === null) {
      return 'unchanged';
    }
    return this.serialized(known.projectId, async () => {
      const em = this.em.fork();
      const task = await this.taskDao.getById(taskId, em);
      const held = task === null ? null : trackerOf(task);
      if (
        task === null ||
        held?.kind !== reading.kind ||
        held.issueId !== reading.issueId ||
        held.state.readAt > reading.readAt
      ) {
        return 'unchanged';
      }
      const { issue } = reading;
      const next = {
        title: issue?.title ?? task.title,
        description:
          issue?.description === undefined
            ? task.description
            : issue.description,
        sourceRef: issue?.key ?? task.sourceRef,
        trackerUrl: issue === null ? task.trackerUrl : issue.url,
      };
      const state: CardTrackerState = {
        status: issue === null ? held.state.status : issue.status,
        cut: issue?.description === undefined ? held.state.cut : issue.cut,
        missing: issue === null,
        readAt: reading.readAt,
        connection: reading.connection,
      };
      const changed =
        next.title !== task.title ||
        (next.description ?? '') !== (task.description ?? '') ||
        next.sourceRef !== task.sourceRef ||
        next.trackerUrl !== task.trackerUrl ||
        state.missing !== held.state.missing ||
        state.cut !== held.state.cut ||
        JSON.stringify(state.status) !== JSON.stringify(held.state.status);
      await this.taskDao.writeTracker(
        taskId,
        { ...next, trackerState: JSON.stringify(state) },
        changed ? new Date() : null,
        em,
      );
      this.announceInPlace(task);
      return issue === null ? 'missing' : changed ? 'updated' : 'unchanged';
    });
  }

  /** Every chat the card ever ran in keeps its instructions for the next message, so each loses the leave to touch the issue. */
  private async forgetTracker(
    taskId: string,
    em: EntityManager,
  ): Promise<void> {
    for (const run of await this.runDao.listTaskInstructions(taskId, em)) {
      // The row of a thread elsewhere is a copy: it says so once that machine took it.
      if (run.location === null && tellsOfTracker(run.taskInstructions)) {
        await this.runDao.setTaskInstructions(
          run.id,
          withTrackerUnlinked(run.taskInstructions),
          em,
        );
      }
    }
  }

  /** Makes a linked card an ordinary one: its text stays and is the user's to edit, and `sourceRef` still names the issue. */
  async unlinkTracker(taskId: string): Promise<TaskWire> {
    const { projectId } = await this.require(taskId, this.em.fork());
    return this.serialized(projectId, async () => {
      const em = this.em.fork();
      const task = await em.transactional(async (tx) => {
        const card = await this.require(taskId, tx);
        letGoOfTracker(card);
        await tx.flush();
        await this.forgetTracker(card.id, tx);
        return card;
      });
      this.announceInPlace(task);
      this.tellUnlinksThere();
      return this.wireOf(task, em);
    });
  }

  /**
   * Hands `write` the card as it stands now, in the line an Unlink waits in: a
   * run's block written from an older reading would give back the leave that
   * Unlink has just taken.
   */
  async withCurrentCard<T>(
    taskId: string,
    write: (card: Task) => Promise<T>,
  ): Promise<T> {
    const { projectId } = await this.require(taskId, this.em.fork());
    return this.serialized(projectId, async () =>
      write(await this.require(taskId, this.em.fork())),
    );
  }

  /**
   * File one card inside the caller's transaction, announcing nothing. The
   * counter and the position are read-modify-writes over values that must not
   * repeat, so a card is never filed outside one.
   */
  async insertCard(input: NewTask, tx: EntityManager): Promise<Task> {
    const status = input.status ?? 'backlog';
    // The card's number, from the PROJECT's own counter — never from
    // `max(number)`, which would reuse the number of a deleted card and let
    // two commits name different work by one identifier.
    const project = await this.requireProject(input.projectId, tx);
    const blockedBy = [...new Set(input.blockedBy ?? [])];
    const type = input.type ?? 'task';
    if (type === 'epic' && blockedBy.length > 0) {
      throw epicCannotWait();
    }
    await this.refuseBadEpic(type, input.parentId ?? null, project.id, tx);
    await this.refuseBadBlockers(null, project, blockedBy, tx);
    project.taskCounter += 1;
    const number = project.taskCounter;
    return this.taskDao.create(
      {
        ...(input.id === undefined ? {} : { id: input.id }),
        projectId: input.projectId,
        type,
        parentId: input.parentId ?? null,
        title: input.title,
        number,
        description: input.description ?? null,
        status,
        labels: JSON.stringify(input.labels ?? []),
        blockedBy: JSON.stringify(blockedBy),
        priority: input.priority ?? 'none',
        dueDate: input.dueDate ?? null,
        folder:
          input.folder === undefined ? null : resolveTaskFolder(input.folder),
        ...workerFieldsOf(input),
        createWorktree: input.createWorktree ?? null,
        location: input.location ?? null,
        source: input.source ?? 'geniro',
        sourceRef: input.tracker?.key ?? input.sourceRef ?? null,
        trackerKind: input.tracker?.kind ?? null,
        trackerIssueId: input.tracker?.issueId ?? null,
        trackerUrl: input.tracker?.url ?? null,
        trackerState:
          input.tracker === undefined
            ? null
            : JSON.stringify(input.tracker.state),
        // Appended to the end of its column, never inserted: a new card is
        // the user's newest thought and moving it is one drag away.
        position: await this.taskDao.nextPositionIn(
          input.projectId,
          status,
          tx,
        ),
      },
      tx,
    );
  }

  /** Replace what a card waits for inside the caller's transaction, refusing a list it cannot wait on. */
  async writeBlockers(
    task: Task,
    blockerIds: readonly string[],
    tx: EntityManager,
  ): Promise<void> {
    const project = await this.requireProject(task.projectId, tx);
    await this.refuseBadBlockers(task.id, project, blockerIds, tx);
    task.blockedBy = JSON.stringify([...new Set(blockerIds)]);
    await tx.flush();
  }

  /** Refuse an epic a card cannot belong to. */
  private async refuseBadEpic(
    type: TaskType,
    epicId: string | null,
    projectId: string,
    em: EntityManager,
  ): Promise<void> {
    if (epicId === null) {
      return;
    }
    if (type === 'epic') {
      throw new BadRequestException(
        'EPIC_NO_PARENT',
        'an initiative holds tasks, never another initiative',
      );
    }
    const epic = await this.taskDao.getById(epicId, em);
    if (
      epic === null ||
      epic.type !== 'epic' ||
      epic.projectId !== projectId ||
      isClosedStatus(epic.status)
    ) {
      throw new BadRequestException(
        'EPIC_INVALID',
        `there is no open initiative ${epicId} on this project's board`,
      );
    }
  }

  /** Refuse a change of a card's type its work or its place does not allow. */
  private async refuseBadType(
    task: Task,
    type: TaskType,
    em: EntityManager,
  ): Promise<void> {
    if (type === 'epic') {
      if (task.trackerKind !== null) {
        throw new BadRequestException(
          'EPIC_CONVERT_LINKED',
          `this task is linked to ${trackerTitle(task.trackerKind)}, and an initiative's goal is written in Geniro: unlink it first`,
        );
      }
      const { status, heldBy } = await this.workOf(task.runId, em);
      if (
        this.starting.has(task.id) ||
        heldBy !== null ||
        (status !== null && !isTerminalRunStatus(status))
      ) {
        throw new ConflictException(
          'EPIC_CONVERT_BUSY',
          'an agent works this task: stop it before making the task an initiative',
        );
      }
      const board = await this.taskDao.listBoard(task.projectId, em);
      if (
        parseBlockedBy(task.blockedBy).length > 0 ||
        board.some((card) => parseBlockedBy(card.blockedBy).includes(task.id))
      ) {
        throw epicCannotWait();
      }
      return;
    }
    const plans = await this.epics?.hasPlan(task.id, em);
    if (
      plans === true ||
      (await this.taskDao.listOfEpics([task.id], em)).length > 0
    ) {
      throw new BadRequestException(
        'EPIC_HOLDS_TASKS',
        'an initiative with tasks or an approved plan stays an initiative',
      );
    }
  }

  /**
   * Change a task's own fields. Deliberately NOT its status — that goes
   * through {@link moveStatus}, which is conditional.
   */
  /** The blockedBy writes in flight, per project — see {@link update}. */
  private readonly blockerWrites = new Map<string, Promise<unknown>>();

  update(taskId: string, patch: TaskUpdatePatch): Promise<TaskWire> {
    return this.inBlockerOrder(taskId, patch, async () => {
      const em = this.em.fork();
      const task = await this.require(taskId, em);
      const left = task.parentId;
      await this.applyUpdate(task, patch, em);
      this.announceUpdate(task, left);
      return this.wireOf(task, em);
    });
  }

  /**
   * {@link update} for the fields that are still as they were `before`, read
   * in the transaction that writes them: what somebody changed since stays
   * theirs. Answers the fields left alone.
   */
  updateStanding(
    taskId: string,
    patch: Omit<TaskUpdatePatch, 'expectedDescription'>,
    before: CardFields,
  ): Promise<string[]> {
    return this.inBlockerOrder(taskId, patch, async () => {
      const { task, left, kept } = await this.em
        .fork()
        .transactional(async (tx) => {
          const held = await this.require(taskId, tx);
          const changed = changedSince(Object.keys(patch), before, held);
          const epic = held.parentId;
          await this.applyUpdate(held, without(patch, changed), tx);
          return { task: held, left: epic, kept: changed };
        });
      this.announceUpdate(task, left);
      return kept;
    });
  }

  private async inBlockerOrder<T>(
    taskId: string,
    patch: TaskUpdatePatch,
    write: () => Promise<T>,
  ): Promise<T> {
    if (patch.blockedBy === undefined) {
      return write();
    }
    // Serialized per project: the loop check reads the board and the write
    // lands after it, so two edits crossing (A blocked by B, B by A) would each
    // pass against a board without the other and save a loop.
    const { projectId } = await this.require(taskId, this.em.fork());
    return this.serialized(projectId, write);
  }

  /** Run a write that settles what a project's cards wait for after the ones before it. */
  async serialized<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    const write = (this.blockerWrites.get(projectId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(work);
    this.blockerWrites.set(projectId, write);
    try {
      return await write;
    } finally {
      if (this.blockerWrites.get(projectId) === write) {
        this.blockerWrites.delete(projectId);
      }
    }
  }

  private async applyUpdate(
    task: Task,
    patch: TaskUpdatePatch,
    em: EntityManager,
  ): Promise<void> {
    refuseTrackerText(task, patch);
    // Checked before anything is set on the managed row: the board query below
    // may flush, and a refusal must leave the card exactly as it was.
    const blockedBy =
      patch.blockedBy === undefined ? undefined : [...new Set(patch.blockedBy)];
    if (blockedBy !== undefined) {
      await this.refuseBadBlockers(
        task.id,
        await this.requireProject(task.projectId, em),
        blockedBy,
        em,
      );
    }

    const type = patch.type ?? task.type;
    const parentId =
      patch.parentId === undefined ? task.parentId : patch.parentId;
    if (patch.type !== undefined && patch.type !== task.type) {
      if (type === 'epic' || task.type === 'epic') {
        await this.refuseBadType(task, type, em);
      }
    }
    if (parentId !== null && (parentId !== task.parentId || type === 'epic')) {
      await this.refuseBadEpic(type, parentId, task.projectId, em);
    }

    if (type === 'epic' && task.type !== 'epic') {
      task.runId = null;
      task.runAttachedAt = null;
      task.attachedRunEnding = null;
    }
    if (task.type === 'epic' && type !== 'epic') {
      // Left by an older build, which made initiatives of linked cards.
      letGoOfTracker(task);
    }
    task.type = type;
    task.parentId = parentId;
    if (patch.handoff !== undefined) {
      task.handoff = JSON.stringify(patch.handoff);
    }
    if (patch.title !== undefined) {
      task.title = patch.title;
    }
    if (
      patch.description !== undefined &&
      patch.expectedDescription === undefined
    ) {
      task.description = patch.description;
    }
    if (patch.priority !== undefined) {
      task.priority = patch.priority;
    }
    if (patch.dueDate !== undefined) {
      // `null` CLEARS the date, which is why this reads `!== undefined` rather
      // than a truthiness check: a task whose due date is dropped has to lose
      // it, while the field being absent from the patch means leave it alone.
      task.dueDate = patch.dueDate;
    }
    if (patch.labels !== undefined) {
      task.labels = JSON.stringify(patch.labels);
    }
    if (blockedBy !== undefined) {
      task.blockedBy = JSON.stringify(blockedBy);
    }
    if (patch.folder !== undefined) {
      // `null` hands the card back to the project's folder; a path is checked
      // and canonicalized here, at the seam furthest from the worktree it will
      // be cut from — the same rule `worktreePath` below states in full.
      task.folder =
        patch.folder === null ? null : resolveTaskFolder(patch.folder);
    }
    // The run configuration, each on `folder`'s contract above: `null` hands
    // the field back to the project's default, absent leaves it alone.
    // A parameter and a window are only valid for the CLI and model they were picked under.
    const repointed =
      (patch.agentKind !== undefined && patch.agentKind !== task.agentKind) ||
      (patch.teamSlug !== undefined && patch.teamSlug !== task.teamSlug) ||
      (patch.model !== undefined && patch.model !== task.model);
    if (patch.modelParameters !== undefined) {
      task.modelParameters = writeModelParameters(patch.modelParameters);
    } else if (repointed) {
      task.modelParameters = null;
    }
    if (patch.contextWindow !== undefined) {
      task.contextWindow = patch.contextWindow;
    } else if (repointed) {
      task.contextWindow = null;
    }
    if (patch.agentKind !== undefined) {
      task.agentKind = patch.agentKind;
    }
    if (patch.model !== undefined) {
      task.model = patch.model;
    }
    if (patch.effort !== undefined) {
      task.effort = patch.effort;
    }
    if (patch.approval !== undefined) {
      task.approval = patch.approval;
    }
    if (patch.configDir !== undefined) {
      task.configDir =
        patch.configDir === null ? null : resolveTaskConfigDir(patch.configDir);
    }
    if (patch.teamSlug !== undefined) {
      task.teamSlug = patch.teamSlug;
    }
    if (patch.agentId !== undefined) {
      task.agentId = patch.agentId;
    }
    const named = namedWorker(patch);
    if (named !== null) {
      settleWorker(task, named);
    }
    if (patch.createWorktree !== undefined) {
      task.createWorktree = patch.createWorktree;
    }
    if (patch.location !== undefined) {
      task.location = patch.location;
    }
    if (patch.branch !== undefined) {
      task.branch = patch.branch;
    }
    if (patch.worktreePath !== undefined) {
      // Canonicalized on the way in, like every other caller-supplied path the
      // daemon stores — this one becomes an agent's spawn cwd, and a check at
      // the consumer would sit at the seam furthest from the input.
      //
      // It therefore has to EXIST when it is recorded, which orders the
      // milestone-3 flow rather than constraining it: the worktree is created
      // and then written down. Recording a path before creating it is the one
      // thing this refuses.
      task.worktreePath =
        patch.worktreePath === null
          ? null
          : resolveValidDirectory(patch.worktreePath, {
              errorCode: 'INVALID_WORKTREE_PATH',
              noun: 'worktree path',
            });
    }
    if (patch.runId !== undefined) {
      task.runId = patch.runId;
      task.runAttachedAt = null;
      task.attachedRunEnding = null;
    }
    if (patch.report !== undefined) {
      task.report = patch.report;
      task.reportedAt = patch.report === null ? null : new Date();
    }

    if (
      patch.description !== undefined &&
      patch.expectedDescription !== undefined
    ) {
      // Held by the database, not by the read above: two writers can both pass
      // a comparison made before either of them wrote.
      const written = await this.taskDao.compareAndSetDescription(
        task.id,
        patch.expectedDescription,
        patch.description,
        new Date(),
        this.em.fork(),
      );
      if (!written) {
        throw new ConflictException(
          'TASK_DESCRIPTION_CHANGED',
          'the description changed since you started editing it',
        );
      }
      await em.flush();
      await em.refresh(task);
    } else {
      await em.flush();
    }
  }

  private announceUpdate(task: Task, epicBefore: string | null): void {
    if (epicBefore !== task.parentId) {
      this.touchEpics(epicBefore, task.parentId);
    }
    this.events.publishTaskChanged({
      taskId: task.id,
      projectId: task.projectId,
      status: task.status,
    });
  }

  /**
   * Move a task between columns, conditionally.
   *
   * `move.from` is the status the caller believed the task was in when it
   * decided to move it. If the row says otherwise, someone else moved it
   * first and this caller's move is computed against a card that no longer
   * exists as it was drawn — so it is refused rather than applied. That is the
   * whole mechanism keeping two open boards from double-starting one task:
   * both send `from: 'todo'`, and only the first one finds it there.
   *
   * The line is held by the database, in `TaskDao.compareAndSetStatus`, not by
   * the read below. The read exists to tell a caller that lost WHICH status it
   * lost to, and to answer a 404; it cannot be the guard, because computing the
   * destination position is an `await` and two callers can both pass a
   * JavaScript comparison made before it.
   *
   * A move to the status the task is already in is a no-op that succeeds:
   * re-sending it is not a conflict, and failing it would make a retried
   * request look like a lost race.
   */
  moveStatus(
    taskId: string,
    move: TaskStatusMove,
    /**
     * The earliest `lastDoneAt` a move into Done may stamp — the merge time a
     * card is being ended ON. Stamped with this clock alone, a Mac running
     * behind GitHub's put the boundary BEFORE the merge that set it, and the
     * re-opened card was ended again by that same merge.
     */
    doneNoEarlierThan?: Date,
    /** The note the task leaves, written by the move or not at all. */
    handoff?: TaskHandoff,
  ): Promise<TaskWire> {
    return this.applyMove(taskId, move, null, doneNoEarlierThan, handoff);
  }

  /** Conditional on `move.from`, as {@link moveStatus} is. */
  moveBack(
    taskId: string,
    move: TaskStatusMove,
    position: number,
  ): Promise<TaskWire> {
    return this.applyMove(taskId, move, position);
  }

  private async applyMove(
    taskId: string,
    move: TaskStatusMove,
    position: number | null,
    doneNoEarlierThan?: Date,
    handoff?: TaskHandoff,
  ): Promise<TaskWire> {
    const em = this.em.fork();
    const task = await this.require(taskId, em);

    if (task.status !== move.from) {
      throw new BadRequestException(
        'TASK_STATUS_CONFLICT',
        `task ${taskId} is in ${task.status}, not ${move.from} — it moved since you last read it`,
      );
    }
    if (move.from === move.to) {
      return this.wireOf(task, em);
    }

    const placed =
      position ??
      (await this.taskDao.nextPositionIn(task.projectId, move.to, em));
    const at = new Date();
    const doneAt =
      doneNoEarlierThan !== undefined && doneNoEarlierThan > at
        ? doneNoEarlierThan
        : at;
    const note = handoff === undefined ? undefined : JSON.stringify(handoff);
    const moved = await this.taskDao.compareAndSetStatus(
      taskId,
      move.from,
      move.to,
      placed,
      at,
      em,
      doneAt,
      note,
    );
    if (!moved) {
      throw new BadRequestException(
        'TASK_STATUS_CONFLICT',
        `task ${taskId} moved out of ${move.from} while this move was being applied`,
      );
    }

    // Carried onto the entity by hand: the conditional UPDATE went around the
    // UnitOfWork, so the row the caller is about to be handed back is only
    // correct if these follow it. Nothing flushes this fork afterwards.
    task.status = move.to;
    task.position = placed;
    task.updatedAt = at;
    if (move.to === 'done') {
      task.lastDoneAt = doneAt;
    }
    task.handoff = note ?? task.handoff;
    // A card called Done whose run has already stopped is FINISHED now, and
    // the board may collect its worktree. One called Done while its agent is
    // still working finishes when that run settles, and `TaskSettleService`
    // says so then — the column alone is written the moment a card is dragged.
    const finished =
      isClosedStatus(move.to) && (await this.judgeFinish(task, em));
    this.touchEpics(task.parentId);
    if (task.type === 'epic') {
      this.touchEpics(task.id);
    }
    this.events.publishTaskChanged({
      taskId: task.id,
      projectId: task.projectId,
      status: task.status,
      ...(finished ? { reason: 'work-finished' as const } : {}),
    });
    return this.wireOf(task, em);
  }

  /**
   * The status of the run working a card (null when it has none left), and
   * what live work still holds it outside a turn.
   */
  private async workOf(
    runId: string | null,
    em: EntityManager,
  ): Promise<{ status: RunStatus | null; heldBy: string | null }> {
    if (runId === null) {
      return { status: null, heldBy: null };
    }
    return {
      status: (await this.runDao.getById(runId, em))?.status ?? null,
      heldBy: this.liveWork.heldBy(runId),
    };
  }

  /** Asks nothing about an agent at work: `TaskRunsService.removeCard` does. */
  async remove(taskId: string): Promise<{ deleted: boolean }> {
    const em = this.em.fork();
    const task = await this.require(taskId, em);
    // The chats that worked this card are let go of in the same transaction as
    // the card, so no reader ever finds a chat naming a card that is gone —
    // see `releaseTaskRuns`.
    await em.transactional(async (tx) => {
      await this.taskDao.deleteById(taskId, tx);
      await this.taskDao.releaseFromEpic(taskId, tx);
      await releaseTaskRuns(this.runDao, [taskId], tx);
    });
    // The pasted images go with the card. Nothing else can reach them once the
    // row is gone — there is no surface in the app that lists a deleted card's
    // files — so a screenshot of a console or a private repository would sit on
    // disk for good. After the row, and not inside a transaction with it: the
    // delete is what the caller asked for, and a filesystem error must not
    // report a card that IS deleted as still standing, nor swallow the
    // broadcast the board redraws from.
    try {
      await this.attachments.removeTask(taskId);
    } catch (error) {
      this.logger.warn(
        `could not drop attachments for task ${taskId}: ${String(error)}`,
      );
    }
    this.touchEpics(task.parentId);
    // Captured off the row BEFORE the delete rather than re-read after: a
    // soft-deleted task is invisible to `getById` (the `softDelete` filter),
    // so there is nothing left here to read `status`/`projectId` off of.
    const card = {
      id: task.id,
      projectId: task.projectId,
      status: task.status,
    };
    // Withheld before the question, so work ending meanwhile is not missed.
    if (task.runId !== null) {
      this.finishWithheld.set(task.runId, card);
    }
    const free = !(await this.isWorktreeInUse(taskId, em));
    if (free && task.runId !== null) {
      this.finishWithheld.delete(task.runId);
    }
    this.announceDeleted(card, free);
    return { deleted: true };
  }

  private async require(taskId: string, em: EntityManager): Promise<Task> {
    const task = await this.taskDao.getById(taskId, em);
    if (!task) {
      throw new NotFoundException(
        'TASK_NOT_FOUND',
        `no task with id ${taskId}`,
      );
    }
    return task;
  }

  /**
   * A task must name a project that exists. Without this a create would
   * succeed into a board nobody can open — invisible to every per-project
   * read, and still matching the autopilot's cross-project intake query.
   */
  private async requireProject(
    projectId: string,
    em: EntityManager,
  ): Promise<Project> {
    const project = await this.projectDao.getById(projectId, em);
    if (!project) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `no project with id ${projectId}`,
      );
    }
    // Returned MANAGED, so a caller that bumps `taskCounter` has its change
    // written by the same `em.flush()` that inserts the card — one unit of
    // work, so a card can never exist holding a number the counter forgot.
    return project;
  }
}

function epicCannotWait(): BadRequestException {
  return new BadRequestException(
    'EPIC_CANNOT_WAIT',
    'an initiative waits for nothing and nothing waits for a whole initiative: name its tasks. Nothing was saved.',
  );
}

function letGoOfTracker(task: Task): void {
  task.trackerKind = null;
  task.trackerIssueId = null;
  task.trackerUrl = null;
  task.trackerState = null;
}

/** A linked card's text is changed in its tracker alone; the text it already has may be sent back. */
function refuseTrackerText(task: Task, patch: TaskUpdatePatch): void {
  const tracked = trackerOf(task);
  if (tracked === null) {
    return;
  }
  const title = patch.title ?? task.title;
  const description =
    patch.description === undefined ? task.description : patch.description;
  if (
    title !== task.title ||
    (description ?? '') !== (task.description ?? '')
  ) {
    const tracker = trackerTitle(tracked.kind);
    throw new ConflictException(
      'TASK_TEXT_FROM_TRACKER',
      `the title and description of this card come from ${tracked.key} in ${tracker} and are changed only there. Nothing was saved: send the other fields again without title and description`,
    );
  }
}

function toWire(
  task: Task,
  /**
   * What its run opened, which the task row does not hold and cannot answer
   * for itself — see {@link TaskWireSchema.shape.pullRequests}. Passed in
   * rather than read here so the board's listing can answer for every card in
   * one query.
   */
  pullRequests: readonly RunPullRequest[],
  stage: TaskStageLine | null,
  proof: GoalProofCount | null,
  /** The live cards this card's blockers name; an id missing here is a deleted card. */
  blockers: ReadonlyMap<string, Task>,
  runArchived: boolean,
  /** What its run records of where it works (`workplaceOf`). */
  runPlace: TaskRunPlace | null,
  epics: EpicWireFacts,
): TaskWire {
  return {
    id: task.id,
    projectId: task.projectId,
    type: task.type,
    parent:
      task.parentId === null
        ? null
        : (epics.parents.get(task.parentId) ?? null),
    step: epics.steps.get(task.id) ?? null,
    handoff: readHandoff(task.handoff),
    epic: epics.summaries.get(task.id) ?? null,
    title: task.title,
    number: task.number,
    description: task.description,
    attachments: parseTaskFiles(task.attachments),
    status: task.status,
    labels: parseLabels(task.labels),
    blockedBy: parseBlockedBy(task.blockedBy).flatMap((id) => {
      const card = blockers.get(id);
      return card === undefined
        ? []
        : [
            {
              id: card.id,
              number: card.number,
              title: card.title,
              status: card.status,
            },
          ];
    }),
    source: task.source,
    sourceRef: task.sourceRef,
    tracker: trackerWireOf(task),
    folder: task.folder,
    agentKind: task.agentKind,
    model: task.model,
    effort: task.effort,
    contextWindow: task.contextWindow,
    modelParameters: readModelParameters(task.modelParameters),
    approval: task.approval,
    configDir: task.configDir,
    teamSlug: task.teamSlug,
    agentId: task.agentId,
    createWorktree: task.createWorktree,
    location: task.location,
    branch: task.branch,
    worktreePath: task.worktreePath,
    workplace: cardPlaceOf(task, runPlace),
    runId: task.runId,
    runAttached: isRunAttached(task, runArchived),
    attachedRunEnding: task.attachedRunEnding,
    startRequest:
      task.startRequestedAt === null
        ? null
        : {
            requestedAt: task.startRequestedAt.toISOString(),
            approvedAt: task.startApprovedAt?.toISOString() ?? null,
          },
    report: task.report,
    reportedAt: task.reportedAt?.toISOString() ?? null,
    pullRequests: [...pullRequests],
    stage,
    proof,
    position: task.position,
    priority: task.priority,
    dueDate: task.dueDate,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

/** Where the card's run works: its run's own record, else the folder the card kept. */
function cardPlaceOf(
  task: Task,
  runPlace: TaskRunPlace | null,
): TaskRunPlace | null {
  if (runPlace === 'machine') {
    return runPlace;
  }
  if (task.worktreePath === null || task.runAttachedAt !== null) {
    return null;
  }
  if (runPlace !== null) {
    return runPlace;
  }
  return taskIdOfWorktree(task.worktreePath) === task.id
    ? 'worktree'
    : 'checkout';
}

/** A card as a refusal names it: its key, else its title. */
function cardName(
  task: Pick<Task, 'number' | 'title'>,
  project: Project | null,
): string {
  return (
    taskIdentifier(project?.taskKey ?? null, task.number) ?? `"${task.title}"`
  );
}

/**
 * A card's own agent config directory, canonicalized and checked to exist.
 *
 * Its own helper because both writes need it — and
 * checked at all for `Project.configDir`'s: the CLI CREATES whatever directory
 * it is handed and then ends the turn "Not logged in", so a typo here starts a
 * brand-new signed-out profile instead of failing.
 */
function resolveTaskConfigDir(configDir: string): string {
  return resolveValidDirectory(configDir, {
    errorCode: 'INVALID_CONFIG_DIR',
    noun: 'config directory',
  });
}

/** Who a new card names, with the settings only a bare CLI takes. */
function workerFieldsOf(input: {
  teamSlug?: string;
  agentId?: string;
  agentKind?: AgentKind;
  model?: string;
  effort?: string;
  contextWindow?: string;
  modelParameters?: Record<string, string>;
  approval?: ChatApprovalMode;
  configDir?: string;
}): WorkerFields {
  const fields: WorkerFields = {
    teamSlug: input.teamSlug ?? null,
    agentId: input.agentId ?? null,
    agentKind: input.agentKind ?? null,
    model: input.model ?? null,
    effort: input.effort ?? null,
    contextWindow: input.contextWindow ?? null,
    modelParameters: writeModelParameters(input.modelParameters),
    approval: input.approval ?? null,
    configDir:
      input.configDir === undefined
        ? null
        : resolveTaskConfigDir(input.configDir),
  };
  const named = namedWorker(input);
  if (named !== null) {
    settleWorker(fields, named);
  }
  return fields;
}
