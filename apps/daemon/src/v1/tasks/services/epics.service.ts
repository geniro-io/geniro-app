import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import type { Subscription } from 'rxjs';

import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatService } from '../../agents/services/chat.service';
import { EpicToolsBroker } from '../../agents/services/epic-tools.broker';
import { NotifyBroker } from '../../agents/services/notify.broker';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { readUserFlag } from '../../agents/utils/user-flag';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { limitHoldUntil } from '../../projects/utils/breaker';
import { taskIdentifier } from '../../projects/utils/project-key';
import { AgentKindSchema, isTerminalRunStatus } from '../../runs/runs.types';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { EpicCheckDao } from '../dao/epic-check.dao';
import { EpicPlanDao } from '../dao/epic-plan.dao';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { TaskDao } from '../dao/task.dao';
import type { EpicCheck } from '../entity/epic-check.entity';
import type { EpicPlan } from '../entity/epic-plan.entity';
import type { Task } from '../entity/task.entity';
import type {
  EpicOfThread,
  EpicPlanWire,
  EpicToolAnswer,
  EpicWire,
  PlanEpicArgs,
  ReportEpicCheckArgs,
} from '../epics.types';
import {
  isClosedStatus,
  type StartEpicRun,
  type TaskStatus,
  type TaskWire,
} from '../tasks.types';
import { quietColumn, WAITING_COLUMNS } from '../utils/armed-intake';
import {
  type BriefedEpic,
  type BriefedTask,
  epicCheckBrief,
  epicPlanBrief,
  epicTaskBrief,
} from '../utils/epic-brief';
import { openConditions } from '../utils/epic-phase';
import {
  type EpicTaskFacts,
  NO_WORKER,
  type PlanWorker,
  readEpicPlan,
} from '../utils/epic-plan';
import { composeInstructionRows } from '../utils/label-instructions-prompt';
import { parseBlockedBy } from '../utils/task-blockers';
import { parseTaskFiles } from '../utils/task-files';
import { readHandoff } from '../utils/task-handoff';
import { parseLabels } from '../utils/task-labels';
import { findTaskByRef } from '../utils/task-refs';
import { instructedLabelsOf } from '../utils/task-types';
import {
  checkResults,
  EpicReaderService,
  type EpicWireFacts,
  planItems,
  plansOf,
} from './epic-reader.service';
import { LabelInstructionsService } from './label-instructions.service';
import { TaskQueueService } from './task-queue.service';
import { TaskRunsService } from './task-runs.service';
import { TasksService } from './tasks.service';

/** A refusal an epic tool answers its agent with. */
class EpicRefusal extends Error {
  constructor(
    readonly code: string,
    reason: string,
  ) {
    super(reason);
  }
}

/**
 * An epic's life past its card: the plan an agent proposes and the user
 * approves, the notes between its tasks, and the check of the whole.
 */
