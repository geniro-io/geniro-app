import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { NotFoundException } from '@packages/common';
import type { Subscription } from 'rxjs';
import { z } from 'zod';

import type { CommandCenterTurn, RunWire } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatService } from '../../agents/services/chat.service';
import { HostWakeBus } from '../../agents/services/host-wake.bus';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { isCommandCenterChat } from '../../agents/utils/host-command-center';
import { parseJsonColumn } from '../../agents/utils/json-util';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { interruptionOf } from '../../agents/utils/run-interruption';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { taskIdentifier } from '../../projects/utils/project-key';
import type { AgentKind } from '../../runs/runs.types';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { Task } from '../../tasks/entity/task.entity';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import { TaskWorkplaceService } from '../../tasks/services/task-workplace.service';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import {
  type StartGroupWire,
  type StartGroupWork,
  StartGroupWorkSchema,
  type StartGroupWorkState,
} from '../command-center.types';
import { CommandCenterStartGroupDao } from '../dao/command-center-start-group.dao';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import type { CommandCenterStartGroup } from '../entity/command-center-start-group.entity';
import type { CommandCenterThreadStart } from '../entity/command-center-thread-start.entity';
import { readAfterOutcome } from '../utils/after-outcome';
import { managerWake } from '../utils/manager-wake';
import {
  type GroupNote,
  type NotedWork,
  startGroupNote,
} from '../utils/start-group-note';
import { cardText, threadReportOf } from '../utils/thread-report';
import { workReturned } from '../utils/work-returned';
import { CommandCenterService } from './command-center.service';
import { CommandCenterEventBus } from './command-center-events.bus';

/** A group with its threads read from the column. */
export interface StartGroup extends Omit<CommandCenterStartGroup, 'works'> {
  works: StartGroupWork[];
}

/** One thread of a group as it stands now. */
interface WorkNow {
  work: StartGroupWork;
  state: StartGroupWorkState;
  /** The thread it runs as; null before it has one, and once that was deleted. */
  run: RunWire | null;
  /** Nothing more is coming from it. */
  returned: boolean;
  /** Its turn or its start was cut off by Geniro stopping. */
  interrupted: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readGroup(row: CommandCenterStartGroup): StartGroup {
  const works = z
    .array(StartGroupWorkSchema)
    .safeParse(parseJsonColumn(row.works));
  return { ...row, works: works.success ? works.data : [] };
}

/** A thread that ended by itself, which is what a conclusion is about; one the user turned down, stopped or put away is not. */
function endedByItself({ state, run }: WorkNow): boolean {
  return (
    state === 'failed' ||
    (run !== null &&
      run.archivedAt === null &&
      (run.status === 'completed' || run.status === 'failed'))
  );
}

function endingOf({ state, run }: WorkNow): NotedWork['ending'] {
  if (state !== 'started') {
    return null;
  }
  if (run === null) {
    return 'deleted';
  }
  if (run.archivedAt !== null) {
    return 'archived';
  }
  return run.status === 'failed'
    ? 'failed'
    : run.status === 'cancelled'
      ? 'stopped'
      : 'finished';
}

/**
 * The threads a chat started in one turn, as one request of the user's: who
 * works them, what became of each, and the one turn the manager is woken for
 * once all of them are back. The one writer of `command_center_start_groups`.
 *
 * What a group is owed lives in its row, never in memory: a wake only opens a
 * turn, and the turn that opens, whoever opened it, is given the reports and
 * settles them (`turnNote`), so nothing is told twice or lost by a restart.
 */
@Injectable()
export class CommandCenterStartGroupsService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(CommandCenterStartGroupsService.name);
  private readonly lines = new KeyedChain();
  /** The group each started thread belongs to, while its reports are owed. */
  private readonly owedBy = new Map<string, string>();
  private readonly subscriptions: Subscription[] = [];

  constructor(
    private readonly em: EntityManager,
    private readonly groups: CommandCenterStartGroupDao,
    private readonly threadStarts: CommandCenterThreadStartDao,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly taskDao: TaskDao,
    private readonly projects: ProjectDao,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly answers: ThreadAnswerService,
    private readonly board: CommandCenterService,
    private readonly wakes: HostWakeBus,
    private readonly events: CommandCenterEventBus,
    private readonly agents: AgentEventBus,
    private readonly taskRuns: TaskRunsService,
    private readonly workplaces: TaskWorkplaceService,
  ) {}

