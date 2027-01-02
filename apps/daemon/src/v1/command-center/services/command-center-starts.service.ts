import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';
import type { Subscription } from 'rxjs';

import {
  HOST_START_THREAD_TOOL,
  HOST_THREAD_STARTS_CARD,
  type StartRunsAs,
  type StartThreadAnswer,
  type StartThreadInput,
  type ThreadStartsCardInput,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { HostWakeBus } from '../../agents/services/host-wake.bus';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { UsersWordsService } from '../../agents/services/users-words.service';
import {
  speaksForUser,
  startGroupsOf,
} from '../../agents/utils/host-command-center';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import { isProjectChat } from '../../agents/utils/project-chat';
import { checkoutStateOf } from '../../agents/utils/repository-root';
import { THIS_MAC_PLACE } from '../../machines/machines.types';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { taskIdentifier } from '../../projects/utils/project-key';
import type { Item } from '../../runs/entity/item.entity';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { Task } from '../../tasks/entity/task.entity';
import { TaskEventBus } from '../../tasks/services/task-events.bus';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import { TaskWorkplaceService } from '../../tasks/services/task-workplace.service';
import { TasksService } from '../../tasks/services/tasks.service';
import type { ProjectRunStart } from '../../tasks/tasks.types';
import { quietColumn } from '../../tasks/utils/armed-intake';
import { isUnattendedApproval } from '../../teams/utils/unattended';
import type {
  CommandCenterStart,
  CommandCenterThreadStartState,
  StartGroupWire,
  StartGroupWork,
} from '../command-center.types';
import { START_FAILURE_MAX_CHARS } from '../command-center.types';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import type { CommandCenterThreadStart } from '../entity/command-center-thread-start.entity';
import { managerWake } from '../utils/manager-wake';
import { folded } from '../utils/resolve-target';
import { CommandCenterService } from './command-center.service';
import { CommandCenterChatService } from './command-center-chat.service';
import { CommandCenterEventBus } from './command-center-events.bus';
import {
  CommandCenterStartGroupsService,
  type StartGroup,
} from './command-center-start-groups.service';
import { type StartTarget, StartWorkerService } from './start-worker.service';

/** A request just made: neither started nor over. */
const NOT_ENDED = { runId: null, ended: null, reason: null } as const;

/** Who works a thread asked for, and where. */
interface StartBy {
  target: StartTarget;
  runsAs: StartRunsAs;
  /** What the user said of the place; null says nothing. */
  named: string | null;
  /** The machine that comes to, for as long as the request stands; null is this Mac. */
  location: string | null;
}

/** A request still waiting on the user, as its own row or board card holds it. */
type LegacyRequest =
  | { kind: 'card'; task: Task }
  | { kind: 'thread'; row: CommandCenterThreadStart };

function requestIdOf(request: LegacyRequest): string {
  return request.kind === 'card' ? request.task.id : request.row.id;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The card id of one cardless start request of a build before groups. */
function threadStartCardId(startId: string): string {
  return `command-center-start:thread:${startId}`;
}

/** The same for a request on a board card. */
function startCardId(taskId: string, requestedAt: Date): string {
  return `command-center-start:${taskId}:${requestedAt.getTime()}`;
}

/** The card one group of starts waits on. */
function groupCardId(groupId: string): string {
  return `command-center-starts:${groupId}`;
}

/**
 * The manager's starts: `start_thread` records a request, on a backlog card it
 * files or on a row of its own, in the group of the turn it was asked in; when
 * that turn has ended one Start card asks for all of them (a manager chat in
 * `auto` approves at once); Electron main's drain prepares the worktree and
 * starts each run with `startedBy: 'manager'`; once it has started it joins the
 * manager's roster. The user's press starts no turn: what became of the
 * requests is told to the chat's next one (`CommandCenterStartGroupsService`).
 * Every request and group is a row, so a restart loses nothing: the cards still
 * waiting are tracked again at boot, and a started thread not yet on the roster
 * is put on it then.
 */
@Injectable()
export class CommandCenterStartsService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(CommandCenterStartsService.name);
  private subscription: Subscription | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly chats: ChatService,
    private readonly wakes: HostWakeBus,
    private readonly projectDao: ProjectDao,
    private readonly taskDao: TaskDao,
    private readonly tasks: TasksService,
    private readonly taskEvents: TaskEventBus,
    private readonly managers: CommandCenterChatService,
    private readonly threadStarts: CommandCenterThreadStartDao,
    private readonly taskRuns: TaskRunsService,
    private readonly agents: AgentEventBus,
    private readonly events: CommandCenterEventBus,
    private readonly board: CommandCenterService,
    private readonly notices: RunNoticeWriter,
    private readonly workplaces: TaskWorkplaceService,
    private readonly links: MachineLinks,
    private readonly groups: CommandCenterStartGroupsService,
    private readonly workers: StartWorkerService,
    private readonly words: UsersWordsService,
    private readonly approvals: ApprovalRegistry,
  ) {}

  private deletions: Subscription | null = null;
  private stopHearingTurns: (() => void) | null = null;

  onModuleInit(): void {
    this.stopHearingTurns = this.chats.onTurnSettled((runId) => {
      void this.raiseWaiting(runId);
    });
    this.subscription = this.taskEvents.allChanges().subscribe(() => {
      void this.reportStarted();
    });
    this.deletions = this.agents.allDeleted().subscribe((runId) => {
      void this.threadStarts.deleteOf(runId).catch((error: unknown) => {
        this.logger.warn(
          `cardless starts of ${runId} not dropped with it: ${messageOf(error)}`,
        );
      });
    });
  }

  onApplicationBootstrap(): void {
    void this.rehydrate();
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
    this.deletions?.unsubscribe();
    this.stopHearingTurns?.();
  }

  /**
   * `start_thread`: put the start to the user, or approve it in `auto`. With
   * `card` it files a backlog card first and the start lives on the card;
   * without, it is a row of its own and the thread runs in the project's folder.
   */
  async start(
    managerRunId: string,
    input: StartThreadInput,
  ): Promise<StartThreadAnswer> {
    const em = this.em.fork();
    const manager = await this.runDao.getById(managerRunId, em);
    if (manager === null || !speaksForUser(manager)) {
      return {
        status: 'refused',
        code: 'NOT_MANAGER',
        reason:
          "only the command center manager or a project's own chat starts threads",
      };
    }
    const project = this.projectNamed(
      await this.projectDao.listAll(em),
      input.project,
    );
    if (project === null) {
      return {
        status: 'refused',
        code: 'PROJECT_NOT_FOUND',
        reason: `no project has the id or name "${input.project}"`,
      };
    }
    const named =
      input.runs_on === undefined ? null : this.placeNamed(input.runs_on);
    if (input.runs_on !== undefined && named === null) {
      return {
        status: 'refused',
        code: 'PLACE_NOT_FOUND',
        reason: `nothing is called "${input.runs_on}" — a thread can work on ${[
          'This Mac',
          ...this.links.places().machines.map(({ name }) => `"${name}"`),
        ].join(' or ')}`,
      };
    }
    const own = isProjectChat(manager) ? manager.editsProjectId : null;
    if (own !== null && project.id !== own) {
      return {
        status: 'refused',
        code: 'OTHER_PROJECT',
        reason: "a project's own chat starts threads in that project alone",
      };
    }
    const worker = await this.workers.find(project, input);
    if (worker.status === 'refused') {
      return worker;
    }
    const watch = own === null && input.watch;
    const location = await this.taskRuns.placeFor(
      { ...worker.target, location: named },
      project,
    );
    return this.groups.inLine(managerRunId, () =>
      this.ask(
        manager,
        project,
        { ...input, watch },
        { ...worker, named, location },
      ),
    );
  }

  /** File one request into its turn's group, and put the group's card up when no turn runs that could add to it. */
  private async ask(
    manager: Run,
    project: Project,
    input: StartThreadInput,
    worker: StartBy,
  ): Promise<StartThreadAnswer> {
    const inTurn = this.chats.hasTurn(manager.id);
    const opener = inTurn
      ? await this.itemDao.openTurnOpener(manager.id, this.em.fork())
      : null;
    const auto =
      isUnattendedApproval(manager.approval) &&
      !(await this.reportsWork(manager.id, opener));
    const { work, identifier } = input.card
      ? await this.requestOnCard(manager.id, project, input, worker, auto)
      : await this.requestAlone(manager.id, project, input, worker, auto);
    const standing = await this.groups.openFor(manager.id, opener?.id ?? null);
    const group =
      standing === null
        ? await this.groups.create({
            managerRunId: manager.id,
            turnKey: opener?.id ?? null,
            askedByUser:
              inTurn &&
              (await this.words.saidInOpenTurn(manager.id)).length > 0,
            works: [work],
          })
        : await this.groups.save(standing, {
            works: [...standing.works, work],
          });
    this.events.publishChanged([manager.id], 'start');
    if (!auto && !this.chats.hasTurn(manager.id)) {
      const refusal = await this.raise(group);
      if (refusal !== null) {
        return {
          status: 'refused',
          code: 'CARD_NOT_SHOWN',
          reason: refusal,
          failure: 'internal',
        };
      }
    }
    const answer = {
      status: auto ? ('starting' as const) : ('asked' as const),
      groupId: group.id,
      runsAs: worker.runsAs,
    };
    return input.card
      ? { ...answer, taskId: work.id, identifier }
      : { ...answer, startId: work.id };
  }

  /**
   * Whether Geniro opened the turn and it was given the reports of finished
   * threads: such a turn starts nothing by itself, or each report could start
   * the next (user decision). A message of the user's still may.
   */
  private async reportsWork(
    managerRunId: string,
    opener: Pick<Item, 'seq' | 'payload'> | null,
  ): Promise<boolean> {
    if (
      opener === null ||
      asRecord(parseJsonColumn(opener.payload))?.woke !== true
    ) {
      return false;
    }
    return (
      startGroupsOf(opener).length > 0 ||
      (await this.groups.listOf(managerRunId)).some(
        ({ toldSeq }) => toldSeq === opener.seq,
      )
    );
  }

  private async requestAlone(
    managerRunId: string,
    project: Project,
    input: StartThreadInput,
    { target, runsAs, location }: StartBy,
    auto: boolean,
  ): Promise<{ work: StartGroupWork; identifier: null }> {
    const requestedAt = new Date();
    const row = await this.threadStarts.create({
      managerRunId,
      projectId: project.id,
      title: input.title,
      brief: input.brief,
      ...target,
      location,
      note: input.note?.trim() ? input.note.trim() : null,
      watch: input.watch,
      requestedAt,
      approvedAt: auto ? requestedAt : null,
    });
    return {
      identifier: null,
      work: {
        kind: 'thread',
        id: row.id,
        title: input.title,
        projectId: project.id,
        runsAs,
        location,
        requestedAt: requestedAt.toISOString(),
        ...NOT_ENDED,
      },
    };
  }

  private async requestOnCard(
    managerRunId: string,
    project: Project,
    input: StartThreadInput,
    { target, runsAs, named, location }: StartBy,
    auto: boolean,
  ): Promise<{ work: StartGroupWork; identifier: string | null }> {
    const em = this.em.fork();
    const task = await this.tasks.create({
      projectId: project.id,
      title: input.title,
      description: input.brief,
      status: quietColumn(project),
      // A card that names nobody goes on following its project's own worker.
      ...(runsAs.byDefault
        ? {}
        : {
            ...(target.agentKind === null
              ? {}
              : { agentKind: target.agentKind }),
            ...(target.teamSlug === null ? {} : { teamSlug: target.teamSlug }),
            ...(target.agentId === null ? {} : { agentId: target.agentId }),
          }),
      ...(named === null ? {} : { location: named }),
    });
    const requestedAt = new Date();
    await this.taskDao.setStartRequest(
      task.id,
      {
        requestedAt,
        byRunId: managerRunId,
        approvedAt: auto ? requestedAt : null,
        note: input.note?.trim() ? input.note.trim() : null,
        watch: input.watch,
        location,
      },
      em,
    );
    this.tasks.announceInPlace(task);
    return {
      identifier: taskIdentifier(project.taskKey, task.number),
      work: {
        kind: 'card',
        id: task.id,
        title: input.title,
        projectId: project.id,
        runsAs,
        location,
        requestedAt: requestedAt.toISOString(),
        ...NOT_ENDED,
      },
    };
  }

  /** Put up the card of every group of the chat that waits and has none, now that its turn has ended. */
  private async raiseWaiting(managerRunId: string): Promise<void> {
    try {
      await this.groups.inLine(managerRunId, async () => {
        for (const group of await this.groups.listOf(managerRunId)) {
          if (group.cardId === null) {
            await this.raise(group);
          }
        }
      });
    } catch (error) {
      this.logger.error(
        `run ${managerRunId}: its Start card was not put on screen: ${messageOf(error)}`,
      );
    }
  }

  /**
   * Ask the user for what of the group still waits. A card that cannot be shown
   * ends the requests with the reason, which their rows show: never a request
   * nobody can answer. The reason, or null.
   */
  private async raise(group: StartGroup): Promise<string | null> {
    const waiting = await this.groups.waitingIn(group);
    if (waiting.length === 0) {
      return null;
    }
    const cardId = groupCardId(group.id);
    // Kept first: a restart then finds a card that is owed, never one it
    // closes with the turn.
    await this.groups.save(group, { cardId });
    try {
      await this.chats.raiseOwnedCard(
        group.managerRunId,
        cardId,
        await this.cardFor(group, waiting),
        this.responderFor(group.managerRunId, group.id),
      );
      return null;
    } catch (error) {
      this.logger.error(
        `run ${group.managerRunId} could not put a Start card on screen: ${messageOf(error)}`,
      );
      const reason = 'the Start card could not be shown; nothing was started';
      await this.end(group, waiting, 'failed', reason);
      return reason;
    }
  }

  private async cardFor(
    group: StartGroup,
    waiting: readonly StartGroupWork[],
  ): Promise<{ toolName: string; input: ThreadStartsCardInput }> {
    const { works } = await this.groups.wireOf(group.id);
    const asked = new Set(waiting.map(({ id }) => id));
    return {
      toolName: HOST_THREAD_STARTS_CARD,
      input: {
        groupId: group.id,
        works: works
          .filter(({ id }) => asked.has(id))
          .map(
            ({ id, title, project, brief, runsAs, identifier, location }) => ({
              workId: id,
              title,
              project,
              brief,
              runsAs,
              ...(location === null ? {} : { location }),
              ...(identifier === null ? {} : { identifier }),
            }),
          ),
      },
    };
  }

  private responderFor(managerRunId: string, groupId: string) {
    return (allow: boolean, answer?: string): void => {
      this.carryOut(managerRunId, groupId, allow, answer).catch(
        (error: unknown) => {
          this.logger.error(
            `run ${managerRunId} Start card verdict for ${groupId} not carried out: ${messageOf(error)}`,
          );
        },
      );
    };
  }

  /**
   * Start, or Not now, for everything of the group that still waits. It starts
   * no turn: the chat is told at its next one. Only a note does, which goes out
   * as the user's own message.
   */
  private async carryOut(
    managerRunId: string,
    groupId: string,
    allow: boolean,
    answer: string | undefined,
  ): Promise<void> {
    await this.groups.inLine(managerRunId, async () => {
      const group = await this.groups.read(groupId);
      if (group === null) {
        return;
      }
      const waiting = await this.groups.waitingIn(group);
      const at = new Date();
      if (allow) {
        await this.em.fork().transactional(async (tx) => {
          for (const work of waiting) {
            await (work.kind === 'thread'
              ? this.threadStarts.approve(work.id, at, tx)
              : this.taskDao.approveStartRequest(
                  work.id,
                  at,
                  tx,
                  new Date(work.requestedAt),
                ));
          }
          await this.groups.save(group, { answeredAt: at }, tx);
        });
        await this.announce(group.managerRunId, waiting);
      } else {
        await this.end(group, waiting, 'declined', null, at);
      }
    });
    const cardId = groupCardId(groupId);
    const note = answer?.trim() ?? '';
    if (note === '') {
      await this.chats.recordOwnedCardVerdict(managerRunId, cardId, allow, {});
    } else {
      await this.chats.deliverOwnedCardNote(managerRunId, cardId, allow, note);
    }
  }

  /**
   * End requests of the group that still wait, each only while it does: one
   * approved from another device meanwhile is left alone.
   */
  private async end(
    group: StartGroup,
    waiting: readonly StartGroupWork[],
    ended: 'declined' | 'failed',
    reason: string | null,
    answeredAt?: Date,
  ): Promise<StartGroup> {
    const at = new Date();
    const next = await this.em.fork().transactional(async (tx) => {
      const over = new Set<string>();
      for (const work of waiting) {
        const taken =
          work.kind === 'card'
            ? await this.taskDao.declineStartRequest(
                work.id,
                new Date(work.requestedAt),
                tx,
              )
            : ended === 'declined'
              ? await this.threadStarts.decline(work.id, at, tx)
              : await this.threadStarts.fail(work.id, at, reason ?? '', tx);
        if (taken) {
          over.add(work.id);
        }
      }
      return this.groups.save(
        group,
        {
          works: group.works.map((work) =>
            over.has(work.id) ? { ...work, ended, reason } : work,
          ),
          ...(answeredAt === undefined ? {} : { answeredAt }),
        },
        tx,
      );
    });
    await this.announce(group.managerRunId, waiting);
    return next;
  }

  private async announce(
    managerRunId: string,
    works: readonly StartGroupWork[],
  ): Promise<void> {
    this.events.publishChanged([managerRunId], 'start');
    for (const { kind, id } of works) {
      const task =
        kind === 'card' ? await this.taskDao.getById(id, this.em.fork()) : null;
      if (task !== null) {
        this.tasks.announceInPlace(task);
      }
    }
  }

  /** The user took one thread off the Start card. The last one closes the card as Not now does. */
  async declineOne(groupId: string, workId: string): Promise<StartGroupWire> {
    const group = await this.groups.read(groupId);
    if (group === null || !group.works.some(({ id }) => id === workId)) {
      throw new NotFoundException(
        'START_NOT_FOUND',
        `no start ${workId} in group ${groupId}`,
      );
    }
    const last = await this.groups.inLine(group.managerRunId, async () => {
      const now = (await this.groups.read(groupId)) ?? group;
      const waiting = await this.groups.waitingIn(now);
      const work = waiting.find(({ id }) => id === workId);
      if (work === undefined) {
        throw new ConflictException(
          'START_ANSWERED',
          'this start was answered already',
        );
      }
      if (waiting.length === 1 && now.cardId !== null) {
        return now.cardId;
      }
      await this.end(now, [work], 'declined', null);
      return null;
    });
    if (
      last !== null &&
      this.approvals.resolve(group.managerRunId, last, false)
    ) {
      // The responder's own turn in line, so the answer names what it did.
      await this.groups.inLine(group.managerRunId, () => Promise.resolve());
    }
    return this.groups.wireOf(groupId);
  }

  /**
   * Start a thread the user confirmed on a plugin's item: approved already, with
   * no card in the chat. The manager is told neither its words nor its failure,
   * which the item itself shows; once it runs it joins the roster as any thread.
   * `keep` writes the item's answer in the same transaction, so a restart never
   * leaves a queued start on an item that still offers one.
   */
  async startFromPlugin(
    input: {
      managerRunId: string;
      projectId: string;
      title: string;
      brief: string;
    },
    keep: (startId: string, tx: EntityManager) => Promise<void>,
  ): Promise<void> {
    const at = new Date();
    const nobody = { agentKind: null, teamSlug: null, agentId: null };
    const project = (await this.projectDao.listAll(this.em.fork())).find(
      ({ id }) => id === input.projectId,
    );
    const location =
      project === undefined
        ? null
        : await this.taskRuns.placeFor(nobody, project);
    await this.em.fork().transactional(async (tx) => {
      const row = await this.threadStarts.create(
        {
          ...input,
          ...nobody,
          location,
          note: null,
          watch: false,
          fromPlugin: true,
          requestedAt: at,
          approvedAt: at,
        },
        tx,
      );
      await keep(row.id, tx);
    });
    this.events.publishChanged([input.managerRunId], 'start');
  }

  /** Every approved start not yet started, for Electron main's drain. */
  async approvedStarts(): Promise<CommandCenterStart[]> {
    const em = this.em.fork();
    const [tasks, threads] = await Promise.all([
      this.ownRequests(
        await this.taskDao.listApprovedStarts(em),
        (task) => task.startRequestedByRunId,
      ),
      this.ownRequests(
        await this.threadStarts.listApproved(),
        (row) => row.managerRunId,
      ),
    ]);
    if (tasks.length === 0 && threads.length === 0) {
      return [];
    }
    const projects = new Map(
      (await this.projectDao.listAll(em)).map((project) => [
        project.id,
        project,
      ]),
    );
    const cardless = threads.flatMap((row): CommandCenterStart[] => {
      const project = projects.get(row.projectId);
      return project === undefined
        ? []
        : [
            {
              kind: 'thread',
              startId: row.id,
              projectId: row.projectId,
              title: row.title,
              folder: project.folder,
              startedBy: 'manager',
            },
          ];
    });
    const cards: CommandCenterStart[] = [];
    for (const task of tasks) {
      const project = projects.get(task.projectId);
      if (project === undefined) {
        continue;
      }
      const folder = await this.workplaces.folderOf(task, project);
      const elsewhere =
        task.startRequestKind === 'analysis'
          ? await this.workplaces.worksElsewhere(task, project, this.em.fork())
          : task.startRequestLocation !== null;
      cards.push({
        kind: 'card',
        taskId: task.id,
        projectId: task.projectId,
        title: task.title,
        status: task.status,
        folder,
        checkout:
          !elsewhere &&
          this.workplaces.usesCheckout(
            task,
            project,
            await checkoutStateOf(folder),
          ),
        elsewhere,
        startedBy: task.startRequestKind === 'analysis' ? 'user' : 'manager',
      });
    }
    return cards.concat(cardless);
  }

  /** The requests a manager chat of this profile made; one copied from another profile is never started here. */
  private async ownRequests<T>(
    requests: readonly T[],
    requesterOf: (request: T) => string | null,
  ): Promise<T[]> {
    const owned: T[] = [];
    for (const request of requests) {
      const requester = requesterOf(request);
      if (requester === null || (await this.board.ownsManager(requester))) {
        owned.push(request);
      }
    }
    return owned;
  }

  /** Where a cardless start stands, for its Start card. */
  async threadStartState(
    startId: string,
  ): Promise<CommandCenterThreadStartState> {
    const row = await this.threadStarts.read(startId);
    if (row === null) {
      throw new NotFoundException('START_NOT_FOUND', `no start ${startId}`);
    }
    return {
      startId,
      state:
        row.runId !== null
          ? 'started'
          : row.failedAt !== null
            ? 'failed'
            : row.declinedAt !== null
              ? 'declined'
              : row.approvedAt !== null
                ? 'approved'
                : 'waiting',
      runId: row.runId,
      failure: row.failure,
    };
  }

  /**
   * The drain starts an approved cardless request: a chat or team run in the
   * project's folder with the user's run settings, then the manager hears it
   * started and the thread joins its roster. A request another drain took, or
   * one not approved, is refused `START_TAKEN`.
   */
  async startThreadRun(
    startId: string,
    settings: Omit<
      ProjectRunStart,
      'projectId' | 'title' | 'prompt' | 'target' | 'startedBy'
    >,
  ): Promise<CommandCenterThreadStartState> {
    const row = await this.threadStarts.read(startId);
    if (row === null) {
      throw new NotFoundException('START_NOT_FOUND', `no start ${startId}`);
    }
    if (!(await this.threadStarts.claim(startId, new Date()))) {
      throw new ConflictException(
        'START_TAKEN',
        `start ${startId} is not waiting to be started`,
      );
    }
    let runId: string;
    try {
      ({ runId } = await this.taskRuns.startProjectRun({
        ...settings,
        projectId: row.projectId,
        title: row.title,
        prompt: row.brief,
        target: {
          agentKind: row.agentKind as AgentKind | null,
          teamSlug: row.teamSlug,
          agentId: row.agentId,
        },
        location: row.location ?? THIS_MAC_PLACE,
        runId: row.id,
        startedBy: row.fromPlugin ? 'user' : 'manager',
      }));
    } catch (error) {
      await this.threadStarts.release(startId);
      throw error;
    }
    await this.threadStarts.recordRun(startId, runId);
    await this.groups.settle(row.managerRunId, startId, { runId });
    this.events.publishChanged([row.managerRunId], 'start');
    await this.reportThread({ ...row, runId });
    return this.threadStartState(startId);
  }

  /** The drain could not start it: the request ends and the manager is told why. */
  async failed(startId: string, reason: string): Promise<void> {
    const em = this.em.fork();
    const task = await this.taskDao.getById(startId, em);
    if (task === null) {
      await this.threadFailed(startId, reason);
      return;
    }
    const taskId = startId;
    if (task.startRequestedByRunId === null) {
      return;
    }
    const managerRunId = task.startRequestedByRunId;
    await this.taskDao.setStartRequest(taskId, null, em);
    await this.taskDao.clearStartRequester(taskId, em);
    const said = reason.slice(0, START_FAILURE_MAX_CHARS);
    if (task.startRequestKind === 'analysis') {
      this.tasks.announceInPlace(task);
      this.taskEvents.publishStartFailed({
        taskId,
        byRunId: managerRunId,
        title: task.title,
        reason: said,
      });
      return;
    }
    if (
      await this.groups.settle(managerRunId, taskId, {
        ended: 'failed',
        reason: said,
      })
    ) {
      this.events.publishChanged([managerRunId], 'start');
    } else {
      // Before the announce, so the card goes from Starting to its reason.
      await this.notices.info(
        managerRunId,
        `Could not start "${task.title}": ${said.split('\n', 1)[0]}`,
        { startFailed: { taskId, title: task.title, reason: said } },
      );
    }
    this.tasks.announceInPlace(task);
    await this.wakeForFailure(
      managerRunId,
      `start-failed:${taskId}`,
      `[command center] The thread "${task.title}" (card ${taskId}) could not be started: ${said}. The card stays in backlog; tell the user, or try again with start_thread once the cause is fixed.`,
      task.title,
    );
  }

  /**
   * A project's own chat is woken when a thread it asked for could not start.
   * The manager is not: the row says why, and the turn for the whole request
   * tells it (user decision).
   */
  private async wakeForFailure(
    chatRunId: string,
    key: string,
    prompt: string,
    title: string,
  ): Promise<void> {
    const chat = await this.runDao.getById(chatRunId, this.em.fork());
    if (chat !== null && isProjectChat(chat)) {
      this.wakes.publish(
        managerWake(chatRunId, key, prompt, `Could not start "${title}"`),
      );
    }
  }

  private async threadFailed(
    startId: string,
    reason: string,
    interrupted = false,
  ): Promise<void> {
    const row = await this.threadStarts.read(startId);
    const said = reason.slice(0, START_FAILURE_MAX_CHARS);
    if (
      row === null ||
      !(await this.threadStarts.fail(startId, new Date(), said))
    ) {
      return;
    }
    if (!row.fromPlugin) {
      await this.groups.settle(row.managerRunId, startId, {
        ended: 'failed',
        reason: said,
        ...(interrupted ? { interrupted } : {}),
      });
    }
    this.events.publishChanged([row.managerRunId], 'start');
    if (row.fromPlugin) {
      return;
    }
    await this.wakeForFailure(
      row.managerRunId,
      `start-failed:${startId}`,
      `[command center] The thread "${row.title}" could not be started: ${said}. Nothing was started; tell the user, or try again with start_thread once the cause is fixed.`,
      row.title,
    );
  }

  /** Put a started cardless thread on its manager's roster, once. */
  private async reportThread(
    row: Pick<
      CommandCenterThreadStart,
      'id' | 'managerRunId' | 'note' | 'watch'
    > & { runId: string },
  ): Promise<void> {
    await this.managers.addToRoster(
      row.managerRunId,
      [row.runId],
      'manager',
      row.note,
      row.watch,
    );
    await this.threadStarts.markReported(row.id, new Date());
  }

  /** The place `named` means: a server by its name or `machine:<id>`, or this Mac; null for no such one. */
  private placeNamed(named: string): string | null {
    if (/^(this )?mac$/.test(folded(named))) {
      return THIS_MAC_PLACE;
    }
    const found = this.links
      .places()
      .machines.filter(
        ({ location, name }) =>
          location === named.trim() || folded(name) === folded(named),
      );
    return found.length === 1 ? (found[0]?.location ?? null) : null;
  }

  private projectNamed(
    projects: readonly Project[],
    name: string,
  ): Project | null {
    const byId = projects.find((project) => project.id === name.trim());
    if (byId !== undefined) {
      return byId;
    }
    const byName = projects.filter(
      (project) => folded(project.name) === folded(name),
    );
    return byName.length === 1 ? (byName[0] ?? null) : null;
  }

  /** Put each thread a manager asked for on its roster once it has started. */
  private async reportStarted(): Promise<void> {
    try {
      const em = this.em.fork();
      for (const task of await this.taskDao.listStartedForManager(em)) {
        await this.reportOne(task);
      }
    } catch (error) {
      this.logger.warn(`manager starts not reported: ${messageOf(error)}`);
    }
  }

  private async reportOne(task: Task): Promise<void> {
    const managerRunId = task.startRequestedByRunId;
    if (
      managerRunId === null ||
      task.runId === null ||
      !(await this.board.ownsManager(managerRunId))
    ) {
      return;
    }
    const em = this.em.fork();
    // Before the claim, which clears the last trace of who asked for it.
    await this.groups.settle(managerRunId, task.id, { runId: task.runId });
    if (!(await this.taskDao.claimStartReport(task.id, managerRunId, em))) {
      return;
    }
    try {
      await this.managers.addToRoster(
        managerRunId,
        [task.runId],
        'manager',
        task.startRequestNote,
        task.startRequestWatch,
      );
    } catch (error) {
      await this.taskDao.releaseStartReport(task.id, managerRunId, em);
      throw error;
    }
  }

  /** Put every Start card still waiting back, and tell what a restart left untold. */
  private async rehydrate(): Promise<void> {
    try {
      const em = this.em.fork();
      const waiting = [
        ...(await this.taskDao.listPendingStartRequests(em)).flatMap((task) =>
          task.startRequestedByRunId === null ||
          task.startRequestedAt === null ||
          task.startRequestKind === 'analysis'
            ? []
            : [
                {
                  chatRunId: task.startRequestedByRunId,
                  request: { kind: 'card' as const, task },
                },
              ],
        ),
        ...(await this.threadStarts.listWaiting()).map((row) => ({
          chatRunId: row.managerRunId,
          request: { kind: 'thread' as const, row },
        })),
      ];
      const requests = await this.ownRequests(
        waiting,
        ({ chatRunId }) => chatRunId,
      );
      for (const chatRunId of new Set(
        requests.map((entry) => entry.chatRunId),
      )) {
        await this.groups.inLine(chatRunId, async () => {
          await this.putCardsBack(chatRunId);
          await this.regroup(
            chatRunId,
            requests.flatMap((entry) =>
              entry.chatRunId === chatRunId ? [entry.request] : [],
            ),
          );
        });
      }
      for (const row of await this.ownRequests(
        await this.threadStarts.listInterrupted(),
        ({ managerRunId }) => managerRunId,
      )) {
        await this.threadFailed(
          row.id,
          'the app stopped while it was being started',
          true,
        );
      }
      for (const row of await this.threadStarts.listUnreported()) {
        if (
          row.runId !== null &&
          (await this.board.ownsManager(row.managerRunId))
        ) {
          await this.reportThread({ ...row, runId: row.runId });
        }
      }
      await this.reportStarted();
    } catch (error) {
      this.logger.error(`Start card rehydration failed: ${messageOf(error)}`);
    }
  }

  /**
   * Requests of a build that raised one card for each: they join one group,
   * whose card takes the place of theirs. The new card is written first, so a
   * stop between the two leaves a request with a card, never with none.
   */
  private async regroup(
    chatRunId: string,
    requests: readonly LegacyRequest[],
  ): Promise<void> {
    const grouped = new Set(
      (await this.groups.listOf(chatRunId)).flatMap(({ works }) =>
        works.map(({ id }) => id),
      ),
    );
    const alone = requests.filter(
      (request) => !grouped.has(requestIdOf(request)),
    );
    if (alone.length === 0) {
      return;
    }
    const projects = new Map(
      (await this.projectDao.listAll(this.em.fork())).map((project) => [
        project.id,
        project,
      ]),
    );
    const works: StartGroupWork[] = [];
    for (const request of alone) {
      const asked = request.kind === 'card' ? request.task : request.row;
      const project = projects.get(asked.projectId);
      const requestedAt =
        request.kind === 'card'
          ? request.task.startRequestedAt!
          : request.row.requestedAt;
      works.push({
        kind: request.kind,
        id: asked.id,
        title: asked.title,
        projectId: asked.projectId,
        runsAs: await this.workerOf(project, request),
        location:
          request.kind === 'card'
            ? request.task.startRequestLocation
            : request.row.location,
        requestedAt: requestedAt.toISOString(),
        ...NOT_ENDED,
      });
    }
    await this.raise(
      await this.groups.create({
        managerRunId: chatRunId,
        turnKey: null,
        askedByUser: false,
        works,
      }),
    );
    for (const request of alone) {
      await this.chats.retireOwnedCard(
        chatRunId,
        request.kind === 'card'
          ? startCardId(request.task.id, request.task.startRequestedAt!)
          : threadStartCardId(request.row.id),
        HOST_START_THREAD_TOOL,
      );
    }
  }

  private async workerOf(
    project: Project | undefined,
    request: LegacyRequest,
  ): Promise<StartRunsAs> {
    const { agentKind, teamSlug, agentId } =
      request.kind === 'card' ? request.task : request.row;
    const named = teamSlug ?? agentId ?? agentKind;
    const worker =
      project === undefined
        ? null
        : await this.workers.find(project, {
            project: project.id,
            title: '',
            brief: '',
            watch: false,
            card: request.kind === 'card',
            ...(teamSlug !== null
              ? { team: teamSlug }
              : agentId !== null
                ? { saved_agent: agentId }
                : agentKind !== null
                  ? { agent: agentKind }
                  : {}),
          });
    return worker?.status === 'found'
      ? worker.runsAs
      : {
          kind:
            teamSlug !== null ? 'team' : agentKind !== null ? 'cli' : 'agent',
          id: named ?? 'project-default',
          name: named ?? 'Project default',
          byDefault: named === null,
          model: null,
          members: null,
          approval: null,
        };
  }

  /** The cards of the chat's groups after a restart: one that stands answers again, one never put up is put up. */
  private async putCardsBack(chatRunId: string): Promise<void> {
    for (const group of await this.groups.listOf(chatRunId)) {
      if (group.answeredAt !== null) {
        continue;
      }
      const waiting = await this.groups.waitingIn(group);
      if (waiting.length === 0) {
        continue;
      }
      const rows =
        group.cardId === null
          ? []
          : await this.itemDao.rowsByPayloadId(
              chatRunId,
              ['approval_request', 'approval_verdict', 'unanswerable'],
              [group.cardId],
              undefined,
              this.em.fork(),
            );
      if (group.cardId === null || rows.length === 0) {
        await this.raise(group);
      } else if (rows.some(({ kind }) => kind !== 'approval_request')) {
        await this.end(
          group,
          waiting,
          'failed',
          'its Start card was closed before it was answered',
        );
      } else {
        this.chats.trackOwnedCard(
          chatRunId,
          group.cardId,
          await this.cardFor(group, waiting),
          this.responderFor(chatRunId, group.id),
        );
      }
    }
  }
}