@Injectable()
export class EpicsService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EpicsService.name);
  /** One change of an epic's plan or check at a time. */
  private readonly turns = new KeyedChain();
  private uninstall: (() => void) | null = null;
  private statuses: Subscription | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly planDao: EpicPlanDao,
    private readonly checkDao: EpicCheckDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly reader: EpicReaderService,
    private readonly tasks: TasksService,
    private readonly taskRuns: TaskRunsService,
    private readonly queue: TaskQueueService,
    private readonly labelInstructions: LabelInstructionsService,
    private readonly labelDao: LabelInstructionDao,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly teams: TeamStoreService,
    private readonly savedAgents: AgentLibraryStore,
    private readonly notify: NotifyBroker,
    private readonly bus: AgentEventBus,
    private readonly broker: EpicToolsBroker,
    private readonly acts: MachineActs,
  ) {}

  onModuleInit(): void {
    this.uninstall = this.broker.install({
      propose: (runId, args) => refusable(() => this.propose(runId, args)),
      reportCheck: (runId, args) =>
        refusable(() => this.reportCheck(runId, args)),
    });
    this.tasks.useEpicTouched((epicId) => {
      this.quietly(`epic ${epicId} not followed`, () =>
        this.followTasks(epicId),
      );
    });
    this.labelInstructions.useEpicBrief((task) => this.briefFor(task));
    this.statuses = this.bus
      .allStatuses({ copies: true })
      .subscribe(({ runId, status }) => {
        if (status === null || status === undefined) {
          return;
        }
        this.quietly(`run ${runId} not followed for its epic`, () =>
          this.followRun(runId, isTerminalRunStatus(status)),
        );
      });
  }

  onApplicationBootstrap(): void {
    this.quietly('epics not read again after the start', () => this.catchUp());
  }

  onModuleDestroy(): void {
    this.uninstall?.();
    this.uninstall = null;
    this.statuses?.unsubscribe();
  }

  async read(epicId: string): Promise<EpicWire> {
    const em = this.em.fork();
    return this.wireOf(await this.requireEpic(epicId, em), em);
  }

  factsFor(tasks: readonly Task[]): Promise<EpicWireFacts> {
    return this.reader.factsFor(tasks, this.em.fork());
  }

  /** The open epic the flag at `flagSeq` of a thread asks about: an unanswered plan, or a finished check. */
  async ofThread(runId: string, flagSeq: number): Promise<EpicOfThread | null> {
    const em = this.em.fork();
    await this.flagsWritten(runId, em);
    const asked =
      (await this.planDao.getOne(
        { runId, state: 'proposed', flagSeq },
        {},
        em,
      )) ??
      (await this.checkDao.getOne(
        { runId, state: 'finished', flagSeq },
        {},
        em,
      ));
    const epic =
      asked === null ? null : await this.taskDao.getById(asked.epicId, em);
    if (epic === null || isClosedStatus(epic.status)) {
      return null;
    }
    const { epic: summary } = await this.tasks.get(epic.id);
    return {
      id: epic.id,
      projectId: epic.projectId,
      title: epic.title,
      phase: summary?.phase ?? 'draft',
    };
  }

  /** A flag is announced before its seq is kept on the plan or check, in the same turn of its epic. */
  private async flagsWritten(runId: string, em: EntityManager): Promise<void> {
    const asking = [
      ...(await this.planDao.getAll({ runId, state: 'proposed' }, {}, em)),
      ...(await this.checkDao.getAll({ runId, state: 'finished' }, {}, em)),
    ];
    await Promise.all(
      [...new Set(asking.map(({ epicId }) => epicId))].map((epicId) =>
        this.turns.run(epicId, () => Promise.resolve()),
      ),
    );
    em.clear();
  }

  /** The runs an epic has: one that plans it and one that checks the whole. */
  async startRun(epicId: string, input: StartEpicRun): Promise<TaskWire> {
    return this.turns.run(epicId, () =>
      input.kind === 'plan'
        ? this.startPlanning(epicId, input)
        : this.startCheck(epicId, input),
    );
  }

  /** The checks the armed autopilot may start now; those already running take a slot each. */
  async dueChecks(projectId: string): Promise<string[]> {
    const em = this.em.fork();
    const open = new Set(
      (await this.taskDao.listOpenEpics(em))
        .filter((epic) => epic.projectId === projectId)
        .map((epic) => epic.id),
    );
    const due = (await this.checkDao.listQueued(em)).filter((check) =>
      open.has(check.epicId),
    );
    if (due.length === 0) {
      return [];
    }
    const queue = await this.queue.read(projectId);
    if (
      !queue.enabled ||
      queue.breakerOpen ||
      limitHoldUntil(await this.requireProject(projectId, em)) !== null
    ) {
      return [];
    }
    const checking = (await this.checkDao.listRunning(em)).filter((check) =>
      open.has(check.epicId),
    ).length;
    return [...new Set(due.map((check) => check.epicId))].slice(
      0,
      Math.max(0, queue.cap - queue.running - checking),
    );
  }

  /**
   * Approve a proposal: its cards, their order and the epic's conditions land
   * together, once. They wait where nothing starts them unless `start` queues
   * them for the autopilot.
   */
  async approve(
    epicId: string,
    revision: number,
    start = false,
  ): Promise<EpicWire> {
    const { projectId } = await this.requireEpic(epicId, this.em.fork());
    return this.turns.run(epicId, () =>
      this.tasks.serialized(projectId, () =>
        this.approveNow(epicId, revision, start),
      ),
    );
  }

  /** Send a proposal back; the words go to the thread that made it. */
  async decline(
    epicId: string,
    revision: number,
    answer: string | null,
  ): Promise<EpicWire> {
    return this.turns.run(epicId, async () => {
      const em = this.em.fork();
      const epic = await this.requireEpic(epicId, em);
      const plan = await this.requirePlan(epicId, revision, em);
      if (plan.state !== 'proposed') {
        if (plan.state === 'declined') {
          return this.wireOf(epic, em);
        }
        throw planChanged();
      }
      if (answer !== null && plan.runId !== null) {
        await this.tell(plan.runId, answer, em);
      }
      await this.planDao.decide(plan.id, 'declined', answer, new Date(), em);
      await this.answered(plan);
      this.tasks.announceInPlace(epic);
      return this.wireOf(epic, this.em.fork());
    });
  }

  private async approveNow(
    epicId: string,
    revision: number,
    start: boolean,
  ): Promise<EpicWire> {
    const read = this.em.fork();
    const plan = await this.requirePlan(epicId, revision, read);
    if (plan.state === 'approved') {
      return this.wireOf(await this.requireEpic(epicId, read), read);
    }
    if (plan.state !== 'proposed') {
      throw planChanged();
    }
    const moved = await this.em.fork().transactional(async (tx) => {
      const epic = await this.requireEpic(epicId, tx);
      if (isClosedStatus(epic.status)) {
        throw new ConflictException(
          'EPIC_CLOSED',
          'the initiative is closed: reopen it before approving a plan',
        );
      }
      const project = await this.requireProject(epic.projectId, tx);
      const at = new Date();
      if (!(await this.planDao.decide(plan.id, 'approved', null, at, tx))) {
        throw planChanged();
      }
      const canceled = await this.cancelLeftOut(plan, at, tx);
      const items = planItems(plan);
      const quiet = quietColumn(project);
      const column = !start
        ? quiet
        : WAITING_COLUMNS.includes(project.autopilotIntakeStatus)
          ? project.autopilotIntakeStatus
          : 'todo';
      const cards = new Map<string, Task>();
      for (const item of items) {
        const card =
          item.taskId === null
            ? await this.tasks.insertCard(
                {
                  id: randomUUID(),
                  projectId: epic.projectId,
                  parentId: epic.id,
                  type: item.type,
                  title: item.title,
                  ...(item.description === null
                    ? {}
                    : { description: item.description }),
                  labels: item.labels,
                  status: column,
                  teamSlug: item.teamSlug ?? undefined,
                  agentId: item.agentId ?? undefined,
                  agentKind: item.agentKind ?? undefined,
                },
                tx,
              )
            : await this.taskDao.getById(item.taskId, tx);
        if (card === null) {
          continue;
        }
        if (item.taskId !== null && isParked(card, epicId, quiet)) {
          await this.moveParked(card, column, at, tx);
        }
        cards.set(item.key, card);
      }
      for (const item of items) {
        const card = cards.get(item.key);
        if (card === undefined || (item.taskId !== null && !item.changed)) {
          continue;
        }
        refuseTakenOut([card], epicId);
        const outside = parseBlockedBy(card.blockedBy).filter(
          (id) => !items.some((other) => other.taskId === id),
        );
        const waits = item.waitsFor.flatMap((key) => cards.get(key)?.id ?? []);
        await this.tasks.writeBlockers(card, [...outside, ...waits], tx);
      }
      if (epic.status !== 'in_progress') {
        epic.status = 'in_progress';
        epic.position = await this.taskDao.nextPositionIn(
          epic.projectId,
          'in_progress',
          tx,
        );
      }
      await tx.flush();
      return [epic, ...canceled, ...cards.values()];
    });
    for (const card of moved) {
      this.tasks.announceInPlace(card);
    }
    await this.answered(plan);
    await this.followTasksNow(epicId);
    return this.read(epicId);
  }

  /** Put a task the plan keeps where the new ones go, after those before it in the plan. */
  private async moveParked(
    card: Task,
    column: TaskStatus,
    at: Date,
    tx: EntityManager,
  ): Promise<void> {
    if (card.status === column) {
      return;
    }
    const position = await this.taskDao.nextPositionIn(
      card.projectId,
      column,
      tx,
    );
    const moved = await this.taskDao.compareAndSetStatus(
      card.id,
      card.status,
      column,
      position,
      at,
      tx,
    );
    if (moved) {
      card.status = column;
      card.position = position;
    }
  }

  private async cancelLeftOut(
    plan: EpicPlan,
    at: Date,
    tx: EntityManager,
  ): Promise<Task[]> {
    const ids = parseLabels(plan.cancels);
    if (ids.length === 0) {
      return [];
    }
    const doomed = (await this.taskDao.listByIds(ids, tx)).filter(
      (task) => !isClosedStatus(task.status),
    );
    refuseTakenOut(doomed, plan.epicId);
    const started = doomed.filter(isStarted);
    if (started.length > 0) {
      throw new ConflictException(
        'PLAN_CHANGED',
        `${started.map((task) => `"${task.title}"`).join(', ')} started since this plan was proposed, and the plan would cancel it. Ask for changes.`,
      );
    }
    for (const task of doomed) {
      await this.taskDao.compareAndSetStatus(
        task.id,
        task.status,
        'canceled',
        await this.taskDao.nextPositionIn(task.projectId, 'canceled', tx),
        at,
        tx,
      );
      task.status = 'canceled';
    }
    return doomed;
  }

  private async propose(
    runId: string,
    args: PlanEpicArgs,
  ): Promise<EpicToolAnswer> {
    const epic = await this.epicNamed(args.epic, runId);
    return this.turns.run(epic.id, () => this.proposeNow(epic.id, runId, args));
  }

  private async proposeNow(
    epicId: string,
    runId: string,
    args: PlanEpicArgs,
  ): Promise<EpicToolAnswer> {
    const em = this.em.fork();
    const epic = await this.requireEpic(epicId, em);
    if (isClosedStatus(epic.status)) {
      throw new EpicRefusal('EPIC_CLOSED', 'the initiative is closed');
    }
    const project = await this.requireProject(epic.projectId, em);
    const rows = await this.planDao.listOf([epicId], em);
    const { approved, latest } = plansOf(rows);
    const base = approved?.revision ?? 0;
    if (args.base_revision !== base) {
      throw new EpicRefusal(
        'PLAN_CHANGED',
        `the approved plan is revision ${base} now, not ${args.base_revision}. Read the initiative with get_task and propose again; nothing was saved`,
      );
    }
    const doneWhen =
      args.done_when ??
      (approved === null ? [] : parseLabels(approved.doneWhen));
    if (doneWhen.length === 0) {
      throw invalidPlan(
        'done_when names no condition, so nobody could tell when the initiative is done',
      );
    }
    const held = await this.taskDao.listOfEpics([epicId], em);
    const instructed = instructedLabelsOf(
      await this.labelDao.listForScope(epic.projectId, em),
    );
    const reading = readEpicPlan({
      asked: args.tasks,
      held: held.map((task) => factsOf(task, project)),
      instructedLabels: instructed,
      workerNamed: await this.workersOf(epic.projectId),
    });
    if (!reading.ok) {
      throw invalidPlan(reading.reason);
    }
    const revision = (latest?.revision ?? 0) + 1;
    const at = new Date();
    const plan = await this.em.fork().transactional(async (tx) => {
      for (const row of rows) {
        if (row.state === 'proposed') {
          await this.planDao.decide(row.id, 'replaced', null, at, tx);
        }
      }
      return this.planDao.create(
        {
          epicId,
          revision,
          doneWhen: JSON.stringify(doneWhen),
          items: JSON.stringify(reading.items),
          cancels: JSON.stringify(reading.cancels),
          note: args.note === undefined || args.note === '' ? null : args.note,
          runId,
        },
        tx,
      );
    });
    for (const row of rows) {
      if (row.state === 'proposed' && row.runId !== runId) {
        await this.lower(row);
      }
    }
    await this.askAbout(plan, epic, { replaces: true });
    this.tasks.announceInPlace(epic);
    return {
      status: 'proposed',
      revision,
      adds: reading.adds,
      cancels: reading.cancels.length,
      changes: reading.items.filter((item) => item.changed).length,
    };
  }

  /** Who a plan of this project may name, a team first, as a card's own fields read. */
  private async workersOf(
    projectId: string,
  ): Promise<(name: string) => PlanWorker | null> {
    const here = ({ projectId: of }: { projectId: string | null }) =>
      of === null || of === projectId;
    const teams = new Set(
      (await this.teams.list()).filter(here).map(({ slug }) => slug),
    );
    const agents = new Set(
      (await this.savedAgents.list()).agents.filter(here).map(({ id }) => id),
    );
    return (name) => {
      if (teams.has(name)) {
        return { ...NO_WORKER, teamSlug: name };
      }
      if (agents.has(name)) {
        return { ...NO_WORKER, agentId: name };
      }
      const cli = AgentKindSchema.safeParse(name);
      return cli.success ? { ...NO_WORKER, agentKind: cli.data } : null;
    };
  }

  private async reportCheck(
    runId: string,
    args: ReportEpicCheckArgs,
  ): Promise<EpicToolAnswer> {
    const epic = await this.epicNamed(args.epic, runId);
    return this.turns.run(epic.id, async () => {
      const em = this.em.fork();
      const check = await this.checkDao.runningOn(runId, em);
      if (check === null || check.epicId !== epic.id) {
        throw new EpicRefusal(
          'CHECK_ONLY',
          'only the thread Geniro started to check this initiative answers for its conditions',
        );
      }
      const criteria = parseLabels(check.criteria);
      const byCriterion = new Map(
        args.results.map((result) => [result.criterion, result]),
      );
      const missing = criteria.flatMap((_, index) =>
        byCriterion.has(index + 1) ? [] : [index + 1],
      );
      const unknown = [...byCriterion.keys()].filter(
        (criterion) => criterion > criteria.length,
      );
      if (missing.length > 0 || unknown.length > 0) {
        throw new EpicRefusal(
          'CHECK_INCOMPLETE',
          `the initiative has ${criteria.length} conditions; ${missing.length > 0 ? `unanswered: ${missing.join(', ')}` : `no condition ${unknown.join(', ')}`}`,
        );
      }
      const results = criteria.map((_, index) => byCriterion.get(index + 1)!);
      check.results = JSON.stringify(results);
      check.state = 'finished';
      check.finishedAt = new Date();
      await em.flush();
      const { unmet, unchecked } = openConditions(results);
      const open = [
        unmet === 0 ? null : `${unmet} not met`,
        unchecked === 0 ? null : `${unchecked} not checked`,
      ].filter((part) => part !== null);
      const answer: EpicToolAnswer = { status: 'reported', unmet, unchecked };
      if (
        isClosedStatus((await this.requireEpic(epic.id, this.em.fork())).status)
      ) {
        return answer;
      }
      const project = await this.requireProject(epic.projectId, em);
      await this.setStatus(epic.id, 'in_review');
      await this.raise(
        runId,
        `${nameOf(epic, project)} “${epic.title}” was checked as a whole: ${open.length === 0 ? 'every condition is met' : open.join(', ')}.`,
        'check',
        (flagSeq) =>
          this.checkDao.updateById(check.id, { flagSeq }, this.em.fork()),
      );
      this.tasks.announceInPlace(epic);
      return answer;
    });
  }

  private async startPlanning(
    epicId: string,
    input: StartEpicRun,
  ): Promise<TaskWire> {
    const em = this.em.fork();
    const epic = await this.requireEpic(epicId, em);
    if (isClosedStatus(epic.status)) {
      throw new ConflictException('EPIC_CLOSED', 'the initiative is closed');
    }
    if (epic.runId !== null) {
      const [run] = await this.runDao.queueFactsOf([epic.runId], em);
      if (run !== undefined && !isTerminalRunStatus(run.status)) {
        throw new ConflictException(
          'EPIC_PLANNING',
          'an agent is planning this initiative already',
        );
      }
    }
    const project = await this.requireProject(epic.projectId, em);
    const { approved, latest } = plansOf(
      await this.planDao.listOf([epicId], em),
    );
    const { runId } = await this.taskRuns.startProjectRun({
      ...input,
      projectId: project.id,
      title: `Plan: ${epic.title}`,
      prompt: epicPlanBrief({
        epic: briefedEpic(epic, project, approved),
        revision: approved?.revision ?? 0,
        held: await this.briefedTasks(epicId, project, em),
        files: parseTaskFiles(epic.attachments).map((file) => file.path),
        instructions: composeInstructionRows(
          await this.labelInstructions.rowsFor(epic),
        ),
        asked: latest?.state === 'declined' ? latest.answer : null,
      }),
      target: epic,
      location: epic.location,
      startedBy: 'user',
    });
    return this.tasks.update(epicId, { runId });
  }

  private async startCheck(
    epicId: string,
    input: StartEpicRun,
  ): Promise<TaskWire> {
    const em = this.em.fork();
    const epic = await this.requireEpic(epicId, em);
    const held = await this.taskDao.listOfEpics([epicId], em);
    const { approved } = plansOf(await this.planDao.listOf([epicId], em));
    if (
      isClosedStatus(epic.status) ||
      approved === null ||
      held.length === 0 ||
      held.some((task) => !isClosedStatus(task.status))
    ) {
      throw new ConflictException(
        'EPIC_NOT_CLOSED',
        'the whole is checked once every task of the initiative is closed',
      );
    }
    let check: EpicCheck | undefined = (
      await this.checkDao.latestOf([epicId], em)
    ).get(epicId);
    if (check?.state === 'running') {
      throw new ConflictException(
        'EPIC_CHECKING',
        'an agent is checking this initiative already',
      );
    }
    if (check === undefined || check.state !== 'queued') {
      check = await this.checkDao.create(
        {
          epicId,
          planRevision: approved.revision,
          criteria: approved.doneWhen,
        },
        em,
      );
    }
    const project = await this.requireProject(epic.projectId, em);
    const { runId } = await this.taskRuns.startProjectRun({
      ...input,
      projectId: project.id,
      ownFolder: epic.folder,
      title: `Check: ${epic.title}`,
      prompt: epicCheckBrief({
        epic: briefedEpic(epic, project, approved),
        tasks: await this.briefedTasks(epicId, project, em),
        instructions: composeInstructionRows(
          await this.labelInstructions.rowsFor(epic),
        ),
        ownWorktree: input.worktree !== undefined,
      }),
      target: epic,
      location: epic.location,
      startedBy: input.startedBy ?? 'user',
    });
    check.runId = runId;
    check.state = 'running';
    check.commit = input.startSha ?? null;
    await em.flush();
    this.logger.log(`epic ${epicId} is checked as a whole by run ${runId}`);
    this.tasks.announceInPlace(epic);
    return this.tasks.get(epicId);
  }

  private followTasks(epicId: string): Promise<void> {
    return this.turns.run(epicId, () => this.followTasksNow(epicId));
  }

  /** Ask for the check of the whole once its last task closed, and drop an answer that a reopened task made old. */
  private async followTasksNow(epicId: string): Promise<void> {
    const em = this.em.fork();
    const epic = await this.taskDao.getById(epicId, em);
    if (epic === null || epic.type !== 'epic') {
      return;
    }
    const check = (await this.checkDao.latestOf([epicId], em)).get(epicId);
    if (isClosedStatus(epic.status)) {
      const { proposed } = plansOf(await this.planDao.listOf([epicId], em));
      for (const asked of [check, proposed]) {
        if (asked !== undefined && asked !== null) {
          await this.lower(asked);
        }
      }
      return;
    }
    const held = await this.taskDao.listOfEpics([epicId], em);
    if (held.length === 0) {
      return;
    }
    if (held.some((task) => !isClosedStatus(task.status))) {
      if (
        check !== undefined &&
        ['queued', 'finished', 'failed'].includes(check.state)
      ) {
        check.state = 'superseded';
        await em.flush();
        await this.lower(check);
      }
      if (epic.status === 'in_review') {
        await this.setStatus(epicId, 'in_progress');
      }
      return;
    }
    const { approved } = plansOf(await this.planDao.listOf([epicId], em));
    if (approved === null || parseLabels(approved.doneWhen).length === 0) {
      return;
    }
    if (check !== undefined && check.state !== 'superseded') {
      return;
    }
    await this.checkDao.create(
      {
        epicId,
        planRevision: approved.revision,
        criteria: approved.doneWhen,
      },
      em,
    );
    this.tasks.announceInPlace(epic);
  }

  private async followRun(runId: string, ended: boolean): Promise<void> {
    const em = this.em.fork();
    const planned = await this.taskDao.findByRunId(runId, em);
    if (planned?.type === 'epic') {
      this.tasks.announceInPlace(planned);
    }
    if (!ended) {
      return;
    }
    const check = await this.checkDao.runningOn(runId, em);
    if (check === null) {
      return;
    }
    await this.turns.run(check.epicId, () => this.failCheck(check.id));
  }

  private async failCheck(checkId: string): Promise<void> {
    const em = this.em.fork();
    const check = await this.checkDao.getById(checkId, em);
    if (check?.state !== 'running') {
      return;
    }
    check.state = 'failed';
    check.finishedAt = new Date();
    await em.flush();
    const epic = await this.taskDao.getById(check.epicId, em);
    if (epic !== null) {
      this.tasks.announceInPlace(epic);
    }
  }

  /** What events missed while the daemon was down. */
  private async catchUp(): Promise<void> {
    const em = this.em.fork();
    for (const check of await this.checkDao.listRunning(em)) {
      const [run] = await this.runDao.queueFactsOf([check.runId ?? ''], em);
      if (run === undefined || isTerminalRunStatus(run.status)) {
        await this.failCheck(check.id);
      }
    }
    for (const epic of await this.taskDao.listOpenEpics(em)) {
      await this.followTasks(epic.id);
    }
  }

  private async briefFor(task: Task): Promise<string | null> {
    if (task.parentId === null) {
      return null;
    }
    const em = this.em.fork();
    const epic = await this.taskDao.getById(task.parentId, em);
    if (epic === null) {
      return null;
    }
    const project = await this.requireProject(epic.projectId, em);
    const { approved } = plansOf(await this.planDao.listOf([epic.id], em));
    return epicTaskBrief({
      epic: briefedEpic(epic, project, approved),
      tasks: await this.briefedTasks(epic.id, project, em),
      ownId: task.id,
      waitedFor: parseBlockedBy(task.blockedBy),
    });
  }

  private async briefedTasks(
    epicId: string,
    project: Project,
    em: EntityManager,
  ): Promise<BriefedTask[]> {
    const held = await this.taskDao.listOfEpics([epicId], em);
    return held.map((task) => ({
      id: task.id,
      name: nameOf(task, project),
      title: task.title,
      status: task.status,
      handoff: readHandoff(task.handoff),
      reportedAt: task.reportedAt,
    }));
  }

  private async setStatus(epicId: string, to: TaskStatus): Promise<void> {
    const { status } = await this.requireEpic(epicId, this.em.fork());
    if (status !== to && !isClosedStatus(status)) {
      await this.tasks.moveStatus(epicId, { from: status, to });
    }
  }

  /** Flag the thread of a proposal for the user's answer. */
  private async askAbout(
    plan: EpicPlan,
    epic: Task,
    { replaces }: { replaces: boolean },
  ): Promise<void> {
    if (plan.runId === null) {
      return;
    }
    const em = this.em.fork();
    const name = nameOf(epic, await this.requireProject(epic.projectId, em));
    const { approved } = plansOf(await this.planDao.listOf([epic.id], em));
    await this.raise(
      plan.runId,
      approved === null
        ? `The plan of ${name} “${epic.title}” is ready: ${taskCount(planItems(plan).length)}. Approve it or ask for changes.`
        : `A change to the plan of ${name} “${epic.title}”: ${plan.note ?? changeWords(plan)}`,
      'approve',
      (flagSeq) =>
        this.planDao.updateById(plan.id, { flagSeq }, this.em.fork()),
      replaces,
    );
  }

  /**
   * A thread has one flag, and a later plan takes it: once that one is
   * answered, the thread asks about the plan that has waited longest.
   */
  private async askNext(runId: string, answered: number | null): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.archivedAt !== null) {
      return;
    }
    const waiting = await this.planDao.getAll(
      { runId, state: 'proposed' },
      { orderBy: { createdAt: 'asc' } },
      em,
    );
    if (waiting.length > 0 && answered !== null) {
      // Where the chat runs the answered flag may still stand, and would refuse the next.
      await this.acts.ask(runId, { kind: 'lowerFlag', seq: answered });
    }
    for (const { id, epicId } of waiting) {
      if (await this.turns.run(epicId, () => this.askAgain(id))) {
        return;
      }
    }
  }

  private async askAgain(planId: string): Promise<boolean> {
    const em = this.em.fork();
    const plan = await this.planDao.getById(planId, em);
    const epic =
      plan?.state === 'proposed'
        ? await this.taskDao.getById(plan.epicId, em)
        : null;
    if (plan === null || epic === null || isClosedStatus(epic.status)) {
      return false;
    }
    await this.askAbout(plan, epic, { replaces: false });
    return true;
  }

  private async raise(
    runId: string,
    message: string,
    action: 'approve' | 'check',
    keep: (flagSeq: number) => Promise<unknown>,
    replaces = true,
  ): Promise<void> {
    const { seq } = await this.acts.ask(runId, {
      kind: 'raiseFlag',
      message,
      action,
      replaces,
    });
    if (seq !== null) {
      await keep(seq);
    }
  }

  private async isAsking(
    held: Pick<EpicPlan | EpicCheck, 'runId' | 'flagSeq'>,
  ): Promise<boolean> {
    return (
      held.runId !== null &&
      held.flagSeq !== null &&
      readUserFlag(await this.runDao.userFlagOf(held.runId, this.em.fork()))
        ?.seq === held.flagSeq
    );
  }

  /** The user answered a plan: its thread asks about the next one, also when a message or a dismissal took the flag down before. */
  private async answered(
    plan: Pick<EpicPlan, 'runId' | 'flagSeq'>,
  ): Promise<void> {
    const { runId, flagSeq } = plan;
    if (runId === null) {
      return;
    }
    if (flagSeq !== null) {
      await this.notify.clear(runId, flagSeq, 'resolved');
    }
    this.askNextSoon(runId, flagSeq);
  }

  /** Something other than an answer ended what is held: only a flag it takes down leaves room for the next plan. */
  private async lower(
    held: Pick<EpicPlan | EpicCheck, 'runId' | 'flagSeq'>,
  ): Promise<void> {
    const { runId, flagSeq } = held;
    if (runId === null || flagSeq === null) {
      return;
    }
    const wasAsking = await this.isAsking(held);
    await this.notify.clear(runId, flagSeq, 'resolved');
    if (wasAsking) {
      this.askNextSoon(runId, flagSeq);
    }
  }

  private askNextSoon(runId: string, answered: number | null): void {
    this.quietly(`run ${runId} not asked about its next plan`, () =>
      this.askNext(runId, answered),
    );
  }

  /** The user's words into a thread; an archived or deleted one takes none, and the next plan is briefed with them. */
  private async tell(
    runId: string,
    text: string,
    em: EntityManager,
  ): Promise<void> {
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.archivedAt !== null) {
      return;
    }
    if (this.acts.isElsewhere(run.id)) {
      await this.acts.ask(run.id, {
        kind: 'message',
        text,
        messageId: randomUUID(),
        byPerson: true,
      });
      return;
    }
    await (run.teamId === null
      ? this.chats.sendMessage(run.id, text, [], { byPerson: true })
      : this.executor.sendMessage(run.id, text));
  }

  private async epicNamed(ref: string, runId: string): Promise<Task> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    const found = await findTaskByRef(
      ref,
      { projectDao: this.projectDao, taskDao: this.taskDao },
      em,
      run?.projectId ?? undefined,
    );
    if (found === null || Array.isArray(found)) {
      throw new EpicRefusal(
        'EPIC_NOT_FOUND',
        found === null
          ? `there is no card "${ref}"`
          : `"${ref}" names cards in ${found.length} projects; pass the id`,
      );
    }
    if (found.type !== 'epic') {
      throw new EpicRefusal(
        'NOT_AN_EPIC',
        `"${ref}" is a task, not an initiative`,
      );
    }
    return found;
  }

  private async wireOf(epic: Task, em: EntityManager): Promise<EpicWire> {
    const rows = await this.planDao.listOf([epic.id], em);
    const { approved, proposed, latest } = plansOf(rows);
    const check = (await this.checkDao.latestOf([epic.id], em)).get(epic.id);
    const results = new Map(
      (check?.state === 'finished' ? checkResults(check) : []).map((result) => [
        result.criterion,
        result,
      ]),
    );
    const shown = approved ?? proposed;
    return {
      taskId: epic.id,
      revision: approved?.revision ?? 0,
      doneWhen: (shown === null ? [] : parseLabels(shown.doneWhen)).map(
        (text, index) => ({
          text,
          verdict: results.get(index + 1)?.verdict ?? null,
          evidence: results.get(index + 1)?.evidence ?? null,
        }),
      ),
      proposal:
        proposed === null
          ? null
          : await this.planWire(proposed, approved !== null, em),
      lastDeclined: latest?.state === 'declined' ? latest.answer : null,
      check:
        check === undefined
          ? null
          : {
              state: check.state,
              runId: check.runId,
              commit: check.commit,
              finishedAt: check.finishedAt?.toISOString() ?? null,
            },
    };
  }

  private async planWire(
    plan: EpicPlan,
    change: boolean,
    em: EntityManager,
  ): Promise<EpicPlanWire> {
    const cancels = await this.taskDao.listByIds(parseLabels(plan.cancels), em);
    const items = planItems(plan);
    const kept = (
      await this.taskDao.listByIds(
        items.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
        em,
      )
    ).filter((task) => task.parentId === plan.epicId);
    const waitingIn = (column: TaskStatus): number =>
      kept.filter((task) => task.status === column).length;
    return {
      revision: plan.revision,
      state: plan.state,
      change,
      note: plan.note,
      doneWhen: parseLabels(plan.doneWhen),
      items,
      waiting: { backlog: waitingIn('backlog'), todo: waitingIn('todo') },
      cancels: cancels.map(({ id, number, title }) => ({ id, number, title })),
      runId: plan.runId,
      createdAt: plan.createdAt.toISOString(),
    };
  }

  private async requireEpic(epicId: string, em: EntityManager): Promise<Task> {
    const epic = await this.taskDao.getById(epicId, em);
    if (epic === null || epic.type !== 'epic') {
      throw new NotFoundException('EPIC_NOT_FOUND', `no initiative ${epicId}`);
    }
    return epic;
  }

  private async requirePlan(
    epicId: string,
    revision: number,
    em: EntityManager,
  ): Promise<EpicPlan> {
    const plan = (await this.planDao.listOf([epicId], em)).find(
      (row) => row.revision === revision,
    );
    if (plan === undefined) {
      throw new NotFoundException(
        'EPIC_PLAN_NOT_FOUND',
        `the initiative has no plan ${revision}`,
      );
    }
    return plan;
  }

  private async requireProject(
    projectId: string,
    em: EntityManager,
  ): Promise<Project> {
    const project = await this.projectDao.getById(projectId, em);
    if (project === null) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `no project with id ${projectId}`,
      );
    }
    return project;
  }

  private quietly(what: string, work: () => Promise<void>): void {
    void work().catch((error: unknown) => {
      this.logger.warn(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }
}

async function refusable(
  work: () => Promise<EpicToolAnswer>,
): Promise<EpicToolAnswer> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof EpicRefusal) {
      return { status: 'refused', code: error.code, reason: error.message };
    }
    if (error instanceof BaseException) {
      return {
        status: 'refused',
        code: error.errorCode,
        reason: error.message,
      };
    }
    throw error;
  }
}