  onModuleInit(): void {
    this.subscriptions.push(
      this.events.allChanges().subscribe(({ runIds }) => {
        for (const groupId of new Set(
          runIds.flatMap((runId) => this.owedBy.get(runId) ?? []),
        )) {
          void this.review(groupId);
        }
      }),
      this.agents.allDeleted().subscribe((runId) => {
        void this.groups.deleteOf(runId).catch((error: unknown) => {
          this.logger.warn(
            `start groups of ${runId} not dropped with it: ${messageOf(error)}`,
          );
        });
      }),
    );
  }

  onApplicationBootstrap(): void {
    void this.boot();
  }

  onModuleDestroy(): void {
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
  }

  private async boot(): Promise<void> {
    try {
      for (const row of await this.groups.listUntold()) {
        if (await this.board.ownsManager(row.managerRunId)) {
          this.index(readGroup(row));
          await this.review(row.id);
        }
      }
    } catch (error) {
      this.logger.warn(`start groups not read at boot: ${messageOf(error)}`);
    }
  }

  /** Everything that changes a chat's groups or the requests in them, one after another. */
  inLine<T>(managerRunId: string, work: () => Promise<T>): Promise<T> {
    return this.lines.run(managerRunId, work);
  }

  private index(group: StartGroup): void {
    for (const { runId } of group.works) {
      if (runId === null) {
        continue;
      }
      if (group.toldSeq === null) {
        this.owedBy.set(runId, group.id);
      } else {
        this.owedBy.delete(runId);
      }
    }
  }

  async read(groupId: string, em?: EntityManager): Promise<StartGroup | null> {
    const row = await this.groups.read(groupId, em);
    return row === null ? null : readGroup(row);
  }

  async listOf(managerRunId: string): Promise<StartGroup[]> {
    return (await this.groups.listOf(managerRunId)).map(readGroup);
  }

  /** The group of the turn `turnKey` opened, while its card is not up yet; null for a start of its own. */
  async openFor(
    managerRunId: string,
    turnKey: string | null,
  ): Promise<StartGroup | null> {
    return turnKey === null
      ? null
      : ((await this.listOf(managerRunId)).find(
          (group) => group.turnKey === turnKey && group.cardId === null,
        ) ?? null);
  }

  async create(
    fields: Pick<
      StartGroup,
      'managerRunId' | 'turnKey' | 'askedByUser' | 'works'
    >,
    em?: EntityManager,
  ): Promise<StartGroup> {
    return readGroup(
      await this.groups.create(
        { ...fields, works: JSON.stringify(fields.works) },
        em,
      ),
    );
  }

  async save(
    group: StartGroup,
    fields: Partial<
      Pick<
        StartGroup,
        'works' | 'cardId' | 'answeredAt' | 'answerToldSeq' | 'toldSeq'
      >
    >,
    em?: EntityManager,
  ): Promise<StartGroup> {
    const { works, ...rest } = fields;
    await this.groups.change(
      group.id,
      {
        ...rest,
        ...(works === undefined ? {} : { works: JSON.stringify(works) }),
      },
      em,
    );
    const next = { ...group, ...fields };
    this.index(next);
    return next;
  }

  /**
   * Record what became of one thread asked for; false when no group of the
   * chat holds it.
   */
  async settle(
    managerRunId: string,
    workId: string,
    outcome: Partial<
      Pick<StartGroupWork, 'runId' | 'ended' | 'reason' | 'interrupted'>
    >,
  ): Promise<boolean> {
    const settled = await this.inLine(managerRunId, async () => {
      const group = (await this.listOf(managerRunId)).find(({ works }) =>
        works.some(({ id }) => id === workId),
      );
      if (group === undefined) {
        return null;
      }
      return this.save(group, {
        works: group.works.map((work) =>
          work.id === workId ? { ...work, ...outcome } : work,
        ),
      });
    });
    if (settled === null) {
      return false;
    }
    await this.review(settled.id);
    return true;
  }

