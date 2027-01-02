import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConflictException, NotFoundException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import {
  HOST_START_THREAD_TOOL,
  HOST_THREAD_STARTS_CARD,
  type StartRunsAs,
  type StartThreadAnswer,
  type StartThreadInput,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import type { HostWakeBus } from '../../agents/services/host-wake.bus';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import type { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import type { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { UsersWordsService } from '../../agents/services/users-words.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { fakeLiveWork } from '../../tasks/__tests__/fake-live-work';
import { linkWorktree } from '../../tasks/__tests__/linked-worktree';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { TaskEventBus } from '../../tasks/services/task-events.bus';
import type { TaskRunsService } from '../../tasks/services/task-runs.service';
import { TaskWorkplaceService } from '../../tasks/services/task-workplace.service';
import type { TasksService } from '../../tasks/services/tasks.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { commandCenterDb } from '../__tests__/command-center-db';
import {
  type RosterReason,
  START_FAILURE_MAX_CHARS,
} from '../command-center.types';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { CommandCenterStartGroupDao } from '../dao/command-center-start-group.dao';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import { CommandCenterThreadStart } from '../entity/command-center-thread-start.entity';
import { CommandCenterService } from './command-center.service';
import type {
  CommandCenterChatService,
  RosterThread,
} from './command-center-chat.service';
import type { CommandCenterEventBus } from './command-center-events.bus';
import { CommandCenterStartGroupsService } from './command-center-start-groups.service';
import { CommandCenterStartsService } from './command-center-starts.service';
import type { StartWorkerService } from './start-worker.service';

const MANAGER = 'manager-1';
const AUTO_MANAGER = 'manager-auto';
const CHAT = 'chat-1';
const THREAD = 'thread-1';
const PROJECT_ID = 'project-1';

type Db = Awaited<ReturnType<typeof commandCenterDb>>;
type Responder = (allow: boolean, answer?: string) => void;
type Wake = Parameters<HostWakeBus['publish']>[0];

function taskIdOf(answer: StartThreadAnswer): string {
  if (answer.status === 'refused') {
    throw new Error(`refused: ${answer.code}`);
  }
  if (!('taskId' in answer)) {
    throw new Error('started with no card');
  }
  return answer.taskId;
}

const GRACE: StartRunsAs = {
  kind: 'agent',
  id: 'grace',
  name: 'Grace · Reviewer',
  byDefault: false,
  model: 'opus',
  members: null,
  approval: 'ask',
};

function input(over: Partial<StartThreadInput> = {}): StartThreadInput {
  return {
    project: 'Geniro',
    title: 'Billing cache',
    brief: 'Clear the cache',
    watch: false,
    card: true,
    ...over,
  };
}

describe('CommandCenterStartsService', () => {
  let db: Db;
  let taskDao: TaskDao;
  let service: CommandCenterStartsService;
  let createdIds: string[];
  let seq = 0;
  let project: Project;

  let startProjectRun: ReturnType<
    typeof vi.fn<TaskRunsService['startProjectRun']>
  >;
  let agentEvents: AgentEventBus;
  let publishChanged: ReturnType<
    typeof vi.fn<CommandCenterEventBus['publishChanged']>
  >;
  let raiseOwnedCard: ReturnType<
    typeof vi.fn<
      (
        runId: string,
        requestId: string,
        card: { toolName: string; input: unknown },
        respond: Responder,
      ) => Promise<void>
    >
  >;
  let recordOwnedCardVerdict: ReturnType<
    typeof vi.fn<ChatService['recordOwnedCardVerdict']>
  >;
  let deliverOwnedCardNote: ReturnType<
    typeof vi.fn<ChatService['deliverOwnedCardNote']>
  >;
  let retireOwnedCard: ReturnType<typeof vi.fn<ChatService['retireOwnedCard']>>;
  let findWorker: ReturnType<typeof vi.fn<StartWorkerService['find']>>;
  let groups: CommandCenterStartGroupsService;
  let approvals: ApprovalRegistry;
  /** The chats a turn runs in now. */
  let turning: Set<string>;
  let turnSettled: (runId: string) => void;
  let trackOwnedCard: ReturnType<
    typeof vi.fn<
      (
        runId: string,
        requestId: string,
        card: { toolName: string; input: unknown },
        respond: Responder,
      ) => void
    >
  >;
  let wakePublish: ReturnType<typeof vi.fn<(wake: Wake) => void>>;
  let noticeInfo: ReturnType<typeof vi.fn<RunNoticeWriter['info']>>;
  let addToRoster: ReturnType<
    typeof vi.fn<
      (
        managerRunId: string,
        threadRunIds: readonly string[],
        reason: RosterReason,
      ) => Promise<void>
    >
  >;
  let rosterThreads: ReturnType<
    typeof vi.fn<(managerRunId: string) => Promise<RosterThread[]>>
  >;
  let listAll: ReturnType<typeof vi.fn<() => Promise<Project[]>>>;
  let createTask: ReturnType<
    typeof vi.fn<(input: Partial<Task>) => Promise<Task>>
  >;
  let taskEvents: TaskEventBus;
  let placeFor: ReturnType<typeof vi.fn<TaskRunsService['placeFor']>>;
  let announceInPlace: ReturnType<
    typeof vi.fn<(task: Pick<Task, 'id' | 'projectId' | 'status'>) => void>
  >;

  type RaisedCard = {
    groupId: string;
    works: { workId: string; title: string; location?: string }[];
  };

  function raised(at = 0): {
    cardId: string;
    card: RaisedCard;
    respond: Responder;
  } {
    const [, cardId, card, respond] = raiseOwnedCard.mock.calls[at]!;
    return { cardId, card: card.input as RaisedCard, respond };
  }

  async function inTurn(
    runId: string,
    work: () => Promise<void>,
    opener: { kind: 'message' | 'system'; payload: unknown } = {
      kind: 'message',
      payload: { text: 'Do both', typedAt: new Date().toISOString() },
    },
  ): Promise<void> {
    seq += 2;
    await db.seedItem(runId, seq, new Date(), opener.kind, opener.payload, {
      role: opener.kind === 'message' ? 'user' : null,
    });
    turning.add(runId);
    await work();
    turning.delete(runId);
    await db.seedItem(runId, seq + 1, new Date(), 'turn_complete');
    turnSettled(runId);
    await groups.inLine(runId, () => Promise.resolve());
  }

  function announcedIds(): string[] {
    return announceInPlace.mock.calls.map(([task]) => task.id);
  }

  async function seedTask(extra: Partial<Task> = {}): Promise<Task> {
    const fork = db.em.fork();
    const task = Object.assign(new Task(), {
      projectId: PROJECT_ID,
      title: 'Billing cache',
      description: 'Clear the cache',
      status: 'backlog',
      number: 7,
      ...extra,
    } as Task);
    fork.persist(task);
    await fork.flush();
    return task;
  }

  async function taskOf(id: string): Promise<Task> {
    const task = await taskDao.getById(id, db.em.fork());
    if (task === null) {
      throw new Error(`task ${id} is missing`);
    }
    return task;
  }

  function startedEvent(taskId: string): void {
    taskEvents.publishTaskChanged({
      taskId,
      projectId: PROJECT_ID,
      status: 'in_progress',
    });
  }

  beforeEach(async () => {
    db = await commandCenterDb();
    await db.seedRun(MANAGER, {
      commandCenter: true,
      approval: 'ask',
      title: 'Manager',
    });
    await db.seedRun(AUTO_MANAGER, {
      commandCenter: true,
      approval: 'auto',
      title: 'Manager (auto)',
    });
    await db.seedRun(CHAT, { approval: 'ask', title: 'Ordinary chat' });
    await db.seedRun(THREAD, { title: 'Billing cache' });
    taskDao = new TaskDao(db.em);
    createdIds = [];
    project = Object.assign(new Project(), {
      id: PROJECT_ID,
      name: 'Geniro',
      folder: '/work/geniro',
      taskKey: 'GEN',
    });

    raiseOwnedCard = vi.fn(() => Promise.resolve());
    recordOwnedCardVerdict = vi.fn(() => Promise.resolve());
    deliverOwnedCardNote = vi.fn(() => Promise.resolve());
    retireOwnedCard = vi.fn(() => Promise.resolve());
    findWorker = vi.fn(() =>
      Promise.resolve({
        status: 'found' as const,
        target: { agentKind: null, teamSlug: null, agentId: 'grace' },
        runsAs: GRACE,
      }),
    );
    approvals = new ApprovalRegistry();
    turning = new Set();
    turnSettled = () => undefined;
    trackOwnedCard =
      vi.fn<
        (
          runId: string,
          requestId: string,
          card: { toolName: string; input: unknown },
          respond: Responder,
        ) => void
      >();
    wakePublish = vi.fn<(wake: Wake) => void>();
    noticeInfo = vi.fn(() => Promise.resolve(true));
    addToRoster = vi.fn(() => Promise.resolve());
    rosterThreads = vi.fn(() => Promise.resolve([]));
    listAll = vi.fn(() => Promise.resolve([project]));
    createTask = vi.fn(async (fields: Partial<Task>) => {
      const task = await seedTask(fields);
      createdIds.push(task.id);
      return task;
    });
    taskEvents = new TaskEventBus();
    announceInPlace = vi.fn();
    startProjectRun = vi.fn(() => Promise.resolve({ runId: THREAD }));
    placeFor = vi.fn(async ({ location }, { location: ofProject }) =>
      location === 'mac' ? null : (location ?? ofProject),
    );
    agentEvents = new AgentEventBus();
    publishChanged = vi.fn();

    service = makeStarts();
    service.onModuleInit();
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await db.orm.close(true);
  });

  function makeStarts(
    profiles?: ProfileIdentityService,
    worktreesRoot = '/nowhere/worktrees',
  ): CommandCenterStartsService {
    const chats = {
      raiseOwnedCard,
      recordOwnedCardVerdict,
      deliverOwnedCardNote,
      retireOwnedCard,
      trackOwnedCard,
      hasTurn: (runId: string) => turning.has(runId),
      onTurnSettled: (listener: (runId: string) => void) => {
        turnSettled = listener;
        return () => undefined;
      },
      listChats: () => Promise.resolve([]),
    } as unknown as ChatService;
    const board = new CommandCenterService(
      db.em,
      new RunDao(db.em),
      new ItemDao(db.em),
      new ThreadAnswerService(db.em, new ItemDao(db.em)),
      {} as ChatService,
      {} as TeamExecutorService,
      {} as ThreadInboxService,
      taskDao,
      new CommandCenterRosterDao(db.em),
      new CommandCenterThreadStartDao(db.em),
      profiles,
    );
    const wakes = { publish: wakePublish } as unknown as HostWakeBus;
    const events = { publishChanged } as unknown as CommandCenterEventBus;
    const workplaces = new TaskWorkplaceService(
      db.em,
      taskDao,
      {} as ProjectDao,
      new RunDao(db.em),
      fakeLiveWork().liveWork,
      { locationOf: async () => null } as unknown as TeamOverlayService,
      worktreesRoot,
    );
    groups = new CommandCenterStartGroupsService(
      db.em,
      new CommandCenterStartGroupDao(db.em),
      new CommandCenterThreadStartDao(db.em),
      new RunDao(db.em),
      new ItemDao(db.em),
      taskDao,
      { listAll } as unknown as ProjectDao,
      chats,
      {
        listRuns: () => Promise.resolve([]),
      } as unknown as TeamExecutorService,
      new ThreadAnswerService(db.em, new ItemDao(db.em)),
      board,
      wakes,
      events,
      agentEvents,
    );
    return new CommandCenterStartsService(
      db.em,
      new RunDao(db.em),
      new ItemDao(db.em),
      chats,
      wakes,
      { listAll } as unknown as ProjectDao,
      taskDao,
      { create: createTask, announceInPlace } as unknown as TasksService,
      taskEvents,
      { addToRoster, rosterThreads } as unknown as CommandCenterChatService,
      new CommandCenterThreadStartDao(db.em),
      { startProjectRun, placeFor } as unknown as TaskRunsService,
      agentEvents,
      events,
      board,
      { info: noticeInfo } as unknown as RunNoticeWriter,
      workplaces,
      devServer(),
      groups,
      { find: findWorker } as unknown as StartWorkerService,
      new UsersWordsService(db.em, new ItemDao(db.em)),
      approvals,
    );
  }

  /** The user’s one server, as main tells the daemon of it. */
  function devServer(): MachineLinks {
    const links = new MachineLinks();
    links.set({
      machines: [
        {
          id: 'dev-server',
          name: 'Dev server',
          geniroId: 'geniro-dev-server',
          state: 'ready',
          silentSince: null,
          port: 1,
          session: 'session',
        },
      ],
    });
    return links;
  }

  describe("start from a project's own chat", () => {
    beforeEach(async () => {
      await db.seedRun('project-chat', {
        editsProjectId: PROJECT_ID,
        approval: 'ask',
      });
      await db.seedRun('other-chat', {
        editsProjectId: 'another',
        approval: 'ask',
      });
    });

    it('puts a Start card in that chat for its own project, watching nothing', async () => {
      const answer = await service.start('project-chat', {
        ...input(),
        card: false,
        watch: true,
      });

      expect(answer).toMatchObject({ status: 'asked' });
      expect(raiseOwnedCard).toHaveBeenCalledTimes(1);
      const [row] = await new CommandCenterThreadStartDao(db.em).listWaiting();
      expect(row).toMatchObject({
        managerRunId: 'project-chat',
        watch: false,
      });
    });

    it('refuses a start in another project, filing nothing', async () => {
      await expect(service.start('other-chat', input())).resolves.toMatchObject(
        { status: 'refused', code: 'OTHER_PROJECT' },
      );
      expect(createTask).not.toHaveBeenCalled();
      expect(raiseOwnedCard).not.toHaveBeenCalled();
    });
  });

  it('queues no thread from a plugin’s item whose answer could not be kept, and wakes nobody for it', async () => {
    const asked = {
      managerRunId: MANAGER,
      projectId: PROJECT_ID,
      title: 'Reply',
      brief: 'Reply to Ann',
    };
    const starts = new CommandCenterThreadStartDao(db.em);

    await expect(
      service.startFromPlugin(asked, () => Promise.reject(new Error('locked'))),
    ).rejects.toThrow('locked');
    expect(await starts.listWaiting()).toEqual([]);
    expect(publishChanged).not.toHaveBeenCalled();

    let kept: string | null = null;
    await service.startFromPlugin(asked, async (startId) => {
      kept = startId;
    });
    expect(await starts.read(kept!)).toMatchObject({ fromPlugin: true });
    expect(publishChanged).toHaveBeenCalledTimes(1);
  });

  describe('start on a place the user said', () => {
    it.each<[string, string]>([
      ['dev SERVER', 'machine:dev-server'],
      ['machine:dev-server', 'machine:dev-server'],
      ['This Mac', 'mac'],
    ])('files the card with %s as where it works', async (runsOn, location) => {
      const answer = await service.start(MANAGER, input({ runs_on: runsOn }));

      expect((await taskOf(taskIdOf(answer))).location).toBe(location);
    });

    it('starts a thread with no card there too', async () => {
      const answer = await service.start(
        AUTO_MANAGER,
        input({ card: false, runs_on: 'Dev server', agent: 'claude' }),
      );

      await service.startThreadRun((answer as { startId: string }).startId, {});

      expect(startProjectRun).toHaveBeenCalledWith(
        expect.objectContaining({ location: 'machine:dev-server' }),
      );
    });

    it('says it for each thread on the one Start card, and in the rows once started', async () => {
      project.location = 'machine:dev-server';
      await inTurn(MANAGER, async () => {
        await service.start(MANAGER, input({ runs_on: 'Dev server' }));
        await service.start(MANAGER, input({ card: false }));
        await service.start(
          MANAGER,
          input({ card: false, runs_on: 'this mac' }),
        );
      });

      const { card, respond } = raised();
      const asked = [
        expect.objectContaining({ location: 'machine:dev-server' }),
        expect.objectContaining({ location: 'machine:dev-server' }),
        expect.not.objectContaining({ location: expect.anything() }),
      ];
      expect(card.works).toEqual(asked);
      respond(true);
      await vi.waitFor(async () =>
        expect(
          (await groups.wireOf(card.groupId)).works.map(
            ({ state, location }) => [state, location],
          ),
        ).toEqual([
          ['starting', 'machine:dev-server'],
          ['starting', 'machine:dev-server'],
          ['starting', null],
        ]),
      );
    });

    describe('though the project moves while the card stands', () => {
      const A = 'machine:dev-server';
      const B = 'machine:other';

      it.each([
        ['a server', A, B],
        ['a server the project has left for this Mac', A, null],
        ['this Mac', null, B],
      ])('starts on %s, as the card said', async (_, said, moved) => {
        project.location = said;
        const answer = await service.start(MANAGER, input({ card: false }));
        const { card, respond } = raised();
        expect(card.works[0]?.location ?? null).toBe(said);

        project.location = moved;
        respond(true);
        await vi.waitFor(async () =>
          expect((await groups.wireOf(card.groupId)).works).toMatchObject([
            { state: 'starting', location: said },
          ]),
        );
        const { startId } = answer as { startId: string };
        startProjectRun.mockRejectedValueOnce(new Error('no answer'));
        await expect(service.startThreadRun(startId, {})).rejects.toThrow();
        await service.startThreadRun(startId, {});

        expect(
          startProjectRun.mock.calls.map(([{ location }]) => location),
        ).toEqual([said ?? 'mac', said ?? 'mac']);
      });

      it('has a board card’s start prepared for the place its Start card said', async () => {
        project.location = A;
        const moves = taskIdOf(await service.start(MANAGER, input()));
        raised().respond(true);
        project.location = null;

        await vi.waitFor(async () =>
          expect(await service.approvedStarts()).toMatchObject([
            { taskId: moves, elsewhere: true },
          ]),
        );
        expect(await taskOf(moves)).toMatchObject({
          location: null,
          startRequestLocation: A,
        });
      });
    });

    it('files nothing for a place nothing is called', async () => {
      const answer = await service.start(
        MANAGER,
        input({ runs_on: 'build box' }),
      );

      expect(answer).toMatchObject({
        status: 'refused',
        code: 'PLACE_NOT_FOUND',
        reason: expect.stringContaining('"Dev server"'),
      });
      expect(createTask).not.toHaveBeenCalled();
    });
  });

  describe('start', () => {
    it('starts an auto-approved card at once, with no Start card to answer', async () => {
      const answer = await service.start(AUTO_MANAGER, input());
      const taskId = taskIdOf(answer);

      expect(answer).toMatchObject({
        status: 'starting',
        taskId,
        identifier: 'GEN-7',
        runsAs: GRACE,
      });
      expect(raiseOwnedCard).not.toHaveBeenCalled();
      const task = await taskOf(taskId);
      expect(task.startApprovedAt).not.toBeNull();
      expect(task.startRequestedByRunId).toBe(AUTO_MANAGER);
      expect(announcedIds()).toEqual([taskId]);
    });

    it('keeps the manager’s note for the thread until the start is reported, then puts it on the roster', async () => {
      rosterThreads.mockResolvedValue([]);
      const answer = await service.start(
        AUTO_MANAGER,
        input({ note: '  watch billing  ' }),
      );
      const taskId = taskIdOf(answer);
      expect((await taskOf(taskId)).startRequestNote).toBe('watch billing');
      await taskDao.settleStartRequest(taskId);
      await taskDao.updateById(taskId, { runId: THREAD });

      startedEvent(taskId);

      await vi.waitFor(() =>
        expect(addToRoster).toHaveBeenCalledWith(
          AUTO_MANAGER,
          [THREAD],
          'manager',
          'watch billing',
          false,
        ),
      );
    });

    it('keeps the manager’s watch for the thread until the start is reported, then puts it on the roster watched', async () => {
      rosterThreads.mockResolvedValue([]);
      const answer = await service.start(AUTO_MANAGER, input({ watch: true }));
      const taskId = taskIdOf(answer);
      expect((await taskOf(taskId)).startRequestWatch).toBe(true);
      await taskDao.settleStartRequest(taskId);
      await taskDao.updateById(taskId, { runId: THREAD });

      startedEvent(taskId);

      await vi.waitFor(() =>
        expect(addToRoster).toHaveBeenCalledWith(
          AUTO_MANAGER,
          [THREAD],
          'manager',
          null,
          true,
        ),
      );
    });

    it('puts the Start card to the user in ask mode and leaves the card unapproved', async () => {
      const answer = await service.start(MANAGER, input());
      const taskId = taskIdOf(answer);

      expect(answer).toMatchObject({ status: 'asked', identifier: 'GEN-7' });
      expect(raiseOwnedCard).toHaveBeenCalledExactlyOnceWith(
        MANAGER,
        expect.any(String),
        {
          toolName: HOST_THREAD_STARTS_CARD,
          input: {
            groupId: expect.any(String),
            works: [
              {
                workId: taskId,
                title: 'Billing cache',
                project: 'Geniro',
                brief: 'Clear the cache',
                runsAs: GRACE,
                identifier: 'GEN-7',
              },
            ],
          },
        },
        expect.any(Function),
      );
      const task = await taskOf(taskId);
      expect(task.startApprovedAt).toBeNull();
      expect(task.startRequestedByRunId).toBe(MANAGER);
      expect(task.agentId).toBe('grace');
      expect(task.status).toBe('backlog');
    });

    it('files the card where no autopilot takes it before the user agreed to the start', async () => {
      Object.assign(project, {
        autopilotEnabled: true,
        autopilotIntakeStatus: 'backlog',
      });

      const answer = await service.start(MANAGER, input());

      expect((await taskOf(taskIdOf(answer))).status).toBe('todo');
    });

    it('leaves a card that names nobody to its project’s own worker', async () => {
      findWorker.mockResolvedValueOnce({
        status: 'found',
        target: { agentKind: null, teamSlug: null, agentId: 'grace' },
        runsAs: { ...GRACE, byDefault: true },
      });

      const taskId = taskIdOf(await service.start(MANAGER, input()));

      expect((await taskOf(taskId)).agentId).toBeNull();
    });

    it('refuses a worker nobody answers to with its reason, writing and showing nothing', async () => {
      const refusal = {
        status: 'refused' as const,
        code: 'UNKNOWN_AGENT',
        reason: 'there is no saved agent',
      };
      findWorker.mockResolvedValueOnce(refusal);

      expect(
        await service.start(MANAGER, input({ saved_agent: 'Nobody' })),
      ).toEqual(refusal);

      expect(createTask).not.toHaveBeenCalled();
      expect(raiseOwnedCard).not.toHaveBeenCalled();
      expect(await groups.listOf(MANAGER)).toEqual([]);
    });

    it('treats an autoReview manager as attended: it puts the Start card to the user', async () => {
      await db.seedRun('manager-review', {
        commandCenter: true,
        approval: 'autoReview',
        title: 'Manager (auto review)',
      });
      const answer = await service.start('manager-review', input());
      const taskId = taskIdOf(answer);

      expect(answer).toMatchObject({ status: 'asked', taskId });
      expect(raiseOwnedCard).toHaveBeenCalledTimes(1);
      expect((await taskOf(taskId)).startApprovedAt).toBeNull();
    });

    it('refuses CARD_NOT_SHOWN and clears the request when the Start card cannot be shown', async () => {
      raiseOwnedCard.mockRejectedValueOnce(new Error('no window'));

      const answer = await service.start(MANAGER, input());

      expect(answer).toMatchObject({
        status: 'refused',
        code: 'CARD_NOT_SHOWN',
        failure: 'internal',
      });
      const task = await taskOf(createdIds[0]!);
      expect(task.startRequestedAt).toBeNull();
      expect(task.startRequestedByRunId).toBeNull();
      expect(task.status).toBe('backlog');
    });

    it('refuses a run that is not the command center manager, and files no card', async () => {
      expect(await service.start(CHAT, input())).toEqual({
        status: 'refused',
        code: 'NOT_MANAGER',
        reason: expect.any(String),
      });
      expect(await service.start('missing-run', input())).toEqual({
        status: 'refused',
        code: 'NOT_MANAGER',
        reason: expect.any(String),
      });
      expect(createTask).not.toHaveBeenCalled();
    });

    it('refuses an unknown project, and a name that two projects share', async () => {
      expect(
        await service.start(MANAGER, input({ project: 'Nowhere' })),
      ).toEqual({
        status: 'refused',
        code: 'PROJECT_NOT_FOUND',
        reason: expect.stringContaining('Nowhere'),
      });

      listAll.mockResolvedValueOnce([
        project,
        Object.assign(new Project(), {
          id: 'project-2',
          name: ' geniro ',
          folder: '/work/other',
          taskKey: 'OTH',
        }),
      ]);
      expect(
        await service.start(MANAGER, input({ project: 'GENIRO' })),
      ).toEqual({
        status: 'refused',
        code: 'PROJECT_NOT_FOUND',
        reason: expect.stringContaining('GENIRO'),
      });
      expect(createTask).not.toHaveBeenCalled();
    });
  });

  describe("the user's verdict on the Start card", () => {
    it('approves the start and starts no turn, since the next one is told', async () => {
      const taskId = taskIdOf(await service.start(MANAGER, input()));

      raised().respond(true);

      await vi.waitFor(() =>
        expect(recordOwnedCardVerdict).toHaveBeenCalledWith(
          MANAGER,
          raised().cardId,
          true,
          {},
        ),
      );
      expect((await taskOf(taskId)).startApprovedAt).not.toBeNull();
      expect(deliverOwnedCardNote).not.toHaveBeenCalled();
      expect(wakePublish).not.toHaveBeenCalled();
      expect(
        await groups.turnNote(MANAGER, { openedBy: 90, retryOf: null }),
      ).toContain('approved, starting now');
      expect(
        await groups.turnNote(MANAGER, { openedBy: 91, retryOf: null }),
      ).toBeNull();
    });

    it('sends a note typed on the card as the user’s own words alone', async () => {
      await service.start(MANAGER, input());

      raised().respond(true, ' go ahead ');

      await vi.waitFor(() =>
        expect(deliverOwnedCardNote).toHaveBeenCalledExactlyOnceWith(
          MANAGER,
          raised().cardId,
          true,
          'go ahead',
        ),
      );
      expect(recordOwnedCardVerdict).not.toHaveBeenCalled();
    });

    it('clears the request, its watch and the requester, and leaves the card in backlog, when declined', async () => {
      const taskId = taskIdOf(
        await service.start(MANAGER, input({ watch: true })),
      );

      raised().respond(false);

      await vi.waitFor(() =>
        expect(recordOwnedCardVerdict).toHaveBeenCalledWith(
          MANAGER,
          raised().cardId,
          false,
          {},
        ),
      );
      const task = await taskOf(taskId);
      expect(task.startRequestedAt).toBeNull();
      expect(task.startRequestedByRunId).toBeNull();
      expect(task.startApprovedAt).toBeNull();
      expect(task.startRequestWatch).toBe(false);
      expect(task.status).toBe('backlog');
      expect(
        await groups.turnNote(MANAGER, { openedBy: 90, retryOf: null }),
      ).toContain('the user chose not to start it');
    });
  });

  describe('several starts of one turn', () => {
    async function askThree(): Promise<string[]> {
      await inTurn(MANAGER, async () => {
        await Promise.all(
          ['One', 'Two', 'Three'].map((title, at) =>
            service.start(MANAGER, input({ title, card: at === 2 })),
          ),
        );
        expect(raiseOwnedCard).not.toHaveBeenCalled();
      });
      return raised().card.works.map(({ workId }) => workId);
    }

    async function statesOf(groupId: string): Promise<string[]> {
      return (await groups.wireOf(groupId)).works.map(({ state }) => state);
    }

    it('puts one card for all of them, once the turn has ended', async () => {
      await askThree();

      expect(raiseOwnedCard).toHaveBeenCalledTimes(1);
      expect(
        raised()
          .card.works.map(({ title }) => title)
          .sort(),
      ).toEqual(['One', 'Three', 'Two']);
    });

    it('starts all but the one taken off the card', async () => {
      const [first] = await askThree();
      const { groupId } = raised().card;

      await service.declineOne(groupId, first!);
      raised().respond(true);

      await vi.waitFor(async () =>
        expect(await statesOf(groupId)).toEqual([
          'declined',
          'starting',
          'starting',
        ]),
      );
      expect(await service.approvedStarts()).toHaveLength(2);
    });

    it('leaves a thread either started or not when Start and its cross are pressed at once', async () => {
      const [first] = await askThree();
      const { groupId } = raised().card;

      raised().respond(true);
      await expect(service.declineOne(groupId, first!)).rejects.toMatchObject({
        errorCode: 'START_ANSWERED',
      });

      expect(await statesOf(groupId)).toEqual([
        'starting',
        'starting',
        'starting',
      ]);
    });

    it('closes the card as Not now when the last thread is taken off it', async () => {
      const works = await askThree();
      const { groupId } = raised().card;
      approvals.track({
        runId: MANAGER,
        memberId: 'main',
        requestId: raised().cardId,
        toolName: HOST_THREAD_STARTS_CARD,
        input: {},
        question: false,
        origin: 'geniro',
        respond: (allow, answer) => {
          raised().respond(allow, answer);
          return true;
        },
      });

      for (const workId of works) {
        await service.declineOne(groupId, workId);
      }

      expect(await statesOf(groupId)).toEqual([
        'declined',
        'declined',
        'declined',
      ]);
      await vi.waitFor(() =>
        expect(recordOwnedCardVerdict).toHaveBeenCalledExactlyOnceWith(
          MANAGER,
          raised().cardId,
          false,
          {},
        ),
      );
    });

    it('asks even in auto when the turn reports on finished threads, so no report starts the next', async () => {
      await inTurn(
        AUTO_MANAGER,
        async () => {
          expect(
            await service.start(AUTO_MANAGER, input({ card: false })),
          ).toMatchObject({ status: 'asked' });
        },
        {
          kind: 'system',
          payload: { woke: true, startGroups: ['earlier'] },
        },
      );

      expect(raiseOwnedCard).toHaveBeenCalledTimes(1);
      expect(await service.approvedStarts()).toEqual([]);
    });

    it.each([
      {
        opener: { kind: 'system' as const, payload: { woke: true } },
        status: 'asked',
      },
      {
        opener: {
          kind: 'message' as const,
          payload: { text: 'Go on', typedAt: new Date().toISOString() },
        },
        status: 'starting',
      },
    ])(
      'answers $status in auto when a $opener.kind row opened the turn the reports went to',
      async ({ opener, status }) => {
        const earlier = await groups.create({
          managerRunId: AUTO_MANAGER,
          turnKey: null,
          askedByUser: true,
          works: [],
        });
        await inTurn(
          AUTO_MANAGER,
          async () => {
            await groups.save(earlier, { toldSeq: seq });
            expect(
              await service.start(AUTO_MANAGER, input({ card: false })),
            ).toMatchObject({ status });
          },
          opener,
        );
      },
    );
  });

  describe('the boot re-read of waiting Start cards', () => {
    it('puts one card for the waiting starts of a build that had one for each, then takes those down', async () => {
      const requestedAt = new Date(1_700_000_000_000);
      const task = await seedTask({
        startRequestedAt: requestedAt,
        startRequestedByRunId: MANAGER,
      });
      const row = await new CommandCenterThreadStartDao(db.em).create({
        managerRunId: MANAGER,
        projectId: PROJECT_ID,
        title: 'Alone',
        brief: 'Do it',
        agentKind: null,
        agentId: null,
        teamSlug: null,
        note: null,
        watch: false,
        requestedAt: new Date(),
        approvedAt: null,
      });

      service.onApplicationBootstrap();

      await vi.waitFor(() => expect(retireOwnedCard).toHaveBeenCalledTimes(2));
      expect(raiseOwnedCard).toHaveBeenCalledTimes(1);
      expect(
        raised()
          .card.works.map(({ workId }) => workId)
          .sort(),
      ).toEqual([task.id, row.id].sort());
      expect(raiseOwnedCard.mock.invocationCallOrder[0]).toBeLessThan(
        retireOwnedCard.mock.invocationCallOrder[0]!,
      );
      expect(retireOwnedCard).toHaveBeenCalledWith(
        MANAGER,
        `command-center-start:${task.id}:${requestedAt.getTime()}`,
        HOST_START_THREAD_TOOL,
      );
    });

    it('answers a card that stood through the restart, and names it to the sweep that closes the stopped turn’s cards', async () => {
      await service.start(MANAGER, input({ card: false }));
      const { cardId, card } = raised();
      await db.seedItem(
        MANAGER,
        1,
        new Date(),
        'approval_request',
        {
          id: cardId,
        },
        { payloadId: cardId },
      );
      expect(await groups.standingCardIds(MANAGER)).toEqual([cardId]);

      const next = makeStarts();
      next.onApplicationBootstrap();

      await vi.waitFor(() => expect(trackOwnedCard).toHaveBeenCalledTimes(1));
      expect(trackOwnedCard.mock.calls[0]![1]).toBe(cardId);
      trackOwnedCard.mock.calls[0]![3](true);
      await vi.waitFor(async () =>
        expect((await groups.wireOf(card.groupId)).works[0]!.state).toBe(
          'starting',
        ),
      );
      expect(raiseOwnedCard).toHaveBeenCalledTimes(1);
    });
  });

  describe('a manager chat copied from another profile', () => {
    it('tracks none of its Start cards at boot and writes nothing about them', async () => {
      const owning = makeStarts(profileOwning('own', new RunDao(db.em)));
      const requestedAt = new Date(1_700_000_000_000);
      const answered = await seedTask({
        startRequestedAt: requestedAt,
        startRequestedByRunId: MANAGER,
      });
      await db.seedItem(MANAGER, 1, new Date(), 'approval_verdict', {
        id: `command-center-start:${answered.id}:${requestedAt.getTime()}`,
      });
      const waiting = await seedTask({
        startRequestedAt: requestedAt,
        startRequestedByRunId: MANAGER,
      });

      await (owning as unknown as { rehydrate(): Promise<void> }).rehydrate();

      expect(trackOwnedCard).not.toHaveBeenCalled();
      expect(announcedIds()).toEqual([]);
      expect((await taskOf(answered.id)).startRequestedByRunId).toBe(MANAGER);
      expect((await taskOf(waiting.id)).startRequestedByRunId).toBe(MANAGER);
    });
  });

  describe('approvedStarts', () => {
    it('lists only approved starts not yet started, each with its folder, and drops one whose project is gone', async () => {
      const queued = await seedTask({
        title: 'First',
        startRequestedAt: new Date(1000),
        startRequestedByRunId: MANAGER,
        startApprovedAt: new Date(1000),
      });
      const withFolder = await seedTask({
        title: 'Second',
        folder: '/work/custom',
        createWorktree: false,
        startRequestedAt: new Date(2000),
        startRequestedByRunId: MANAGER,
        startApprovedAt: new Date(2000),
      });
      await seedTask({
        title: 'Waiting for the user',
        startRequestedAt: new Date(3000),
        startRequestedByRunId: MANAGER,
      });
      const started = await seedTask({
        title: 'Started',
        startRequestedAt: new Date(4000),
        startRequestedByRunId: MANAGER,
        startApprovedAt: new Date(4000),
      });
      await taskDao.settleStartRequest(started.id);
      await seedTask({
        title: 'Orphan',
        projectId: 'project-gone',
        startRequestedAt: new Date(5000),
        startRequestedByRunId: MANAGER,
        startApprovedAt: new Date(5000),
      });

      expect(await service.approvedStarts()).toEqual([
        {
          kind: 'card',
          taskId: queued.id,
          projectId: PROJECT_ID,
          title: 'First',
          status: 'backlog',
          folder: '/work/geniro',
          checkout: false,
          elsewhere: false,
          startedBy: 'manager',
        },
        {
          kind: 'card',
          taskId: withFolder.id,
          projectId: PROJECT_ID,
          title: 'Second',
          status: 'backlog',
          folder: '/work/custom',
          checkout: true,
          elsewhere: false,
          startedBy: 'manager',
        },
      ]);
    });
  });

  it('marks a card whose folder is in no git repository as working in that folder', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'geniro-plain-'));
    await seedTask({
      title: 'Notes',
      folder: plain,
      startRequestedAt: new Date(1000),
      startRequestedByRunId: MANAGER,
      startApprovedAt: new Date(1000),
    });

    expect(await service.approvedStarts()).toMatchObject([
      { folder: plain, checkout: true },
    ]);
  });

  it('starts a begun card from the repository its copy is in, once the project has another folder', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-begun-')));
    const before = join(root, 'before');
    const task = await seedTask({
      startRequestedAt: new Date(1000),
      startRequestedByRunId: MANAGER,
      startApprovedAt: new Date(1000),
    });
    const worktreesRoot = join(root, 'worktrees');
    await taskDao.updateById(task.id, {
      worktreePath: linkWorktree(before, join(worktreesRoot, task.id)),
    });

    expect(
      await makeStarts(undefined, worktreesRoot).approvedStarts(),
    ).toMatchObject([{ folder: before, checkout: false }]);
  });

  describe('failed', () => {
    it('clears the request, keeps the reason cut to the limit, and leaves the manager asleep', async () => {
      const taskId = taskIdOf(await service.start(AUTO_MANAGER, input()));
      const reason = 'x'.repeat(START_FAILURE_MAX_CHARS + 50);

      await service.failed(taskId, reason);

      expect(wakePublish).not.toHaveBeenCalled();
      const [group] = await groups.listOf(AUTO_MANAGER);
      expect((await groups.wireOf(group!.id)).works).toMatchObject([
        { state: 'failed', reason: 'x'.repeat(START_FAILURE_MAX_CHARS) },
      ]);
      const after = await taskOf(taskId);
      expect(after.startRequestedAt).toBeNull();
      expect(after.startRequestedByRunId).toBeNull();
    });

    it('wakes a project’s own chat, which has no row to read it in its next turn', async () => {
      await db.seedRun('project-chat', {
        editsProjectId: PROJECT_ID,
        approval: 'auto',
      });
      const taskId = taskIdOf(await service.start('project-chat', input()));

      await service.failed(taskId, 'no such folder');

      expect(wakePublish).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          owner: expect.objectContaining({ runId: 'project-chat' }),
          prompt: expect.stringContaining('no such folder'),
        }),
      );
    });

    it('writes why into the manager chat for a start of a build before groups', async () => {
      const task = await seedTask({
        startRequestedAt: new Date(),
        startRequestedByRunId: MANAGER,
        startApprovedAt: new Date(),
      });
      const reason = 'Project “Web” can’t be read.\nYAML parse error: x';

      await service.failed(task.id, reason);

      expect(noticeInfo).toHaveBeenCalledExactlyOnceWith(
        MANAGER,
        'Could not start "Billing cache": Project “Web” can’t be read.',
        {
          startFailed: { taskId: task.id, title: 'Billing cache', reason },
        },
      );
      expect((await taskOf(task.id)).startRequestedAt).toBeNull();
    });

    it('tells no one about a card that no manager is waiting on', async () => {
      const task = await seedTask({});

      await service.failed(task.id, 'boom');

      expect(noticeInfo).not.toHaveBeenCalled();
      expect(wakePublish).not.toHaveBeenCalled();
    });
  });

  describe('the report of a started thread', () => {
    it('puts the thread on the manager roster without waking the manager', async () => {
      const task = await seedTask({
        startRequestedAt: null,
        startRequestedByRunId: MANAGER,
        runId: THREAD,
      });

      startedEvent(task.id);

      await vi.waitFor(() =>
        expect(addToRoster).toHaveBeenCalledWith(
          MANAGER,
          [THREAD],
          'manager',
          null,
          false,
        ),
      );
      expect(wakePublish).not.toHaveBeenCalled();
      expect((await taskOf(task.id)).startRequestedByRunId).toBeNull();
    });

    it('tells the manager once when two reports of the same start race', async () => {
      await seedTask({
        startRequestedAt: null,
        startRequestedByRunId: MANAGER,
        runId: THREAD,
      });
      const reports = service as unknown as { reportStarted(): Promise<void> };

      await Promise.all([reports.reportStarted(), reports.reportStarted()]);

      expect(addToRoster).toHaveBeenCalledTimes(1);
    });

    it('gives the report back when telling the manager fails, so the next report tells it', async () => {
      const task = await seedTask({
        startRequestedAt: null,
        startRequestedByRunId: MANAGER,
        runId: THREAD,
      });
      addToRoster.mockRejectedValueOnce(new Error('roster locked'));

      startedEvent(task.id);

      await vi.waitFor(() => expect(addToRoster).toHaveBeenCalledTimes(1));
      await vi.waitFor(async () =>
        expect((await taskOf(task.id)).startRequestedByRunId).toBe(MANAGER),
      );

      startedEvent(task.id);

      await vi.waitFor(() => expect(addToRoster).toHaveBeenCalledTimes(2));
      await vi.waitFor(async () =>
        expect((await taskOf(task.id)).startRequestedByRunId).toBeNull(),
      );
      expect(wakePublish).not.toHaveBeenCalled();
    });
  });

  describe('a start a system analysis asked for', () => {
    const ANALYSIS_RUN = 'analysis-1';

    it('lists it among the approved starts as the user’s, and a manager’s as the manager’s', async () => {
      const manager = await seedTask({
        number: 8,
        startRequestedAt: new Date(),
        startRequestedByRunId: MANAGER,
        startApprovedAt: new Date(),
        startRequestKind: 'manager',
      });
      const analysis = await seedTask({
        number: 9,
        startRequestedAt: new Date(),
        startRequestedByRunId: ANALYSIS_RUN,
        startApprovedAt: new Date(),
        startRequestKind: 'analysis',
      });

      const starts = await service.approvedStarts();

      expect(starts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ taskId: manager.id, startedBy: 'manager' }),
          expect.objectContaining({ taskId: analysis.id, startedBy: 'user' }),
        ]),
      );
    });

    it('never adds the started card to a manager roster, nor tells a manager of it', async () => {
      const task = await seedTask({
        startRequestedAt: null,
        startRequestedByRunId: ANALYSIS_RUN,
        startRequestKind: 'analysis',
        runId: THREAD,
      });
      const reports = service as unknown as { reportStarted(): Promise<void> };

      await reports.reportStarted();

      expect(addToRoster).not.toHaveBeenCalled();
      expect(wakePublish).not.toHaveBeenCalled();
      expect((await taskOf(task.id)).startRequestedByRunId).toBe(ANALYSIS_RUN);
    });

    it('publishes its failure for the analysis to report, and wakes no manager', async () => {
      const task = await seedTask({
        startRequestedAt: new Date(),
        startRequestedByRunId: ANALYSIS_RUN,
        startApprovedAt: new Date(),
        startRequestKind: 'analysis',
      });
      const failures: unknown[] = [];
      const subscription = taskEvents
        .startFailures()
        .subscribe((failure) => failures.push(failure));

      await service.failed(task.id, 'no agent on the project');
      subscription.unsubscribe();

      expect(failures).toEqual([
        {
          taskId: task.id,
          byRunId: ANALYSIS_RUN,
          title: 'Billing cache',
          reason: 'no agent on the project',
        },
      ]);
      expect(noticeInfo).not.toHaveBeenCalled();
      expect(wakePublish).not.toHaveBeenCalled();
      expect((await taskOf(task.id)).startRequestedByRunId).toBeNull();
    });
  });

  describe('a start with no card', () => {
    type ThreadRequest = Parameters<CommandCenterThreadStartDao['create']>[0];

    const RUN_SETTINGS = {
      startSha: 'abc123',
      startDirty: false,
      customInstructions: 'Be brief.',
      replyLanguage: 'en',
    };

    const threads = () => new CommandCenterThreadStartDao(db.em);

    function requestOf(over: Partial<ThreadRequest> = {}): ThreadRequest {
      return {
        managerRunId: MANAGER,
        projectId: PROJECT_ID,
        title: 'Billing cache',
        brief: 'Clear the cache',
        agentKind: null,
        agentId: null,
        teamSlug: null,
        note: null,
        watch: false,
        requestedAt: new Date(),
        approvedAt: null,
        ...over,
      };
    }

    function seedRequest(over: Partial<ThreadRequest> = {}) {
      return threads().create(requestOf(over));
    }

    describe('start', () => {
      it('writes the request with the worker found, and files no task', async () => {
        const answer = await service.start(MANAGER, input({ card: false }));
        const [row] = await threads().listWaiting(MANAGER);

        expect(answer).toMatchObject({ status: 'asked', startId: row!.id });
        expect(row).toMatchObject({
          title: 'Billing cache',
          brief: 'Clear the cache',
          projectId: PROJECT_ID,
          agentId: 'grace',
          approvedAt: null,
        });
        expect(createTask).not.toHaveBeenCalled();
        expect(raised().card.works).toMatchObject([{ workId: row!.id }]);
      });

      it('approves the request at once in auto mode, with no Start card', async () => {
        const answer = await service.start(
          AUTO_MANAGER,
          input({ card: false }),
        );
        const [row] = await threads().listApproved();

        expect(answer).toMatchObject({ status: 'starting', startId: row!.id });
        expect(row).toMatchObject({
          managerRunId: AUTO_MANAGER,
          approvedAt: expect.any(Date),
        });
        expect(raiseOwnedCard).not.toHaveBeenCalled();
        expect(createTask).not.toHaveBeenCalled();
      });

      it('marks the request failed and refuses CARD_NOT_SHOWN when its Start card cannot be shown', async () => {
        raiseOwnedCard.mockRejectedValueOnce(new Error('no window'));

        const answer = await service.start(MANAGER, input({ card: false }));
        const [row] = await db.em
          .fork()
          .find(CommandCenterThreadStart, { managerRunId: MANAGER });

        expect(answer).toEqual({
          status: 'refused',
          code: 'CARD_NOT_SHOWN',
          reason: expect.any(String),
          failure: 'internal',
        });
        expect(row).toMatchObject({
          runId: null,
          failedAt: expect.any(Date),
          failure: expect.stringContaining('could not be shown'),
        });
        expect(createTask).not.toHaveBeenCalled();
      });
    });

    describe('approvedStarts', () => {
      it('lists an approved request not yet claimed beside card starts, and drops one whose project is gone', async () => {
        const queued = await seedRequest({
          title: 'Queued thread',
          approvedAt: new Date(),
        });
        await seedRequest({ title: 'Waiting thread' });
        await seedRequest({
          title: 'Gone project',
          projectId: 'project-gone',
          approvedAt: new Date(),
        });
        const claimed = await seedRequest({
          title: 'Claimed thread',
          approvedAt: new Date(),
        });
        await threads().claim(claimed.id, new Date());
        const card = await seedTask({
          title: 'Card start',
          startRequestedAt: new Date(),
          startRequestedByRunId: MANAGER,
          startApprovedAt: new Date(),
        });

        const starts = await service.approvedStarts();

        expect(starts).toHaveLength(2);
        expect(starts).toEqual(
          expect.arrayContaining([
            {
              kind: 'card',
              taskId: card.id,
              projectId: PROJECT_ID,
              title: 'Card start',
              status: 'backlog',
              folder: '/work/geniro',
              checkout: false,
              elsewhere: false,
              startedBy: 'manager',
            },
            {
              kind: 'thread',
              startId: queued.id,
              projectId: PROJECT_ID,
              title: 'Queued thread',
              folder: '/work/geniro',
              startedBy: 'manager',
            },
          ]),
        );
      });

      it('leaves out every start a manager chat copied from another profile asked for, so none is started here', async () => {
        await db.seedRun('manager-own', { profileId: 'own' });
        await seedRequest({ title: 'Copied thread', approvedAt: new Date() });
        await seedTask({
          title: 'Copied card',
          startRequestedAt: new Date(),
          startRequestedByRunId: MANAGER,
          startApprovedAt: new Date(),
        });
        const own = await seedTask({
          title: 'Own card',
          startRequestedAt: new Date(),
          startRequestedByRunId: 'manager-own',
          startApprovedAt: new Date(),
        });

        const starts = await makeStarts(
          profileOwning('own', new RunDao(db.em)),
        ).approvedStarts();

        expect(starts).toEqual([
          expect.objectContaining({ kind: 'card', taskId: own.id }),
        ]);
      });
    });

    describe('startThreadRun', () => {
      it('starts the thread in the project, rosters it with its note and watch, and tells the manager once', async () => {
        const row = await seedRequest({
          agentKind: 'claude',
          note: 'watch billing',
          watch: true,
          approvedAt: new Date(),
        });

        const state = await service.startThreadRun(row.id, RUN_SETTINGS);

        expect(startProjectRun).toHaveBeenCalledTimes(1);
        expect(startProjectRun).toHaveBeenCalledWith({
          ...RUN_SETTINGS,
          projectId: PROJECT_ID,
          title: 'Billing cache',
          prompt: 'Clear the cache',
          target: { agentKind: 'claude', agentId: null, teamSlug: null },
          location: 'mac',
          runId: row.id,
          startedBy: 'manager',
        });
        expect(state).toEqual({
          startId: row.id,
          state: 'started',
          runId: THREAD,
          failure: null,
        });
        expect(addToRoster).toHaveBeenCalledWith(
          MANAGER,
          [THREAD],
          'manager',
          'watch billing',
          true,
        );
        expect(addToRoster).toHaveBeenCalledTimes(1);
        expect(await threads().read(row.id)).toMatchObject({
          runId: THREAD,
          reportedAt: expect.any(Date),
        });
      });

      it('refuses a second start of the same request as START_TAKEN', async () => {
        const row = await seedRequest({ approvedAt: new Date() });
        await service.startThreadRun(row.id, RUN_SETTINGS);

        await expect(
          service.startThreadRun(row.id, RUN_SETTINGS),
        ).rejects.toBeInstanceOf(ConflictException);
        await expect(
          service.startThreadRun(row.id, RUN_SETTINGS),
        ).rejects.toMatchObject({ errorCode: 'START_TAKEN' });
        expect(startProjectRun).toHaveBeenCalledTimes(1);
      });

      it('releases the claim and rethrows when the run cannot start, so the request is listed again', async () => {
        const row = await seedRequest({ approvedAt: new Date() });
        startProjectRun.mockRejectedValueOnce(new Error('no such folder'));

        await expect(
          service.startThreadRun(row.id, RUN_SETTINGS),
        ).rejects.toThrow('no such folder');

        expect(addToRoster).not.toHaveBeenCalled();
        expect(await service.approvedStarts()).toEqual([
          expect.objectContaining({ kind: 'thread', startId: row.id }),
        ]);
      });
    });

    describe('failed', () => {
      it('fails the request with its reason cut to the limit', async () => {
        const row = await seedRequest({ approvedAt: new Date() });

        await service.failed(row.id, 'x'.repeat(START_FAILURE_MAX_CHARS + 50));

        expect(wakePublish).not.toHaveBeenCalled();
        expect(await service.threadStartState(row.id)).toEqual({
          startId: row.id,
          state: 'failed',
          runId: null,
          failure: 'x'.repeat(START_FAILURE_MAX_CHARS),
        });
      });

      it('leaves a request that already started alone, and tells the manager nothing', async () => {
        const row = await seedRequest({ approvedAt: new Date() });
        await threads().recordRun(row.id, THREAD);

        await service.failed(row.id, 'too late');

        expect(wakePublish).not.toHaveBeenCalled();
        expect(await service.threadStartState(row.id)).toMatchObject({
          state: 'started',
          failure: null,
        });
      });
    });

    describe('threadStartState', () => {
      it('answers where each request stands, and refuses an unknown one', async () => {
        const waiting = await seedRequest({ title: 'Waiting' });
        const approved = await seedRequest({
          title: 'Approved',
          approvedAt: new Date(),
        });
        const started = await seedRequest({
          title: 'Started',
          approvedAt: new Date(),
        });
        const declined = await seedRequest({ title: 'Declined' });
        const failed = await seedRequest({ title: 'Failed' });
        await threads().recordRun(started.id, THREAD);
        await threads().decline(declined.id, new Date());
        await threads().fail(failed.id, new Date(), 'boom');

        const states = await Promise.all(
          [waiting, approved, started, declined, failed].map(
            async (row) => (await service.threadStartState(row.id)).state,
          ),
        );

        expect(states).toEqual([
          'waiting',
          'approved',
          'started',
          'declined',
          'failed',
        ]);
        await expect(
          service.threadStartState('no-such-start'),
        ).rejects.toBeInstanceOf(NotFoundException);
      });
    });

    describe('the boot re-read', () => {
      it('fails a waiting request whose Start card was closed with no answer', async () => {
        await service.start(MANAGER, input({ card: false }));
        const [row] = await threads().listWaiting(MANAGER);
        await db.seedItem(
          MANAGER,
          1,
          new Date(),
          'approval_request',
          {
            id: raised().cardId,
          },
          { payloadId: raised().cardId },
        );
        await db.seedItem(
          MANAGER,
          2,
          new Date(),
          'unanswerable',
          {
            id: raised().cardId,
          },
          { payloadId: raised().cardId },
        );

        makeStarts().onApplicationBootstrap();

        await vi.waitFor(async () =>
          expect((await service.threadStartState(row!.id)).state).toBe(
            'failed',
          ),
        );
        expect(trackOwnedCard).not.toHaveBeenCalled();
      });

      it('fails a request a drain claimed but never started, and starts no turn at launch for it', async () => {
        await service.start(AUTO_MANAGER, input({ card: false }));
        const [row] = await threads().listApproved();
        await threads().claim(row!.id, new Date());

        service.onApplicationBootstrap();

        await vi.waitFor(async () =>
          expect(await service.threadStartState(row!.id)).toMatchObject({
            state: 'failed',
            failure: 'the app stopped while it was being started',
          }),
        );
        expect(wakePublish).not.toHaveBeenCalled();
      });

      it('leaves a claimed request that recorded its run alone', async () => {
        const row = await seedRequest({ approvedAt: new Date() });
        await threads().claim(row.id, new Date());
        await threads().recordRun(row.id, THREAD);

        service.onApplicationBootstrap();

        await vi.waitFor(() =>
          expect(addToRoster.mock.calls[0]?.slice(0, 3)).toEqual([
            MANAGER,
            [THREAD],
            'manager',
          ]),
        );
        expect((await service.threadStartState(row.id)).state).toBe('started');
        expect(wakePublish).not.toHaveBeenCalled();
      });

      it('reports a started request the manager was not told of', async () => {
        const row = await seedRequest({
          note: 'watch billing',
          watch: true,
          approvedAt: new Date(),
        });
        await threads().recordRun(row.id, THREAD);

        service.onApplicationBootstrap();

        await vi.waitFor(() =>
          expect(addToRoster).toHaveBeenCalledWith(
            MANAGER,
            [THREAD],
            'manager',
            'watch billing',
            true,
          ),
        );
        expect(await threads().read(row.id)).toMatchObject({
          reportedAt: expect.any(Date),
        });
      });
    });

    describe("the manager's deletion", () => {
      it('drops its cardless requests and keeps another manager’s', async () => {
        const mine = await seedRequest({ managerRunId: MANAGER });
        const theirs = await seedRequest({ managerRunId: AUTO_MANAGER });

        agentEvents.publishRunDeleted(MANAGER);

        await vi.waitFor(async () =>
          expect(await threads().read(mine.id)).toBeNull(),
        );
        expect(await threads().read(theirs.id)).not.toBeNull();
      });
    });
  });
});