function invalidPlan(reason: string): EpicRefusal {
  return new EpicRefusal('PLAN_INVALID', `${reason}. Nothing was saved`);
}

function planChanged(): ConflictException {
  return new ConflictException(
    'PLAN_CHANGED',
    'this plan was answered or replaced meanwhile; nothing was changed',
  );
}

/** What a change with no reason of its own does, in the user's words. */
function changeWords(plan: Pick<EpicPlan, 'items' | 'cancels'>): string {
  const items = planItems(plan);
  const parts = [
    {
      count: items.filter((item) => item.taskId === null).length,
      does: 'to add',
    },
    { count: items.filter((item) => item.changed).length, does: 'to change' },
    { count: parseLabels(plan.cancels).length, does: 'to cancel' },
  ].filter(({ count }) => count > 0);
  return parts.length === 0
    ? 'no task changes'
    : parts
        .map(({ count, does }, at) =>
          at === 0 ? `${taskCount(count)} ${does}` : `${count} ${does}`,
        )
        .join(', ');
}

/** A task the epic holds that stands where nothing starts it. */
function isParked(card: Task, epicId: string, quiet: TaskStatus): boolean {
  return card.parentId === epicId && card.status === quiet;
}

function taskCount(count: number): string {
  return count === 1 ? '1 task' : `${count} tasks`;
}