  /** Which threads of the group still wait on the user's Start. */
  async waitingIn(
    group: StartGroup,
    em?: EntityManager,
  ): Promise<StartGroupWork[]> {
    const requests = await this.requestsOf(group, em);
    return group.works.filter(
      (work) => this.stateOf(group, work, requests).state === 'waiting',
    );
  }

  private async requestsOf(
    group: StartGroup,
    em: EntityManager = this.em.fork(),
  ): Promise<{
    threads: Map<string, CommandCenterThreadStart>;
    tasks: Map<string, Task>;
  }> {
    const threads = new Map<string, CommandCenterThreadStart>();
    const tasks = new Map<string, Task>();
    for (const { kind, id } of group.works) {
      if (kind === 'thread') {
        const row = await this.threadStarts.read(id, em);
        if (row !== null) {
          threads.set(id, row);
        }
      } else {
        const task = await this.taskDao.getById(id, em);
        if (task !== null) {
          tasks.set(id, task);
        }
      }
    }
    return { threads, tasks };
  }

  /** A request answered or started outlives neither its row's flags nor its card's columns, so the group's own record comes first. */
  private stateOf(
    group: StartGroup,
    work: StartGroupWork,
    {
      threads,
      tasks,
    }: {
      threads: ReadonlyMap<string, CommandCenterThreadStart>;
      tasks: ReadonlyMap<string, Task>;
    },
  ): { state: StartGroupWorkState; runId: string | null } {
    if (work.ended !== null) {
      return { state: work.ended, runId: null };
    }
    if (work.runId !== null) {
      return { state: 'started', runId: work.runId };
    }
    if (work.kind === 'thread') {
      const row = threads.get(work.id);
      if (row === undefined || row.declinedAt !== null) {
        return { state: 'declined', runId: null };
      }
      if (row.failedAt !== null) {
        return { state: 'failed', runId: null };
      }
      return row.runId !== null
        ? { state: 'started', runId: row.runId }
        : {
            state: row.approvedAt === null ? 'waiting' : 'starting',
            runId: null,
          };
    }
    const task = tasks.get(work.id);
    if (task?.startRequestedAt?.getTime() === Date.parse(work.requestedAt)) {
      return {
        state: task.startApprovedAt === null ? 'waiting' : 'starting',
        runId: null,
      };
    }
    // Started, and its report not made yet (`reportOne`).
    return task?.runId && task.startRequestedByRunId === group.managerRunId
      ? { state: 'started', runId: task.runId }
      : { state: 'declined', runId: null };
  }

  private async runsBy(ids: readonly string[]): Promise<Map<string, RunWire>> {
    if (ids.length === 0) {
      return new Map();
    }
    const page = { runIds: [...ids] };
    const [chats, teams] = await Promise.all([
      this.chats.listChats('all', page),
      this.executor.listRuns('all', page),
    ]);
    return new Map([...chats, ...teams].map((run) => [run.id, run]));
  }

  private async now(group: StartGroup): Promise<WorkNow[]> {
    const requests = await this.requestsOf(group);
    const states = group.works.map((work) => ({
      work,
      ...this.stateOf(group, work, requests),
    }));
    const runs = await this.runsBy(states.flatMap(({ runId }) => runId ?? []));
    const columns = await this.board.columnsOf([...runs.values()]);
    const em = this.em.fork();
    return Promise.all(
      states.map(async ({ work, state, runId }): Promise<WorkNow> => {
        const run = runId === null ? null : (runs.get(runId) ?? null);
        if (state !== 'started' || run === null || run.archivedAt !== null) {
          return {
            work,
            state,
            run,
            returned: state !== 'waiting' && state !== 'starting',
            interrupted: work.interrupted === true,
          };
        }
        return {
          work,
          state,
          run,
          returned: workReturned(
            run,
            columns.get(run.id)!,
            (run.shellsOpen ?? 0) > 0 &&
              (await this.answers.endingOf(run.id)).answered,
          ),
          interrupted:
            run.status === 'failed' &&
            (await interruptionOf(this.itemDao, run.id, em)) !== null,
        };
      }),
    );
  }