/** A plan is read against the cards the epic held: one taken out since is no longer the plan's to change. */
function refuseTakenOut(cards: readonly Task[], epicId: string): void {
  const gone = cards.filter((card) => card.parentId !== epicId);
  if (gone.length > 0) {
    throw new ConflictException(
      'PLAN_CHANGED',
      `${gone.map((card) => `"${card.title}"`).join(', ')} left this initiative since the plan was proposed, and the plan would change it. Ask for changes.`,
    );
  }
}

function isStarted(task: Task): boolean {
  return task.runId !== null || !WAITING_COLUMNS.includes(task.status);
}

function factsOf(task: Task, project: Project): EpicTaskFacts {
  return {
    id: task.id,
    number: task.number,
    key: taskIdentifier(project.taskKey, task.number),
    type: task.type,
    title: task.title,
    description: task.description,
    labels: parseLabels(task.labels),
    status: task.status,
    waitsFor: parseBlockedBy(task.blockedBy),
    worker: {
      teamSlug: task.teamSlug,
      agentId: task.agentId,
      agentKind: task.agentKind,
    },
    started: isStarted(task),
  };
}

function nameOf(task: Task, project: Project): string {
  return taskIdentifier(project.taskKey, task.number) ?? `"${task.title}"`;
}

function briefedEpic(
  epic: Task,
  project: Project,
  approved: EpicPlan | null,
): BriefedEpic {
  const goal = epic.description?.trim() ?? '';
  return {
    name: taskIdentifier(project.taskKey, epic.number) ?? epic.id,
    title: epic.title,
    goal: goal === '' ? null : goal,
    doneWhen: approved === null ? [] : parseLabels(approved.doneWhen),
  };
}