  /**
   * Whether the manager owes the user one conclusion about the group: they
   * asked for it, two or more of its threads were let go (user decision: a
   * single one says it all in its row), and one at least ended by itself.
   */
  private owesSummary(group: StartGroup, works: readonly WorkNow[]): boolean {
    return (
      (group.askedByUser || group.answeredAt !== null) &&
      works.filter(({ state }) => state !== 'declined').length > 1 &&
      works.some(endedByItself)
    );
  }

  /** Whether the manager is to be woken for the group now. */
  private async wakesNow(groupId: string): Promise<StartGroup | null> {
    const group = await this.read(groupId);
    if (group === null || group.toldSeq !== null || group.wakeDropped) {
      return null;
    }
    const run = await this.runDao.getById(group.managerRunId, this.em.fork());
    if (run === null || !isCommandCenterChat(run)) {
      return null;
    }
    const works = await this.now(group);
    return works.every(
      ({ returned, interrupted }) => returned && !interrupted,
    ) && this.owesSummary(group, works)
      ? group
      : null;
  }

  /** Whether the end of this thread is told in its group's one turn, so nothing else wakes the manager for it. */
  async speaksFor(runId: string): Promise<boolean> {
    const groupId = this.owedBy.get(runId);
    return groupId !== undefined && (await this.wakesNow(groupId)) !== null;
  }

  /** Wake the manager once everything the user asked for in one request is back. */
  async review(groupId: string): Promise<void> {
    try {
      const group = await this.wakesNow(groupId);
      if (group === null) {
        return;
      }
      const count = group.works.filter(
        ({ ended }) => ended !== 'declined',
      ).length;
      this.wakes.publish({
        ...managerWake(
          group.managerRunId,
          `start-group:${group.id}`,
          '[command center] Every thread the user asked for is back. What each one said is at the end of this message.',
          `All ${count} chats are back`,
          { startGroups: [group.id] },
        ),
        note: null,
        stale: async () => (await this.wakesNow(group.id)) === null,
        onDropped: () => {
          void this.groups
            .change(group.id, { wakeDropped: true })
            .catch((error: unknown) => {
              this.logger.warn(
                `start group ${group.id} not marked as waiting for the next turn: ${messageOf(error)}`,
              );
            });
        },
      });
    } catch (error) {
      this.logger.warn(
        `start group ${groupId} not reviewed: ${messageOf(error)}`,
      );
    }
  }

  /**
   * What the turn is told about the threads its chat asked to start, settled as
   * told by the row that opened it. A failed turn run again is told once more
   * what it was told the first time.
   */
  turnNote(
    managerRunId: string,
    { openedBy, retryOf }: CommandCenterTurn,
  ): Promise<string | null> {
    return this.inLine(managerRunId, async () => {
      const owed = (seq: number | null): boolean =>
        seq === null || (retryOf !== null && seq === retryOf);
      const groups = (await this.listOf(managerRunId)).filter(
        ({ answeredAt, answerToldSeq, toldSeq }) =>
          owed(toldSeq) || (answeredAt !== null && owed(answerToldSeq)),
      );
      if (groups.length === 0) {
        return null;
      }
      const run = await this.runDao.getById(managerRunId, this.em.fork());
      const manages = run !== null && isCommandCenterChat(run);
      const notes: GroupNote[] = [];
      for (const group of groups) {
        const works = await this.now(group);
        const started = works.some(({ state }) => state === 'started');
        const answers = group.answeredAt !== null && owed(group.answerToldSeq);
        const returned =
          owed(group.toldSeq) &&
          works.every((work) =>
            // A project's own chat hears no finish, so its threads need only
            // have started or not.
            manages
              ? work.returned
              : work.state !== 'waiting' && work.state !== 'starting',
          );
        notes.push({
          works: await this.noted(works),
          answers: answers || (returned && !started),
          returned: returned && manages && started,
          summary: returned && manages && this.owesSummary(group, works),
        });
        if (answers || returned) {
          await this.save(group, {
            ...(answers ? { answerToldSeq: openedBy } : {}),
            ...(returned ? { toldSeq: openedBy } : {}),
          });
        }
      }
      return startGroupNote(notes);
    });
  }

  private async noted(works: readonly WorkNow[]): Promise<NotedWork[]> {
    const back = works.flatMap(({ run, returned }) =>
      run !== null && returned ? [run] : [],
    );
    const reports = await this.reportsOf(back);
    return works.map((now) => ({
      work: now.work,
      state: now.state,
      ending: now.returned ? endingOf(now) : null,
      report: now.run === null ? null : (reports.get(now.run.id) ?? null),
    }));
  }

  /** What each settled thread said last: why it failed, else its report. */
  private async reportsOf(
    runs: readonly RunWire[],
  ): Promise<Map<string, string>> {
    if (runs.length === 0) {
      return new Map();
    }
    const em = this.em.fork();
    const failed = runs.flatMap((run) =>
      run.status === 'failed' ? [run.id] : [],
    );
    const [answers, after, failures] = await Promise.all([
      this.answers.answersOf(
        runs.map((run) => run.id),
        em,
      ),
      readAfterOutcome(this.itemDao, this.answers, runs, em),
      this.itemDao.newestErrorMessagePerRun(failed, em),
    ]);
    return new Map(
      runs.flatMap((run) => {
        const text =
          cardText(failures.get(run.id)) ??
          threadReportOf(
            after.has(run.id) ? null : run.outcome?.summary,
            answers.get(run.id) ?? null,
          ).report;
        return text === null ? [] : [[run.id, text] as const];
      }),
    );
  }

  /** The cards a restart puts back for this chat. */
  async standingCardIds(managerRunId: string): Promise<string[]> {
    return (await this.listOf(managerRunId)).flatMap(
      ({ cardId, answeredAt }) =>
        cardId !== null && answeredAt === null ? [cardId] : [],
    );
  }

  /** The machine a thread that has not started is to work on: what the user said, else its worker's and its project's own place. */
  private async placeAhead(
    project: Project | undefined,
    request: CommandCenterThreadStart | Task | undefined,
  ): Promise<string | null> {
    if (project === undefined || request === undefined) {
      return null;
    }
    return 'managerRunId' in request
      ? this.taskRuns.placeFor(
          { ...request, agentKind: request.agentKind as AgentKind | null },
          project,
        )
      : this.workplaces.cardPlaceOf(request, project, this.em.fork());
  }

  /** A group as its block of rows draws it. */
  async wireOf(groupId: string): Promise<StartGroupWire> {
    const group = await this.read(groupId);
    if (group === null) {
      throw new NotFoundException(
        'START_GROUP_NOT_FOUND',
        `no group of started threads ${groupId}`,
      );
    }
    const [works, requests, projects] = await Promise.all([
      this.now(group),
      this.requestsOf(group),
      this.projects.listAll(this.em.fork()),
    ]);
    const reports = await this.reportsOf(
      works.flatMap(({ run }) =>
        run !== null && run.archivedAt !== null ? [run] : [],
      ),
    );
    const projectOf = new Map(projects.map((project) => [project.id, project]));
    const locations = new Map(
      await Promise.all(
        works.map(
          async ({ work, run }) =>
            [
              work.id,
              run === null
                ? await this.placeAhead(
                    projectOf.get(work.projectId),
                    requests.threads.get(work.id) ??
                      requests.tasks.get(work.id),
                  )
                : run.location,
            ] as const,
        ),
      ),
    );
    return {
      id: group.id,
      chatRunId: group.managerRunId,
      works: works.map(({ work, state, run, returned }) => {
        const task = requests.tasks.get(work.id);
        const project = projectOf.get(work.projectId);
        const runId = run?.id ?? this.stateOf(group, work, requests).runId;
        return {
          id: work.id,
          kind: work.kind,
          identifier:
            task === undefined || project === undefined
              ? null
              : taskIdentifier(project.taskKey, task.number),
          title: work.title,
          projectId: work.projectId,
          project: project?.name ?? '',
          brief:
            requests.threads.get(work.id)?.brief ?? task?.description ?? '',
          runsAs: work.runsAs,
          location: locations.get(work.id) ?? null,
          state,
          reason: work.reason ?? requests.threads.get(work.id)?.failure ?? null,
          runId,
          startedAt: run?.createdAt ?? null,
          place:
            runId === null
              ? null
              : run === null
                ? 'deleted'
                : run.archivedAt === null
                  ? 'open'
                  : 'archived',
          returnedAt: run !== null && returned ? run.lastActivityAt : null,
          report: run === null ? null : (reports.get(run.id) ?? null),
        };
      }),
    };
  }
}
