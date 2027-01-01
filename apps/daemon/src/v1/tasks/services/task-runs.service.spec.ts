import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { BadRequestException } from '@packages/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type * as environments from '../../../environments';
import type { UsageSignal } from '../../agents/chat.types';
import { type RunWire } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import type { ChatService } from '../../agents/services/chat.service';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import type { RunGroupsService } from '../../agents/services/run-groups.service';
import type { TaskLinkBroker } from '../../agents/services/task-link.broker';
import { TurnFolderService } from '../../agents/services/turn-folder.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { PROJECT_FAILURE_BREAKER_THRESHOLD } from '../../projects/projects.types';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { ProjectRootsService } from '../../projects/services/project-roots.service';
import { CallContext } from '../../runs/entity/call-context.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { RunGroup } from '../../runs/entity/run-group.entity';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { RunMessagesService } from '../../teams/services/run-messages.service';
import { RunTeamService } from '../../teams/services/run-team.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { TeamMember } from '../../teams/teams.types';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { aLabelInstruction, instructionParts } from '../__tests__/fixtures';
import { linkedToLinear } from '../__tests__/linked-card';
import { linkWorktree } from '../__tests__/linked-worktree';
import { TaskDao } from '../dao/task.dao';
import { startTaskRunSchema } from '../dto/task-run.dto';
import { Task } from '../entity/task.entity';
import type { ProjectRunStart, StartTaskRun } from '../tasks.types';
import { AUTOPILOT_APPROVAL } from '../utils/run-target';
import { EPIC_TASK_FINISH_EXAMPLE } from '../utils/task-handoff';
import {
  composeTaskInstructions,
  TASK_REPORT_INSTRUCTIONS,
  TASK_REPORT_INSTRUCTIONS_TEAM,
  tellsOfTracker,
} from '../utils/task-prompt';
import type { CardTracker } from '../utils/task-tracker';
import type { LabelInstructionsService } from './label-instructions.service';
import { TaskAttachmentService } from './task-attachment.service';
import { TaskEventBus } from './task-events.bus';
import { TaskLinkService } from './task-link.service';
import { TaskRunsService } from './task-runs.service';
import { TaskWorkplaceService } from './task-workplace.service';
import { TasksService } from './tasks.service';
import { UnlinksThereService } from './unlinks-there.service';

const stand = vi.hoisted(() => ({ on: false }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get standMode() {
        return stand.on;
      },
    },
  };
});

/**
 * Real database and real DAOs, on `tasks.service.spec.ts`'s own reasoning: the
 * behaviour under test writes and re-reads the card, so a faked DAO would
 * answer whatever the test told it and the compare-and-set could never be
 * entered. `ChatService` is the one double — it needs the whole agent
 * substrate, and what this service asks of it is two calls.
 */
/**
 * Where this spec's attachment deletes are aimed.
 *
 * Named explicitly rather than left to the service's default, which resolves
 * `environment.userDataDir` — the one shared resource the specs redirect for
 * themselves. Nothing is written here; the service only ever removes
 * `<root>/<task uuid>`, which cannot exist for a freshly minted id.
 */
const ATTACHMENTS_ROOT = join(tmpdir(), 'geniro-task-attachments-spec');

const usageBus = new AgentEventBus();
const usageSignals: UsageSignal[] = [];
usageBus.allUsageSignals().subscribe((signal) => usageSignals.push(signal));

/** Which thread was sent what, whoever it was sent for. */
const saidBy = (send: { mock: { calls: unknown[][] } }): unknown[][] =>
  send.mock.calls.map((call) => call.slice(0, 2));

describe('TaskRunsService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let service: TaskRunsService;
  let tasks: TasksService;
  let taskDao: TaskDao;
  let projectDao: ProjectDao;
  let runDao: RunDao;
  let itemDao: ItemDao;
  let em: EntityManager;
  let projectId: string;
  let library: TeamStoreService;
  let live: ReturnType<typeof fakeLiveWork>;
  let machineRuns: MachineRuns;
  let machineActs: MachineActs;
  /**
   * Canonical, because `TasksService.update` puts `worktreePath` through
   * `resolveValidDirectory` — see the note in `tasks.service.spec.ts` for why
   * a raw `mkdtempSync` result fails this round-trip on macOS only.
   */
  let worktree: string;
  /** Where the service finds each card's worktree, as `<userData>/worktrees`. */
  let worktreesRoot: string;
  let createChat: Mock;
  let sendMessage: Mock;
  let cancelChat: Mock;
  let cancelTeamRun: Mock;
  let noteInfo: Mock;
  let updateSettings: ReturnType<typeof vi.fn>;
  let offeredApproval: ReturnType<typeof vi.fn>;
  let startTeamRun: Mock;
  let startAgentRun: Mock<
    (agentId: string, input: Partial<Run>) => Promise<unknown>
  >;
  let deleteTeamRun: ReturnType<typeof vi.fn>;
  let sendTeamMessage: ReturnType<typeof vi.fn>;
  let putMembersInAuto: ReturnType<typeof vi.fn>;
  /** What the board told the executor it would answer about a run. */
  let startedByCard: (run: Run) => Promise<boolean>;
  /** What each team run's own SNAPSHOT says its members approve with. */
  let snapshotApprovals: Record<string, string>;
  let deleteChat: ReturnType<typeof vi.fn>;
  let resolveAutoGroupId: ReturnType<typeof vi.fn>;
  let forTask: Mock;

  /**
   * A complete run row on the wire.
   *
   * Annotated rather than cast, so a field the schema requires cannot go
   * missing here and still compile.
   */
  const runWire = (id: string): RunWire => ({
    id,
    status: 'pending',
    teamChild: null,
    agentId: null,
    workerName: null,
    joinedAgents: [],
    pendingAgentCalls: [],
    agentRows: [],
    taskIdentifier: null,
    workplace: null,
    scheduleId: null,
    startedFrom: null,
    project: null,
    analysisSourceRunId: null,
    analysisSourceSeq: null,
    analysisTeamSlug: null,
    analysisPurpose: null,
    systemKind: null,
    editsTeamSlug: null,
    editsProjectId: null,
    awaiting: null,
    holdingFor: 0,
    holdingUnit: null,
    activity: null,
    awaitingCalls: 0,
    rootsWorking: 0,
    shellsOpen: 0,
    subagentsOut: 0,
    monitorsOpen: 0,
    monitorsStopped: 0,
    scriptWaits: [],
    callsWaiting: null,
    newestShellOpenedAt: null,
    title: null,
    agentKind: 'claude',
    teamId: null,
    teamOrigin: null,
    chatTeamSize: null,
    departedMembers: [],
    teamHash: null,
    leadMemberId: null,
    cwd: worktree,
    startSha: null,
    startDirty: null,
    commitAddressTemplate: null,
    model: null,
    approval: null,
    effort: null,
    contextWindow: null,
    autoCompactPercent: null,
    modelParameters: {},
    sessionStarted: false,
    contextTokens: null,
    contextEstimated: false,
    contextWindowTokens: null,
    workedMs: null,
    toolCalls: null,
    promptCacheExpiresAt: null,
    promptCacheTtlMs: null,
    promptCacheTtlReason: null,
    configDir: null,
    configDirPin: null,
    groupId: null,
    taskId: null,
    pinnedPosition: null,
    color: null,
    createdAt: '2026-09-07T00:00:00.000Z',
    updatedAt: '2026-09-07T00:00:00.000Z',
    archivedAt: null,
    attentionAt: null,
    seenAt: null,
    lastReadRootSeq: null,
    notes: null,
    lastMessage: null,
    lastActivityAt: null,
    bumpedAt: null,
    pullRequests: [],
    taskList: [],
    resetWakes: [],
    stages: null,
    goals: [],
    outcome: null,
    flag: null,
    pullRequestFix: { on: true, from: 'app' },
    location: null,
    machine: null,
  });

  const start = (over: Partial<StartTaskRun> = {}): StartTaskRun => ({
    branch: 'geniro/task-1',
    from: 'todo',
    ...over,
  });

  beforeAll(async () => {
    worktreesRoot = join(
      realpathSync(mkdtempSync(join(tmpdir(), 'geniro-task-run-'))),
      'worktrees',
    );
    mkdirSync(worktreesRoot);
    worktree = worktreesRoot;
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, Run, RunGroup, Item, NodeState, CallContext],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
    rmSync(dirname(worktreesRoot), { recursive: true, force: true });
  });

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    live = fakeLiveWork();
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    itemDao = new ItemDao(em);
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      new TaskEventBus(),
      new TaskAttachmentService(ATTACHMENTS_ROOT),
      runDao,
      fakeLiveWork().liveWork,
    );
    // The fake writes a REAL run row, because the double-start guard asks the
    // run whether it has settled — against a stub it would find nothing and
    // wave every second start through. It stores both instruction fields the
    // way `ChatService.createChat` does, so a continued thread's refresh is
    // observed against the row it replaces.
    let runSeq = 0;
    createChat = vi.fn(
      async (input: {
        taskId?: string;
        customInstructions?: string;
        taskInstructions?: string;
      }) => {
        const id = `run-${(runSeq += 1)}`;
        await runDao.create({
          id,
          teamId: null,
          status: 'running',
          agentKind: 'claude',
          cwd: worktree,
          taskId: input.taskId ?? null,
          customInstructions: input.customInstructions ?? null,
          taskInstructions: input.taskInstructions ?? null,
        });
        return runWire(id);
      },
    );
    sendMessage = vi.fn(async () => undefined);
    noteInfo = vi.fn(async () => undefined);
    // A REAL purge, not a stub answering `{ deleted: true }` about nothing —
    // the "does NOT delete the run" spec below asserts the row SURVIVES, and
    // that assertion means nothing against a double that removes no row.
    deleteChat = vi.fn(async (id: string) => {
      await runDao.hardDeleteIncludingSoftDeleted({ id }, em);
      return { deleted: true };
    });
    // Stores the task instructions the way `ChatService.updateSettings` does,
    // so a continued thread's refresh is read back off the row at send time.
    updateSettings = vi.fn(
      async (runId: string, patch: { taskInstructions?: string | null }) => {
        if (patch.taskInstructions !== undefined) {
          await runDao.updateById(
            runId,
            { taskInstructions: patch.taskInstructions },
            orm.em.fork(),
          );
        }
      },
    );
    offeredApproval = vi.fn(
      (_kind: string, approval: string | null | undefined) =>
        approval ?? undefined,
    );
    cancelChat = vi.fn(async () => ({ cancelled: true }));
    cancelTeamRun = vi.fn(async () => ({ cancelled: true }));
    const chats = {
      cancel: cancelChat,
      createChat,
      sendMessage,
      updateSettings,
      offeredApproval,
      delete: deleteChat,
      noteInfo,
    } as unknown as ChatService;
    // The team engine's double writes a real run row for `createChat`'s own
    // reason: the double-start guard asks the RUN whether it has settled, and
    // a team-targeted card must be refused a second start exactly as an
    // agent-targeted one is.
    startTeamRun = vi.fn(
      async (
        slug: string,
        input: {
          taskId?: string;
          title?: string;
          groupId?: string | null;
          taskInstructions?: string;
        },
      ) => {
        const id = `wf-run-${(runSeq += 1)}`;
        await runDao.create({
          id,
          teamId: slug,
          status: 'running',
          agentKind: null,
          cwd: worktree,
          taskId: input.taskId ?? null,
          groupId: input.groupId ?? null,
          title: input.title ?? null,
          taskInstructions: input.taskInstructions ?? null,
        });
        return runWire(id);
      },
    );
    startAgentRun = vi.fn(async (agentId: string, input: Partial<Run>) => {
      const id = `agent-run-${(runSeq += 1)}`;
      await runDao.create({
        id,
        teamId: `agent:${agentId}`,
        teamOrigin: 'agent',
        agentId,
        status: 'running',
        agentKind: null,
        cwd: worktree,
        location: input.location ?? null,
        taskId: input.taskId ?? null,
        taskInstructions: input.taskInstructions ?? null,
      });
      return runWire(id);
    });
    deleteTeamRun = vi.fn(async () => ({ deleted: true }));
    sendTeamMessage = vi.fn(async () => undefined);
    putMembersInAuto = vi.fn(async () => undefined);
    const executor = {
      cancel: cancelTeamRun,
      startRunBySlug: startTeamRun,
      startAgentRun,
      deleteRun: deleteTeamRun,
      sendMessage: sendTeamMessage,
      putMembersInAuto,
      setStartedByCard: (check: typeof startedByCard) => {
        startedByCard = check;
      },
    } as unknown as TeamExecutorService;
    // The team each existing team run was STARTED with, which a continued
    // run uses — told apart from the library's copy above by its own field.
    snapshotApprovals = {};
    const runTeams = Object.assign(
      new RunTeamService(em, runDao, {} as TeamStoreService),
      {
        teamOf: vi.fn(async (run: { teamId: string }) => {
          const approval = snapshotApprovals[run.teamId];
          if (approval === undefined) {
            throw new Error(`no snapshot for ${run.teamId}`);
          }
          return teamOf(
            [
              member('coder', {
                approval: approval as TeamMember['approval'],
              }),
            ],
            { name: run.teamId },
          );
        }),
      },
    );
    // No sidebar rule claims anything by default; a test that needs one says so.
    resolveAutoGroupId = vi.fn(async () => null);
    // Only the project's own group exists in the sidebar by default.
    const groups = {
      resolveAutoGroupId,
      exists: vi.fn(async (id: string) => id === 'group-7'),
    } as unknown as RunGroupsService;
    // No label attaches anything by default; a test that needs one says so.
    forTask = vi.fn(async () => instructionParts([]));
    const labelInstructions = {
      forTask,
    } as unknown as LabelInstructionsService;
    library = new TeamStoreService({
      teamsDir: mkdtempSync(join(tmpdir(), 'geniro-task-runs-teams-')),
    });
    machineRuns = new MachineRuns();
    machineActs = new MachineActs(machineRuns);
    // What writes a card's block where its thread runs, for both of its callers.
    new TaskLinkService(
      em,
      runDao,
      taskDao,
      projectDao,
      tasks,
      labelInstructions,
      chats,
      executor,
      {} as AgentAdapterRegistry,
      {} as ProcessRegistry,
      {} as TaskLinkBroker,
      machineActs,
    );
    service = new TaskRunsService(
      em,
      taskDao,
      projectDao,
      runDao,
      tasks,
      chats,
      new ProjectQueueService(em, projectDao, taskDao, runDao, itemDao),
      executor,
      groups,
      labelInstructions,
      runTeams,
      new TurnFolderService(
        em,
        runDao,
        projectDao,
        new ProjectRootsService(em),
        itemDao,
        new AgentEventBus(),
        new ItemCallIndexService(itemDao, runDao, em),
        new ItemSeqAllocator(em, itemDao),
        new AgentSessionRegistry(4),
      ),
      itemDao,
      usageBus,
      new TaskWorkplaceService(
        em,
        taskDao,
        projectDao,
        runDao,
        live.liveWork,
        new TeamOverlayService(library, projectDao, em),
        worktreesRoot,
      ),
      new TeamOverlayService(library, projectDao, em),
      machineActs,
      new RunMessagesService(em, runDao, chats, executor, machineActs),
      worktreesRoot,
    );
    const project = await projectDao.create({
      name: 'Board',
      folder: '/tmp/geniro-task-runs-spec',
      groupId: 'group-7',
    });
    projectId = project.id;
  });

  /** What Electron main does before it starts a card: make its worktree. */
  const cutWorktree = (taskId: string): void => {
    worktree = join(worktreesRoot, taskId);
    mkdirSync(worktree);
  };

  // A card names who works it; `agentKind: null` leaves that to the project.
  const seed = async (
    over: {
      title?: string;
      description?: string;
      agentKind?: null;
    } = {},
  ) => {
    const task = await tasks.create({
      projectId,
      title: over.title ?? 'ship it',
      description: over.description,
      ...(over.agentKind === null ? {} : { agentKind: 'claude' }),
    });
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'todo' });
    cutWorktree(task.id);
    return task;
  };

  describe('deleting a card', () => {
    const cardOn = async (
      run: { status: Run['status']; teamId?: string },
      column: 'in_progress' | 'in_review' = 'in_review',
    ): Promise<string> => {
      const { id } = await tasks.create({
        projectId,
        title: 'worked',
        status: column,
      });
      await runDao.create({
        id: 'run-d',
        teamId: run.teamId ?? null,
        status: run.status,
        agentKind: run.teamId === undefined ? 'claude' : null,
        taskId: id,
      });
      await tasks.update(id, { runId: 'run-d' });
      return id;
    };
    const stands = async (id: string): Promise<boolean> =>
      (await taskDao.getById(id, orm.em.fork())) !== null;

    it.each(['in_progress', 'in_review'] as const)(
      'refuses one an agent works in %s from a caller that did not know, and changes nothing',
      async (column) => {
        const id = await cardOn({ status: 'running' }, column);

        await expect(service.removeCard(id)).rejects.toMatchObject({
          errorCode: 'TASK_AGENT_WORKING',
        });

        expect(await stands(id)).toBe(true);
        expect(cancelChat).not.toHaveBeenCalled();
        const run = await runDao.getById('run-d', orm.em.fork());
        expect(run?.taskId).toBe(id);
      },
    );

    it.each([
      ['a chat', undefined],
      ['a team run', 'dev-team'],
    ])('stops %s first when the caller asks for it', async (_kind, teamId) => {
      const id = await cardOn({ status: 'running', teamId });
      const stop = teamId === undefined ? cancelChat : cancelTeamRun;
      let stoodAtStop: boolean | null = null;
      stop.mockImplementation(async () => {
        stoodAtStop = await stands(id);
        return { cancelled: true };
      });

      await service.removeCard(id, true);

      expect(stop).toHaveBeenCalledWith('run-d');
      expect(stoodAtStop).toBe(true);
      expect(await stands(id)).toBe(false);
    });

    it('keeps the card when the stop fails', async () => {
      const id = await cardOn({ status: 'running' });
      cancelChat.mockRejectedValue(new Error('cannot stop'));

      await expect(service.removeCard(id, true)).rejects.toThrow('cannot stop');

      expect(await stands(id)).toBe(true);
    });

    it('refuses while a start is in flight, whose agent nothing could stop yet', async () => {
      const id = await cardOn({ status: 'completed' });
      tasks.claimStart(id);

      await expect(service.removeCard(id, true)).rejects.toMatchObject({
        errorCode: 'TASK_RUN_STARTING',
      });

      tasks.releaseStart(id);
      expect(await stands(id)).toBe(true);
    });

    it('deletes one whose agent is done without stopping anything', async () => {
      const id = await cardOn({ status: 'completed' });

      await service.removeCard(id);

      expect(await stands(id)).toBe(false);
      expect(cancelChat).not.toHaveBeenCalled();
    });
  });

  describe('the team arm', () => {
    /** Point the CARD at a team, leaving the project's agent in place. */
    const seedTeamCard = async (slug = 'dev-team') => {
      const task = await seed();
      const row = await taskDao.getById(task.id);
      (row as Task).teamSlug = slug;
      await em.flush();
      return task;
    };

    it('starts a team run instead of a chat when the card names a team', async () => {
      const task = await seedTeamCard();

      const started = await service.start(task.id, start());

      expect(startTeamRun).toHaveBeenCalledTimes(1);
      expect(createChat).not.toHaveBeenCalled();
      expect(started).toMatchObject({
        status: 'in_progress',
        runId: 'wf-run-1',
        worktreePath: worktree,
      });
    });

    it('hands the executor the card id, its title and the project’s group', async () => {
      const task = await seedTeamCard();

      await service.start(task.id, start());

      expect(startTeamRun).toHaveBeenCalledWith(
        'dev-team',
        expect.objectContaining({
          taskId: task.id,
          title: 'ship it',
          groupId: 'group-7',
          cwd: worktree,
        }),
      );
    });

    it('hands the executor the folder’s start commit, so the team’s lines can be measured', async () => {
      const task = await seedTeamCard();

      await service.start(task.id, {
        ...start(),
        startSha: 'd'.repeat(40),
        startDirty: true,
      });

      expect(startTeamRun.mock.calls[0]?.[1]).toMatchObject({
        startSha: 'd'.repeat(40),
        startDirty: true,
      });
    });

    it('seeds the team run with the card’s brief and sends no second message', async () => {
      const task = await seedTeamCard();

      await service.start(task.id, start());

      // A team's seed prompt IS its opening message, so a NEW run is sent
      // nothing after it — a later press continues it instead (below).
      expect(startTeamRun.mock.calls[0]?.[1]).toMatchObject({
        prompt: 'ship it',
      });
      expect(sendMessage).not.toHaveBeenCalled();
      void task;
    });

    it('deletes the GRAPH run when the start fails, not through the chat path', async () => {
      const task = await seedTeamCard();
      // Fail after the run exists, which is the window `abandon` is for. The
      // real method is captured BEFORE the spy replaces it: binding
      // `tasks.update` afterwards binds the SPY, so every later call re-enters
      // it and the recursion is swallowed by `abandon`'s own catch — the test
      // then passes while reverting nothing.
      const real = tasks.update.bind(tasks);
      const boom = new Error('worktree vanished');
      const update = vi
        .spyOn(tasks, 'update')
        .mockRejectedValueOnce(boom)
        .mockImplementation(real);

      await expect(service.start(task.id, start())).rejects.toThrow(boom);

      // `chats.delete` asserts a CHAT run, so sending a team run there throws
      // `NOT_A_CHAT_RUN` into a catch that swallows it — leaving the orphaned
      // run row this routing exists to prevent, and leaving it silently.
      expect(deleteTeamRun).toHaveBeenCalledWith('wf-run-1');
      expect(deleteChat).not.toHaveBeenCalled();
      // The card really did come back, which is what proves `abandon` ran to
      // completion rather than dying partway and being swallowed.
      expect((await taskDao.getById(task.id))?.status).toBe('todo');
      update.mockRestore();
    });

    /** Settle run `runId` and put the card back in To do, as a finished turn leaves it. */
    const settled = async (
      taskId: string,
      runId: string,
      over: Partial<Run> = {},
    ): Promise<void> => {
      const run = await runDao.getById(runId);
      Object.assign(run as Run, { status: 'completed', ...over });
      await em.flush();
      await tasks.moveStatus(taskId, { from: 'in_progress', to: 'todo' });
    };

    it.each<[string, string | null, boolean]>([
      ['on the project’s based team', 'dev-web', true],
      ['on the shared team, before the project had one', null, true],
      ['on another based team', 'dev-api', false],
    ])(
      'continues a thread that ran %s when the card names the base: %s → %s',
      async (_, teamChild, continued) => {
        await library.create(
          teamOf([member('a')], { name: 'Dev' }),
          'dev-team',
        );
        await library.createBased(
          { name: 'Dev web', basedOn: 'dev-team', projectId },
          'dev-web',
        );
        const task = await seedTeamCard();
        await service.start(task.id, start());
        await settled(task.id, 'wf-run-1', { teamChild });
        startTeamRun.mockClear();

        await service.start(task.id, start());

        expect(startTeamRun).toHaveBeenCalledTimes(continued ? 0 : 1);
      },
    );

    it('continues a saved agent’s thread for that agent only', async () => {
      const task = await seed({ agentKind: null });
      await taskDao.updateById(task.id, { agentId: 'rosa' }, em);
      await em.flush();
      await service.start(task.id, start());
      await settled(task.id, 'agent-run-1');
      startAgentRun.mockClear();

      await service.start(task.id, start());
      expect(startAgentRun).not.toHaveBeenCalled();
      expect(sendTeamMessage).toHaveBeenCalledTimes(1);

      await settled(task.id, 'agent-run-1');
      await taskDao.updateById(task.id, { agentId: 'grace' }, em);
      await em.flush();
      await service.start(task.id, start());

      expect(startAgentRun).toHaveBeenCalledWith('grace', expect.anything());
    });

    it('writes the card’s block on the server a thread goes on on, before the message', async () => {
      await library.agents.create({
        agent: {
          name: 'Rosa',
          role: 'Builds',
          agent: 'claude',
          approval: 'auto',
        },
        location: 'machine:a',
      });
      const task = await seed({ agentKind: null });
      await taskDao.updateById(task.id, { agentId: 'rosa' }, em);
      await em.flush();
      const press = start({ branch: undefined });
      await service.start(task.id, press);
      await settled(task.id, 'agent-run-1', { location: 'machine:a' });
      machineRuns.add('agent-run-1', 'a');
      const ask = vi.fn(async (_runId: string, _ask: unknown) => undefined);
      machineActs.use({ file: vi.fn(), act: vi.fn(), ask });
      forTask.mockResolvedValueOnce(
        instructionParts([aLabelInstruction({ instructions: 'New wording.' })]),
      );

      await service.start(task.id, press);

      expect(ask.mock.calls.map(([, asked]) => asked)).toEqual([
        { kind: 'cardSettings', settings: {}, membersInAuto: true },
        {
          kind: 'taskInstructions',
          text: expect.stringContaining('New wording.'),
        },
        expect.objectContaining({ kind: 'message' }),
      ]);
    });

    it.each([
      ['a server', 'machine:a', 'machine:b'],
      ['this Mac', null, 'machine:b'],
    ])(
      'starts a card of the manager’s on %s its Start card said, and one the user runs where the project is now',
      async (_, said, moved) => {
        const em = orm.em.fork();
        await library.agents.create({
          agent: {
            name: 'Rosa',
            role: 'Builds',
            agent: 'claude',
            approval: 'auto',
          },
        });
        await projectDao.updateById(projectId, { location: moved });
        const startOne = async (press: StartTaskRun): Promise<unknown> => {
          const task = await seed({ agentKind: null });
          await taskDao.updateById(task.id, { agentId: 'rosa' }, em);
          await taskDao.setStartRequest(task.id, {
            requestedAt: new Date(),
            byRunId: 'manager',
            approvedAt: new Date(),
            location: said,
          });
          startAgentRun.mockClear();
          await service.start(task.id, press);
          return startAgentRun.mock.calls[0]?.[1];
        };

        expect(
          await startOne(
            start({
              startedBy: 'manager',
              ...(said === null ? {} : { branch: undefined }),
            }),
          ),
        ).toMatchObject({ location: said });
        expect(await startOne(start({ branch: undefined }))).toMatchObject({
          location: moved,
        });
      },
    );

    it('goes on in a thread on a server only while the agent still works there', async () => {
      service.onModuleInit();
      await library.agents.create({
        agent: {
          name: 'Rosa',
          role: 'Builds',
          agent: 'claude',
          approval: 'auto',
        },
        location: 'machine:a',
      });
      const task = await seed({ agentKind: null });
      await taskDao.updateById(task.id, { agentId: 'rosa' }, em);
      await em.flush();
      const press = start({ branch: undefined });
      await service.start(task.id, press);
      await settled(task.id, 'agent-run-1', { location: 'machine:a' });
      startAgentRun.mockClear();

      await service.start(task.id, press);
      expect(startAgentRun).not.toHaveBeenCalled();
      expect(sendTeamMessage).toHaveBeenCalledTimes(1);

      await settled(task.id, 'agent-run-1');
      await library.agents.save('rosa', { location: 'machine:b' });
      await service.start(task.id, press);

      expect(startAgentRun).toHaveBeenCalledWith('rosa', expect.anything());
      expect(sendTeamMessage).toHaveBeenCalledTimes(1);
    });

    it('continues a CLI chat that has since called agents in, as the chat on its lead’s CLI', async () => {
      const task = await seed();
      await service.start(task.id, start());
      await settled(task.id, 'run-1', {
        teamId: 'chat:run-1',
        teamOrigin: 'chat',
        teamSnapshot: teamSnapshotOf(
          teamOf([member('a', { agent: 'claude' }), member('grace')]),
        ),
      });
      createChat.mockClear();

      await service.start(task.id, start());

      expect(createChat).not.toHaveBeenCalled();
      expect(sendTeamMessage).toHaveBeenCalledTimes(1);
    });

    it('lets the PROJECT name the team for every card on its board', async () => {
      const project = await projectDao.getById(projectId);
      (project as Project).teamSlug = 'board-wide';
      await em.flush();
      const task = await seed({ agentKind: null });

      await service.start(task.id, start());

      expect(startTeamRun).toHaveBeenCalledWith(
        'board-wide',
        expect.anything(),
      );
    });

    describe('a task of an epic', () => {
      const ofEpic = async (
        epic: Partial<Task>,
        card: Partial<Task> = {},
      ): Promise<{ id: string }> => {
        const project = await projectDao.getById(projectId);
        (project as Project).teamSlug = 'board-wide';
        const held = await taskDao.create({
          projectId,
          type: 'epic',
          title: 'The whole',
          status: 'in_progress',
          position: 9,
          ...epic,
        });
        const task = await seed({ agentKind: null });
        const row = await taskDao.getById(task.id);
        Object.assign(row as Task, { parentId: held.id, ...card });
        await em.flush();
        return task;
      };

      it('that names nobody is worked by the epic’s CLI and its settings, not the project’s team', async () => {
        const task = await ofEpic({
          agentKind: 'codex',
          model: 'gpt-lab',
          contextWindow: '1m',
        });

        await service.start(task.id, start());

        expect(startTeamRun).not.toHaveBeenCalled();
        expect(createChat).toHaveBeenCalledWith(
          expect.objectContaining({
            agentKind: 'codex',
            model: 'gpt-lab',
            contextWindow: '1m',
          }),
        );
      });

      it('is told last the whole call that finishes it, note included, and no other task is', async () => {
        const told = async (id: string): Promise<string> => {
          await service.start(id, start());
          const [input] = createChat.mock.lastCall as [
            { taskInstructions: string },
          ];
          return input.taskInstructions;
        };

        expect(
          (await told((await ofEpic({ agentKind: 'codex' })).id)).slice(-400),
        ).toContain(EPIC_TASK_FINISH_EXAMPLE);
        expect(await told((await seed()).id)).not.toContain('handoff');
      });

      it('that names nobody is worked by the epic’s team', async () => {
        const task = await ofEpic({ teamSlug: 'epic-team' });
        await service.start(task.id, start());
        expect(startTeamRun).toHaveBeenCalledWith(
          'epic-team',
          expect.anything(),
        );
      });

      it('keeps the worker it names itself', async () => {
        const task = await ofEpic(
          { teamSlug: 'epic-team' },
          { agentKind: 'cursor-agent' },
        );
        await service.start(task.id, start());
        expect(createChat).toHaveBeenCalledWith(
          expect.objectContaining({ agentKind: 'cursor-agent' }),
        );
      });

      it('never lets the epic itself be started as a task', async () => {
        const epic = await taskDao.create({
          projectId,
          type: 'epic',
          title: 'The whole',
          status: 'todo',
          position: 9,
          agentKind: 'claude',
        });
        await em.flush();
        await expect(service.start(epic.id, start())).rejects.toMatchObject({
          errorCode: 'EPIC_NOT_RUNNABLE',
        });
        expect(createChat).not.toHaveBeenCalled();
      });
    });

    it('lets a CARD’s agent override a project pinned to a team', async () => {
      const project = await projectDao.getById(projectId);
      (project as Project).teamSlug = 'board-wide';
      await em.flush();
      const task = await seed({ agentKind: null });
      const row = await taskDao.getById(task.id);
      (row as Task).agentKind = 'cursor-agent';
      await em.flush();

      await service.start(task.id, start());

      expect(startTeamRun).not.toHaveBeenCalled();
      expect(createChat).toHaveBeenCalledWith(
        expect.objectContaining({ agentKind: 'cursor-agent' }),
      );
    });

    it('hands the TEAM run the user’s own text and the card’s instructions as separate fields', async () => {
      // The compose specs below exercise the chat (agent) arm;
      // `startTeamRun` builds its own fields off the identical
      // `labelInstructions` value, and this is what proves that path reads it
      // — and keeps the label block out of the user's purgeable text.
      forTask.mockResolvedValueOnce(instructionParts([aLabelInstruction()]));
      const task = await seedTeamCard();

      await service.start(
        task.id,
        start({ customInstructions: 'Always use pnpm.' }),
      );

      const passed = startTeamRun.mock.calls[0]?.[1] as {
        customInstructions?: string;
        taskInstructions?: string;
      };
      expect(passed.customInstructions).toBe('Always use pnpm.');
      expect(passed.taskInstructions).toContain(
        [
          '## Label "bug"',
          'Write a regression test.',
          '',
          TASK_REPORT_INSTRUCTIONS_TEAM,
        ].join('\n'),
      );
    });

    it.each(['user', 'autopilot', 'manager'] as const)(
      'starts a team-targeted card with every member in auto when the start is by %s',
      async (startedBy) => {
        const task = await seedTeamCard();

        await service.start(task.id, { ...start(), startedBy });

        expect(startTeamRun).toHaveBeenCalledWith(
          'dev-team',
          expect.objectContaining({ membersInAuto: true }),
        );
      },
    );

    it('refuses the autopilot on a stand, and still starts a person’s press there', async () => {
      const byAutopilot = await seedTeamCard();
      const byUser = await seedTeamCard();
      stand.on = true;
      try {
        await expect(
          service.start(byAutopilot.id, { ...start(), startedBy: 'autopilot' }),
        ).rejects.toMatchObject({ errorCode: 'AUTOPILOT_OFF_ON_STAND' });
        await service.start(byUser.id, start());
      } finally {
        stand.on = false;
      }

      expect(startTeamRun).toHaveBeenCalledTimes(1);
    });

    it('tells the usage counters who started the card: the autopilot, or a person', async () => {
      const byAutopilot = await seedTeamCard();
      const byUser = await seedTeamCard();
      usageSignals.length = 0;

      await service.start(byAutopilot.id, {
        ...start(),
        startedBy: 'autopilot',
      });
      await service.start(byUser.id, start());

      expect(
        usageSignals.map((signal) =>
          signal.kind === 'capability' ? signal.capability : null,
        ),
      ).toEqual(['autopilot_card_start', 'card_start']);
    });
  });

  it.each([
    ['autopilot', true],
    ['user', false],
    ['manager', false],
    [undefined, false],
  ] as const)(
    "records whether a card's chat was started without a user: by %s → %s",
    async (startedBy, startedUnattended) => {
      const task = await seed();

      await service.start(task.id, { ...start(), startedBy });

      expect(createChat.mock.calls[0]![0]).toMatchObject({ startedUnattended });
    },
  );

  it('refuses an autopilot start while a card it is blocked by is not done, and lets a Run press through', async () => {
    const blocker = await tasks.create({ projectId, title: 'design system' });
    const task = await seed({ title: 'part 1' });
    await tasks.update(task.id, { blockedBy: [blocker.id] });

    await expect(
      service.start(task.id, start({ startedBy: 'autopilot' })),
    ).rejects.toMatchObject({
      errorCode: 'TASK_BLOCKED_BY_CARDS',
      message: expect.stringContaining('"design system" (backlog)'),
    });
    expect(createChat).not.toHaveBeenCalled();

    await service.start(task.id, start());
    expect(createChat).toHaveBeenCalledTimes(1);
  });

  it('records the run, its branch and its worktree on the card', async () => {
    const task = await seed();

    const started = await service.start(task.id, start());

    expect(started).toMatchObject({
      status: 'in_progress',
      runId: 'run-1',
      branch: 'geniro/task-1',
      worktreePath: worktree,
    });
    const stored = await taskDao.getById(task.id);
    expect(stored?.runId).toBe('run-1');
  });

  it("refuses a start that names no branch rather than run it in a repository's own folder", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-git-')));
    mkdirSync(join(folder, '.git'));
    const task = await seed();
    await taskDao.updateById(task.id, { folder });

    await expect(
      service.start(task.id, start({ branch: undefined })),
    ).rejects.toMatchObject({ errorCode: 'TASK_WORKPLACE_CHANGED' });

    expect(createChat).not.toHaveBeenCalled();
    rmSync(folder, { recursive: true, force: true });
  });

  it("runs in the card's own worktree under userData, never a cwd the body names", async () => {
    const task = await seed();
    const elsewhere = realpathSync(
      mkdtempSync(join(tmpdir(), 'geniro-elsewhere-')),
    );

    const started = await service.start(task.id, {
      ...start(),
      cwd: elsewhere,
    } as StartTaskRun);

    expect(createChat.mock.calls[0]![0]).toMatchObject({
      cwd: join(worktreesRoot, task.id),
    });
    expect(started.worktreePath).toBe(join(worktreesRoot, task.id));
    rmSync(elsewhere, { recursive: true, force: true });
  });

  it('hands the chat the task id and the PROJECT’s group, not the folder rule', async () => {
    const task = await seed();

    await service.start(task.id, start());

    // The run works in a worktree — a path no sidebar group has ever claimed —
    // so resolving the group from the cwd would file every task run loose.
    expect(createChat).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: task.id, groupId: 'group-7' }),
    );
    // The project's group is a deliberate answer, so no rule is consulted.
    expect(resolveAutoGroupId).not.toHaveBeenCalled();
  });

  it('files the run under the group claiming the card’s REAL folder when the project names none', async () => {
    // REPORTED against the autopilot: "tasks have no folder of their own …
    // they land in UNGROUPED although they belong to the geniro folder". With
    // no project group the rule is asked about the folder the card works in —
    // never the worktree the run is given, which no rule has ever claimed.
    const loose = await projectDao.create({
      name: 'Loose',
      folder: '/tmp/geniro-task-runs-loose',
      agentKind: 'claude',
    });
    const task = await tasks.create({
      projectId: loose.id,
      title: 'ship it',
      agentKind: 'claude',
    });
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'todo' });
    cutWorktree(task.id);
    resolveAutoGroupId.mockResolvedValueOnce('folder-group');

    await service.start(task.id, start());

    expect(resolveAutoGroupId).toHaveBeenCalledWith({
      cwd: '/tmp/geniro-task-runs-loose',
      teamId: null,
      teamChild: null,
    });
    expect(createChat).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: task.id, groupId: 'folder-group' }),
    );
  });

  it('consults the folder rule when the project still names a group that no longer exists', async () => {
    // A binding left by a group deleted before the delete released projects.
    await projectDao.updateById(projectId, { groupId: 'ghost-group' });
    const task = await seed();
    resolveAutoGroupId.mockResolvedValueOnce('folder-group');

    await service.start(task.id, start());

    expect(resolveAutoGroupId).toHaveBeenCalledWith({
      cwd: '/tmp/geniro-task-runs-spec',
      teamId: null,
      teamChild: null,
    });
    expect(createChat).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: task.id, groupId: 'folder-group' }),
    );
  });

  it('hands the chat the card’s IDENTIFIER as well as its id', async () => {
    // The sidebar labels a task thread `GEN-12`, and it holds run rows and no
    // board — so the run has to carry the name. It is two rows away (the
    // card's number, the project's key) and `v1/agents` may not read either,
    // which is why this service is what writes it down.
    const named = await projectDao.create({
      name: 'Geniro',
      folder: '/tmp/geniro-task-runs-named',
      agentKind: 'claude',
      taskKey: 'GEN',
    });
    const task = await tasks.create({
      projectId: named.id,
      title: 'ship it',
      agentKind: 'claude',
    });
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'todo' });
    cutWorktree(task.id);

    await service.start(task.id, start());

    expect(createChat).toHaveBeenCalledWith(
      expect.objectContaining({ taskIdentifier: `GEN-${task.number}` }),
    );
  });

  it('hands the chat the card brief as its first message, the same text it then sends', async () => {
    const task = await seed({
      title: 'Fix the cap',
      description: 'It is off by one.',
    });

    await service.start(task.id, start());

    const [passed] = createChat.mock.calls[0] as [{ firstMessage?: string }];
    expect(passed.firstMessage).toBe('Fix the cap\n\nIt is off by one.');
    expect(saidBy(sendMessage)).toContainEqual(['run-1', passed.firstMessage]);
  });

  it('hands the chat a press creates the user’s reply language', async () => {
    const task = await seed();

    await service.start(task.id, start({ replyLanguage: 'Russian' }));

    const [passed] = createChat.mock.calls[0] as [{ replyLanguage?: string }];
    expect(passed.replyLanguage).toBe('Russian');
  });

  it('hands the chat a press creates the user’s per-CLI switches', async () => {
    // Snapshotted at run creation, so a press that dropped them would run the
    // card with every option at its default — claude's browser tools off for a
    // user who turned them on.
    const task = await seed();
    const agentOptions = { claude: { browserTools: true } };

    await service.start(task.id, start({ agentOptions }));

    const [passed] = createChat.mock.calls[0] as [{ agentOptions?: unknown }];
    expect(passed.agentOptions).toEqual(agentOptions);
  });

  it('composes the LABEL block, then the report ask, into the card’s own field and never into the user’s', async () => {
    forTask.mockResolvedValueOnce(instructionParts([aLabelInstruction()]));
    const task = await seed();

    await service.start(
      task.id,
      start({ customInstructions: 'Always use pnpm.' }),
    );

    expect(forTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: task.id }),
    );
    const [passed] = createChat.mock.calls[0] as [
      { customInstructions?: string; taskInstructions: string },
    ];
    expect(passed.customInstructions).toBe('Always use pnpm.');
    const labelIndex = passed.taskInstructions.indexOf(
      'Write a regression test.',
    );
    const reportIndex = passed.taskInstructions.indexOf(
      TASK_REPORT_INSTRUCTIONS,
    );
    expect(labelIndex).toBeGreaterThan(0);
    expect(reportIndex).toBeGreaterThan(labelIndex);
  });

  it('hands the AGENT every label instruction whole, however long', async () => {
    // Past the old 16,000-character cap, which used to leave this row out.
    const huge = 'x'.repeat(20_000);
    forTask.mockResolvedValueOnce(
      instructionParts([
        aLabelInstruction({ id: 'li-1', label: 'huge', instructions: huge }),
        aLabelInstruction({
          id: 'li-2',
          label: 'short',
          instructions: 'fits fine',
        }),
      ]),
    );
    const task = await seed();

    await service.start(task.id, start());

    const [passed] = createChat.mock.calls[0] as [{ taskInstructions: string }];
    expect(passed.taskInstructions).toContain(`## Label "huge"\n${huge}\n\n`);
    expect(passed.taskInstructions).toContain('## Label "short"\nfits fine');
  });

  it('refuses a second start while the first run is still working', async () => {
    const task = await seed();
    await service.start(task.id, start());

    await expect(
      service.start(task.id, start({ from: 'in_progress' })),
    ).rejects.toMatchObject({
      message: expect.stringContaining('already being worked'),
    });
    expect(createChat).toHaveBeenCalledTimes(1);
  });

  it('refuses a card dragged out of in_progress while its agent works on', async () => {
    const task = await seed();
    await service.start(task.id, start());
    // Someone drags the card back by hand; the run it started is still live,
    // so the status alone can no longer answer whether a start is safe.
    await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

    await expect(service.start(task.id, start())).rejects.toMatchObject({
      message: expect.stringContaining('already being worked'),
    });
  });

  /** Work the card, settle its run, and send it back to `todo` for a re-run. */
  const settleAndReturn = async (taskId: string): Promise<void> => {
    const finished = await runDao.getById('run-1');
    if (finished) {
      finished.status = 'completed';
      await em.flush();
    }
    await tasks.moveStatus(taskId, { from: 'in_progress', to: 'todo' });
    createChat.mockClear();
    sendMessage.mockClear();
  };

  it('re-runs a settled card in the thread it already has', async () => {
    // REPORTED as "now i can run already completed task - and it will create
    // new thread", and settled as "let's always continue in existing one". The
    // conversation is the card's history; a second thread discards it and
    // leaves two rows in the sidebar under one card's identifier.
    //
    // Continuity is the point here, and a matching agent must not be read as a
    // change just because the target is now consulted on every start.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);

    await expect(service.start(task.id, start())).resolves.toMatchObject({
      status: 'in_progress',
      runId: 'run-1',
    });
    expect(createChat).not.toHaveBeenCalled();
    expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
  });

  it('continues an interrupted chat with the note, not the card’s brief', async () => {
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    await interrupt('run-1', 'quit');

    await service.start(task.id, start());

    expect(createChat).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const sent = sendMessage.mock.calls[0]?.[1] as string;
    expect(sent).not.toBe('ship it');
    expect(sent).toMatch(
      /^\[geniro\] The app was quit while you were working\./,
    );
    expect(sent).not.toContain('Failed and not continued');
  });

  it('sends the user’s own words into an interrupted chat, not the note', async () => {
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    await interrupt('run-1', 'quit');

    await service.start(
      task.id,
      start({ prompt: 'Carry on with the migration.' }),
    );

    expect(saidBy(sendMessage)).toContainEqual([
      'run-1',
      'Carry on with the migration.',
    ]);
  });

  it('continues an interrupted chat with the note when the press also moves it back into its worktree', async () => {
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    await interrupt('run-1', 'quit');
    const checkout = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-moved-')));
    await runDao.rehome(
      'run-1',
      worktree,
      checkout,
      { startSha: null, startDirty: null, workplace: 'checkout' },
      orm.em.fork(),
    );

    await service.start(task.id, start());

    expect((await runDao.getById('run-1', orm.em.fork()))?.cwd).toBe(worktree);
    const sent = sendMessage.mock.calls[0]?.[1] as string;
    expect(sent).toMatch(
      /^\[geniro\] The app was quit while you were working\./,
    );
  });

  it("moves a run its folder's deletion moved back into the worktree this press cut, before the turn", async () => {
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    const checkout = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-moved-')));
    await runDao.rehome(
      'run-1',
      worktree,
      checkout,
      { startSha: null, startDirty: null, workplace: 'checkout' },
      orm.em.fork(),
    );
    let atSend: Run | null = null;
    sendMessage.mockImplementationOnce(async (runId: string) => {
      atSend = await runDao.getById(runId, orm.em.fork());
      return {};
    });

    await service.start(
      task.id,
      start({ startSha: 'abc123', startDirty: false }),
    );

    expect(atSend).toMatchObject({
      cwd: worktree,
      startSha: 'abc123',
      startDirty: false,
    });
    const notices = (
      await orm.em.fork().find(Item, { runId: 'run-1', kind: 'system' })
    ).map((row) => (JSON.parse(row.payload) as { message: string }).message);
    expect(notices).toEqual([
      `This chat now works in its task's worktree ${worktree}.`,
    ]);
  });

  it('sends a continued thread the user’s OWN words, not the brief again', async () => {
    // The brief is already in this conversation. Repeating it buries the one
    // new sentence under a paragraph the agent has read before.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);

    await service.start(task.id, start({ prompt: 'The tests still fail.' }));

    expect(saidBy(sendMessage)).toContainEqual([
      'run-1',
      'The tests still fail.',
    ]);
  });

  it('refreshes a continued thread’s task instructions from the CURRENT label rows before sending', async () => {
    // The thread was created under one label instruction; the user then edited
    // it and added a label. Read off the row AT the moment of the send, since
    // that is what `ChatService.sendMessage` builds the turn from — and read
    // through a fresh fork, so the row is asserted rather than a cached entity.
    forTask.mockResolvedValueOnce(
      instructionParts([aLabelInstruction({ instructions: 'Old wording.' })]),
    );
    const task = await seed();
    await service.start(
      task.id,
      start({ customInstructions: 'Always use pnpm.' }),
    );
    await settleAndReturn(task.id);
    forTask.mockResolvedValueOnce(
      instructionParts([
        aLabelInstruction({ instructions: 'New wording.' }),
        aLabelInstruction({
          id: 'li-2',
          label: 'frontend',
          instructions: 'Added after the first run.',
        }),
      ]),
    );
    let atSend: Run | null = null;
    sendMessage.mockImplementationOnce(async (runId: string) => {
      atSend = await new RunDao(orm.em.fork()).getById(runId);
    });

    await service.start(task.id, start());

    expect(createChat).not.toHaveBeenCalled();
    const seen = atSend as Run | null;
    expect(seen?.taskInstructions).toContain('New wording.');
    expect(seen?.taskInstructions).toContain('Added after the first run.');
    expect(seen?.taskInstructions).not.toContain('Old wording.');
    expect(seen?.taskInstructions).toContain(TASK_REPORT_INSTRUCTIONS);
    // The user's own snapshot is not the card's to rewrite.
    expect(seen?.customInstructions).toBe('Always use pnpm.');
  });

  const linkCard = async (
    taskId: string,
    tracker: CardTracker | null,
  ): Promise<void> => {
    await taskDao.updateById(
      taskId,
      {
        sourceRef: 'ENG-142',
        trackerKind: tracker?.kind ?? null,
        trackerIssueId: tracker?.issueId ?? null,
        trackerUrl: tracker?.url ?? null,
        trackerState: tracker === null ? null : JSON.stringify(tracker.state),
      },
      em,
    );
  };

  describe('a card linked to an issue tracker', () => {
    const toldOf = async (runId: string): Promise<string | null> =>
      (await new RunDao(orm.em.fork()).getById(runId))?.taskInstructions ??
      null;

    it('tells an agent of the tracker at its first start and when its thread continues, until the card is unlinked', async () => {
      const task = await seed();
      await service.start(task.id, start());
      expect(tellsOfTracker(await toldOf('run-1'))).toBe(false);
      await settleAndReturn(task.id);

      await linkCard(task.id, linkedToLinear());
      await service.start(task.id, start());
      expect(tellsOfTracker(await toldOf('run-1'))).toBe(true);
      expect(await toldOf('run-1')).toContain(
        'https://linear.app/acme/issue/ENG-142/slug',
      );
      await settleAndReturn(task.id);

      await linkCard(task.id, null);
      await service.start(task.id, start());
      expect(tellsOfTracker(await toldOf('run-1'))).toBe(false);
    });

    it('tells a team of the tracker, and stops telling it once the card is unlinked', async () => {
      const task = await seed();
      await linkCard(task.id, linkedToLinear());
      await runTeamAndReturn(task.id);
      expect(tellsOfTracker(await toldOf('wf-run-1'))).toBe(true);

      await linkCard(task.id, null);
      await service.start(task.id, start());

      expect(sendTeamMessage).toHaveBeenCalledTimes(1);
      expect(tellsOfTracker(await toldOf('wf-run-1'))).toBe(false);
    });
  });

  describe('an Unlink pressed while a start of its card is under way', () => {
    const leaveOf = async (runId: string): Promise<boolean> =>
      tellsOfTracker(
        (await new RunDao(orm.em.fork()).getById(runId))?.taskInstructions ??
          null,
      );

    it.each(['a chat', 'a team'])(
      'leaves %s that starts no leave to touch the issue, whichever of the two is first',
      async (kind) => {
        const make = kind === 'a chat' ? createChat : startTeamRun;
        const unlinkedBefore = await seed();
        const unlinkedDuring = await seed();
        for (const { id } of [unlinkedBefore, unlinkedDuring]) {
          await linkCard(id, linkedToLinear());
          if (kind === 'a team') {
            await tasks.update(id, { teamSlug: 'dev-team' });
          }
        }

        forTask.mockImplementationOnce(async () => {
          await tasks.unlinkTracker(unlinkedBefore.id);
          return instructionParts([]);
        });
        await service.start(unlinkedBefore.id, start());

        let unlinking: Promise<unknown> | undefined;
        const create = make.getMockImplementation() as (
          ...args: unknown[]
        ) => Promise<unknown>;
        make.mockImplementationOnce(async (...args: unknown[]) => {
          unlinking = tasks.unlinkTracker(unlinkedDuring.id);
          await new Promise((resolve) => {
            setImmediate(resolve);
          });
          return create(...args);
        });
        await service.start(unlinkedDuring.id, start());
        await unlinking;

        const runs = await runDao.getAll({
          taskId: { $in: [unlinkedBefore.id, unlinkedDuring.id] },
        });
        expect(runs).toHaveLength(2);
        for (const run of runs) {
          expect(await leaveOf(run.id)).toBe(false);
        }
      },
    );

    it.each(['a chat', 'a team'])(
      'gives %s that continues no leave back',
      async (kind) => {
        const task = await seed();
        await linkCard(task.id, linkedToLinear());
        if (kind === 'a chat') {
          await service.start(task.id, start());
          await settleAndReturn(task.id);
        } else {
          await runTeamAndReturn(task.id);
        }
        const runId = kind === 'a chat' ? 'run-1' : 'wf-run-1';
        expect(await leaveOf(runId)).toBe(true);

        forTask.mockImplementationOnce(async () => {
          await tasks.unlinkTracker(task.id);
          return instructionParts([]);
        });
        await service.start(task.id, start());

        expect(await leaveOf(runId)).toBe(false);
      },
    );
  });

  describe('a card whose agent works on a server', () => {
    let links: MachineLinks;
    let unlinks: UnlinksThereService;
    const ask = vi.fn(async (_runId: string, _ask: unknown) => undefined);
    const told = (): unknown[] => ask.mock.calls.map(([, asked]) => asked);
    const reach = (state: 'ready' | 'no-answer'): void =>
      links.set({
        machines: [
          {
            id: 'a',
            name: 'A',
            geniroId: 'a-geniro',
            state,
            silentSince: null,
            port: 4000,
            session: 'a-session-of-twenty-characters',
          },
        ],
      });
    const TAKEN_BACK = {
      kind: 'taskInstructions',
      text: expect.stringContaining('The user unlinked this card'),
    };
    let task: { id: string };

    beforeEach(async () => {
      ask.mockReset();
      links = new MachineLinks();
      reach('ready');
      unlinks = new UnlinksThereService(
        em,
        tasks,
        taskDao,
        runDao,
        machineActs,
        links,
      );
      unlinks.onApplicationBootstrap();
      await library.agents.create({
        agent: {
          name: 'Rosa',
          role: 'Builds',
          agent: 'claude',
          approval: 'auto',
        },
        location: 'machine:a',
      });
      task = await seed({ agentKind: null });
      await taskDao.updateById(task.id, { agentId: 'rosa' }, em);
      await linkCard(task.id, linkedToLinear());
      machineRuns.add('agent-run-1', 'a');
      machineActs.use({ file: vi.fn(), act: vi.fn(), ask });
    });

    afterEach(() => unlinks.onModuleDestroy());

    it('starts nothing there from a folder its project has no more', async () => {
      await expect(
        service.start(
          task.id,
          start({ branch: undefined, folder: '/tmp/where-it-was' }),
        ),
      ).rejects.toMatchObject({ errorCode: 'RUN_PROJECT_MOVED' });
      expect(startAgentRun).not.toHaveBeenCalled();
    });

    it('has its leave taken back there by an Unlink, once', async () => {
      await service.start(task.id, start({ branch: undefined }));
      expect(told()).toEqual([]);

      await tasks.unlinkTracker(task.id);
      await unlinks.tell();
      await unlinks.tell();

      expect(told()).toEqual([TAKEN_BACK]);
    });

    it('holds up nothing on the board while the server keeps it waiting', async () => {
      await service.start(task.id, start({ branch: undefined }));
      const answer = Promise.withResolvers<undefined>();
      ask.mockReturnValueOnce(answer.promise);

      await tasks.unlinkTracker(task.id);
      await vi.waitFor(() => expect(told()).toHaveLength(1));
      await tasks.withCurrentCard(task.id, async (card) =>
        expect(card.trackerKind).toBeNull(),
      );
      answer.resolve(undefined);
    });

    it.each(['it was silent', 'it failed to take it'])(
      'is told once the server is back, when %s',
      async (what) => {
        await service.start(task.id, start({ branch: undefined }));
        if (what === 'it was silent') {
          reach('no-answer');
        } else {
          ask.mockRejectedValue(new Error('no answer'));
        }
        await tasks.unlinkTracker(task.id);
        await unlinks.tell();
        expect(told()).toHaveLength(what === 'it was silent' ? 0 : 2);
        ask.mockReset();

        reach('no-answer');
        reach('ready');
        await vi.waitFor(() => expect(told()).toEqual([TAKEN_BACK]));
      },
    );

    /** The server's next start stays under way, as while it clones, until let go. */
    const holdServerStart = (): (() => void) => {
      const create = startAgentRun.getMockImplementation()!;
      const clone = Promise.withResolvers<undefined>();
      startAgentRun.mockImplementationOnce(async (agentId, input) => {
        await clone.promise;
        return create(agentId, input);
      });
      return () => clone.resolve(undefined);
    };

    it('starts the next card while the server still clones for the first', async () => {
      const letGo = holdServerStart();
      const first = service.start(task.id, start({ branch: undefined }));
      await vi.waitFor(() => expect(startAgentRun).toHaveBeenCalledOnce());
      const second = await seed({ title: 'second' });

      await service.start(second.id, start());

      expect(createChat).toHaveBeenCalledOnce();
      letGo();
      await first;
    });

    it('counts a card against the autopilot cap from the moment it was picked', async () => {
      await arm({ cap: 1 });
      const letGo = holdServerStart();
      const first = service.start(task.id, {
        ...start({ branch: undefined }),
        startedBy: 'autopilot',
      });
      await vi.waitFor(() => expect(startAgentRun).toHaveBeenCalledOnce());
      const second = await seed({ title: 'second' });
      const next = (): Promise<unknown> =>
        service.start(second.id, { ...start(), startedBy: 'autopilot' });
      const atCap = {
        message: expect.stringContaining('is already running 1 of 1'),
      };

      await expect(next()).rejects.toMatchObject(atCap);
      letGo();
      await first;
      await expect(next()).rejects.toMatchObject(atCap);
      expect(createChat).not.toHaveBeenCalled();
    });

    it('goes through while the start still waits for the server, and is told to it after', async () => {
      const create = startAgentRun.getMockImplementation()!;
      startAgentRun.mockImplementationOnce(async (agentId, input) => {
        await tasks.unlinkTracker(task.id);
        return create(agentId, input);
      });

      await service.start(task.id, start({ branch: undefined }));

      await vi.waitFor(() => expect(told()).toEqual([TAKEN_BACK]));
    });
  });

  it('drops the label block from a continued thread whose labels were ALL removed', async () => {
    // The refresh must also SHRINK: a card that lost every label goes back to
    // the report ask alone, not to the block it was started with.
    forTask.mockResolvedValueOnce(instructionParts([aLabelInstruction()]));
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    forTask.mockResolvedValueOnce(instructionParts([]));
    let atSend: Run | null = null;
    sendMessage.mockImplementationOnce(async (runId: string) => {
      atSend = await new RunDao(orm.em.fork()).getById(runId);
    });

    await service.start(task.id, start());

    expect(createChat).not.toHaveBeenCalled();
    expect((atSend as Run | null)?.taskInstructions).not.toContain('## Label');
  });

  it('leaves the card where it was when a continued thread’s label lookup fails', async () => {
    // The lookup comes before the move to `in_progress`, so a failure has no
    // reservation to undo and no turn is sent on stale instructions. The spy
    // is what proves the card never MOVED: a lookup placed after the move
    // would still end in `todo`, via the failure branch's move back.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    forTask.mockRejectedValueOnce(new Error('database locked'));
    const moveStatus = vi.spyOn(tasks, 'moveStatus');

    await expect(service.start(task.id, start())).rejects.toThrow(
      'database locked',
    );

    expect(moveStatus).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect((await taskDao.getById(task.id))?.status).toBe('todo');
    moveStatus.mockRestore();
  });

  it('opens a NEW thread when the old one was deleted', async () => {
    // A card whose conversation the user threw away has nothing to continue,
    // and that is not an error — it is the ordinary way back to a fresh start.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    await runDao.hardDeleteIncludingSoftDeleted({ id: 'run-1' }, em);

    await service.start(task.id, start());

    expect(createChat).toHaveBeenCalledTimes(1);
  });

  it('opens a NEW thread when the old one is ARCHIVED', async () => {
    // An archived chat is inert by design — `sendMessage` refuses it with
    // `RUN_ARCHIVED` — so continuing into one would turn a press of Run into a
    // failure the user cannot act on from the board.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    const shelved = await runDao.getById('run-1');
    if (shelved) {
      shelved.archivedAt = new Date();
      await em.flush();
    }

    await service.start(task.id, start());

    expect(createChat).toHaveBeenCalledTimes(1);
  });

  it('opens a NEW thread when the card has been re-pointed at another agent', async () => {
    // The Agent control is settable per card, and a card that has run once
    // would otherwise keep running the CLI it was first started on — panel
    // showing the new one, every press continuing the old thread, and no way
    // out short of deleting the run.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    const row = await taskDao.getById(task.id);
    (row as Task).agentKind = 'cursor-agent';
    await em.flush();

    await service.start(task.id, start());

    expect(createChat).toHaveBeenCalledTimes(1);
    expect(createChat.mock.calls[0]?.[0]).toMatchObject({
      agentKind: 'cursor-agent',
    });
    expect(saidBy(sendMessage)).not.toContainEqual([
      'run-1',
      expect.anything(),
    ]);
  });

  it('starts a chat with only the approval its CLI offers', async () => {
    // A card saved with a mode its CLI no longer offers must still run.
    const task = await seed();
    offeredApproval.mockReturnValue(undefined);

    await service.start(task.id, start());

    expect(offeredApproval).toHaveBeenCalled();
    expect(createChat.mock.calls[0]?.[0]).toMatchObject({
      approval: undefined,
    });
  });

  it('forces the autopilot approval onto a thread it CONTINUES', async () => {
    // The deadlock the design calls non-negotiable, reached by the re-run path:
    // `ChatService` reads the mode off the RUN row and falls back to `ask`, so
    // an unattended turn resumed into a thread opened under any other mode
    // parks on a permission card forever — holding its slot and its worktree,
    // and invisible to the failure breaker, because parked is not failed.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    updateSettings.mockClear();

    await service.start(task.id, { ...start(), startedBy: 'autopilot' });

    expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    // EXACTLY that key and no other — not `objectContaining`, which is what let
    // the defect below through review. `updateSettings` branches on a key being
    // PRESENT, so an unresolved rung carried as an explicit null is an
    // instruction rather than silence.
    expect(updateSettings).toHaveBeenCalledWith('run-1', {
      approval: AUTOPILOT_APPROVAL,
      taskInstructions: expect.stringContaining(TASK_REPORT_INSTRUCTIONS),
    });
  });

  it('patches ONLY the task instructions when the card resolves no settings', async () => {
    // `configDir: null` is not "leave it alone": it reaches `moveToConfigDir`,
    // which refuses outright for a CLI that reads no config directory, so every
    // re-press on a cursor-agent card answered 400 — and `model: null` is a
    // CLEAR that takes the run's context window and model parameters with it.
    // This project names an agent and nothing else, so the patch carries the
    // card's own instructions and no settings key at all.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    updateSettings.mockClear();

    await service.start(task.id, start());

    expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    expect(updateSettings).toHaveBeenCalledWith('run-1', {
      taskInstructions: expect.stringContaining(TASK_REPORT_INSTRUCTIONS),
    });
  });

  it('sends ONLY the rungs that resolved, never the ones that did not', async () => {
    // The mixed case the two specs above cannot reach on their own: one field
    // set on the card leaves the other three unresolved, and each of those is
    // destructive if carried through as a null.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    const row = await taskDao.getById(task.id);
    (row as Task).effort = 'high';
    await em.flush();
    updateSettings.mockClear();

    await service.start(task.id, start());

    expect(updateSettings).toHaveBeenCalledWith('run-1', {
      effort: 'high',
      taskInstructions: expect.stringContaining(TASK_REPORT_INSTRUCTIONS),
    });
  });

  it('sends the two DESTRUCTIVE rungs when they resolve, and nothing else', async () => {
    // `model` and `configDir` are the pair whose presence carries a side
    // effect, so each needs a positive case of its own: with only the
    // absent-case and `effort` covered, a mistyped arm (`configDir:
    // target.model`) or a dropped `model` line would pass every other spec
    // here.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    const row = await taskDao.getById(task.id);
    (row as Task).model = 'opus';
    (row as Task).configDir = '/tmp/geniro-profile';
    await em.flush();
    updateSettings.mockClear();

    await service.start(task.id, start());

    expect(updateSettings).toHaveBeenCalledWith('run-1', {
      model: 'opus',
      configDir: '/tmp/geniro-profile',
      taskInstructions: expect.stringContaining(TASK_REPORT_INSTRUCTIONS),
    });
  });

  it('omits a model the run is ALREADY on', async () => {
    // `updateSettings` reads a present `model` as a CHANGE and clears the
    // run's context window and model parameters with it, so re-pressing Run on
    // an unchanged card would silently drop a `1m` window the user set inside
    // that thread. Sending the value is as destructive as sending a null here;
    // only leaving the key out is safe.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    const row = await taskDao.getById(task.id);
    (row as Task).model = 'opus';
    const runRow = await runDao.getById('run-1');
    (runRow as Run).model = 'opus';
    await em.flush();
    updateSettings.mockClear();

    await service.start(task.id, start());

    expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    expect(updateSettings).toHaveBeenCalledWith('run-1', {
      taskInstructions: expect.stringContaining(TASK_REPORT_INSTRUCTIONS),
    });
  });

  it('does NOT delete the run when continuing it fails', async () => {
    // The whole difference between `resume`'s failure branch and `abandon`:
    // this thread is the card's history, and a transient send failure is not a
    // reason to destroy the conversation, its items and its attachments.
    const task = await seed();
    await service.start(task.id, start());
    await settleAndReturn(task.id);
    sendMessage.mockRejectedValueOnce(new Error('agent refused'));

    await expect(service.start(task.id, start())).rejects.toThrow(
      'agent refused',
    );

    expect(deleteChat).not.toHaveBeenCalled();
    expect(await runDao.getById('run-1')).not.toBeNull();
    const stored = await taskDao.getById(task.id);
    expect(stored?.status).toBe('todo');
  });

  /** Run a team-targeted card once, settle it, and return it to `todo`. */
  const runTeamAndReturn = async (taskId: string): Promise<void> => {
    const row = await taskDao.getById(taskId);
    (row as Task).teamSlug = 'dev-team';
    await em.flush();
    await service.start(taskId, start());
    const finished = await runDao.getById('wf-run-1');
    if (finished) {
      finished.status = 'completed';
      await em.flush();
    }
    await tasks.moveStatus(taskId, { from: 'in_progress', to: 'todo' });
    createChat.mockClear();
    sendMessage.mockClear();
    startTeamRun.mockClear();
  };

  /**
   * What the boot reconcile leaves on a run the daemon's stop cut off: the
   * run `failed`, its `interrupted` error, and a `call_result` per call it
   * closed after that error.
   */
  const interrupt = async (
    runId: string,
    cause: string,
    calls: { callId: string; calleeNodeId: string; status: string }[] = [],
    monitorsCutOff = 0,
  ): Promise<void> => {
    const cutOff = await runDao.getById(runId);
    (cutOff as Run).status = 'failed';
    await em.flush();
    await itemDao.create({
      runId,
      seq: 1,
      kind: 'error',
      role: null,
      payload: JSON.stringify({
        message: 'run interrupted while it was running',
        interrupted: true,
        interruptCause: cause,
      }),
    });
    let seq = 2;
    for (const call of calls) {
      await itemDao.create({
        runId,
        seq: seq++,
        kind: 'call_result',
        role: null,
        payload: JSON.stringify({
          ...call,
          callerNodeId: 'manager',
          mode: 'async',
        }),
      });
    }
    for (let index = 0; index < monitorsCutOff; index += 1) {
      await itemDao.create({
        runId,
        seq: seq++,
        kind: 'system',
        role: null,
        payload: JSON.stringify({
          severity: 'info',
          message: `monitor m${index} ended: interrupted — geniro restarted`,
          monitors: [
            {
              id: `m${index}`,
              description: 'a check',
              event: 'end',
              end: { kind: 'interrupted' },
              lines: [],
              omitted: 0,
            },
          ],
        }),
      });
    }
  };

  describe('a team card run again', () => {
    it('continues the run it already has, with the user’s own words, and makes no second run', async () => {
      // Follow up and a second Run press both say they continue the card's
      // thread. A fresh run would make a second thread for one card and a team
      // with no memory of the first pass; the executor's own follow-up path
      // starts the settled run's trigger member again, every member resuming
      // its session.
      const task = await seed();
      await runTeamAndReturn(task.id);

      const continued = await service.start(
        task.id,
        start({ prompt: 'Now add the tests.', branch: 'geniro/task-1b' }),
      );

      expect(sendTeamMessage).toHaveBeenCalledTimes(1);
      expect(saidBy(sendTeamMessage)).toContainEqual([
        'wf-run-1',
        'Now add the tests.',
      ]);
      expect(startTeamRun).not.toHaveBeenCalled();
      expect(sendMessage).not.toHaveBeenCalled();
      expect(await runDao.count({ taskId: task.id })).toBe(1);
      // Everything else a start does still happens: the card is worked again
      // and names the run, with the worktree and branch this press prepared.
      expect(continued).toMatchObject({
        status: 'in_progress',
        runId: 'wf-run-1',
        branch: 'geniro/task-1b',
        worktreePath: worktree,
      });
      // Read on a fresh fork: this spec's own `em` still holds the card as the
      // helper above loaded it.
      const stored = await taskDao.getById(task.id, orm.em.fork());
      expect(stored?.status).toBe('in_progress');
      expect(stored?.runId).toBe('wf-run-1');
    });

    it('starts a new run when the card has been re-pointed at ANOTHER team', async () => {
      // Continuing would run the old team for good, with the panel showing
      // the new one and no way out short of deleting the run.
      const task = await seed();
      await runTeamAndReturn(task.id);
      const row = await taskDao.getById(task.id);
      (row as Task).teamSlug = 'review-team';
      await em.flush();

      const started = await service.start(task.id, start());

      expect(startTeamRun).toHaveBeenCalledTimes(1);
      expect(startTeamRun.mock.calls[0]?.[0]).toBe('review-team');
      expect(sendTeamMessage).not.toHaveBeenCalled();
      expect(started.runId).not.toBe('wf-run-1');
    });

    it('starts a new run when the card held a CHAT and now names a team', async () => {
      const task = await seed();
      await service.start(task.id, start());
      await settleAndReturn(task.id);
      const row = await taskDao.getById(task.id);
      (row as Task).teamSlug = 'dev-team';
      await em.flush();

      await service.start(task.id, start());

      expect(startTeamRun).toHaveBeenCalledTimes(1);
      expect(sendTeamMessage).not.toHaveBeenCalled();
    });

    it('returns the card and keeps the run when the send is refused', async () => {
      // `resume`'s rule: the run is the card's history, and a send that
      // failed (a pass still tearing down answers RUN_BUSY) destroys nothing.
      const task = await seed();
      await runTeamAndReturn(task.id);
      sendTeamMessage.mockRejectedValueOnce(new Error('RUN_BUSY'));

      await expect(service.start(task.id, start())).rejects.toThrow('RUN_BUSY');

      expect(deleteTeamRun).not.toHaveBeenCalled();
      expect(await runDao.getById('wf-run-1')).not.toBeNull();
      const stored = await taskDao.getById(task.id, orm.em.fork());
      expect(stored?.status).toBe('todo');
      expect(stored?.runId).toBe('wf-run-1');
    });

    it('continues an INTERRUPTED run without sending the card’s brief into it again', async () => {
      snapshotApprovals = { 'dev-team': 'auto' };
      const task = await seed({
        title: 'Fix the cap',
        description: 'Off by one.',
      });
      await runTeamAndReturn(task.id);
      await interrupt('wf-run-1', 'quit');

      await service.start(task.id, start({ startedBy: 'autopilot' }));

      expect(startTeamRun).not.toHaveBeenCalled();
      expect(sendTeamMessage).toHaveBeenCalledTimes(1);
      const sent = sendTeamMessage.mock.calls[0]?.[1] as string;
      expect(sent).not.toContain('Off by one.');
      expect(sent).toMatch(
        /^\[geniro\] The app was quit while you were working\. That stop was geniro's, not the user's/,
      );
    });

    it('continues a run whose interruption the monitor sweep wrote after, with the note naming the closed call', async () => {
      snapshotApprovals = { 'dev-team': 'auto' };
      const task = await seed({
        title: 'Fix the cap',
        description: 'Off by one.',
      });
      await runTeamAndReturn(task.id);
      await interrupt(
        'wf-run-1',
        'quit',
        [{ callId: 'call-21', calleeNodeId: 'engineer', status: 'error' }],
        1,
      );

      await service.start(task.id, start({ startedBy: 'autopilot' }));

      const sent = sendTeamMessage.mock.calls[0]?.[1] as string;
      expect(sent).not.toContain('Off by one.');
      expect(sent).toMatch(
        /^\[geniro\] The app was quit while you were working\./,
      );
      expect(sent).toContain('Failed and not continued: call-21 (engineer)');
    });

    it('sends the brief again to a run that failed for real after an interruption was continued', async () => {
      const task = await seed({
        title: 'Fix the cap',
        description: 'Off by one.',
      });
      await runTeamAndReturn(task.id);
      await interrupt('wf-run-1', 'quit');
      await itemDao.create({
        runId: 'wf-run-1',
        seq: 10,
        kind: 'error',
        role: null,
        payload: JSON.stringify({
          message: 'the CLI exited with code 1',
        }),
      });

      await service.start(task.id, start());

      expect(saidBy(sendTeamMessage)).toContainEqual([
        'wf-run-1',
        'Fix the cap\n\nOff by one.',
      ]);
    });

    it.each(['user', 'autopilot'] as const)(
      'goes on in a run whose own team still asks, every member put in auto first, when the start is by %s',
      async (startedBy) => {
        snapshotApprovals = { 'dev-team': 'ask' };
        const task = await seed();
        await runTeamAndReturn(task.id);

        await service.start(task.id, start({ startedBy }));

        expect(startTeamRun).not.toHaveBeenCalled();
        expect(putMembersInAuto).toHaveBeenCalledWith('wf-run-1');
        expect(saidBy(sendTeamMessage)).toContainEqual(['wf-run-1', 'ship it']);
        expect(sendTeamMessage.mock.calls.at(-1)?.at(-1)).toBe(
          startedBy === 'user',
        );
        expect(putMembersInAuto.mock.invocationCallOrder[0]!).toBeLessThan(
          sendTeamMessage.mock.invocationCallOrder[0]!,
        );
      },
    );

    it('tells the executor which team runs a card started: its own and an earlier one, never an attached thread, a promoted chat or a run of no card', async () => {
      service.onModuleInit();
      const task = await seed();
      await runTeamAndReturn(task.id);
      const answer = async (patch: Partial<Run> = {}) =>
        startedByCard({
          ...(await runDao.getById('wf-run-1', orm.em.fork()))!,
          ...patch,
        });

      expect(await answer()).toBe(true);
      expect(await answer({ id: 'an-earlier-run' })).toBe(true);
      expect(await answer({ taskId: null })).toBe(false);
      expect(await answer({ teamOrigin: 'chat' })).toBe(false);

      const row = await taskDao.getById(task.id);
      (row as Task).runAttachedAt = new Date();
      await em.flush();
      expect(await answer()).toBe(false);
      (row as Task).runAttachedAt = null;
      await em.flush();
      expect(
        await answer({
          taskInstructions: composeTaskInstructions(null, 'team', {
            identifier: null,
            title: 'ship it',
          }),
        }),
      ).toBe(false);
    });

    it('sends nothing and puts the card back when its run’s members cannot be put in auto', async () => {
      const task = await seed();
      await runTeamAndReturn(task.id);
      putMembersInAuto.mockRejectedValueOnce(new Error('not in auto'));

      await expect(service.start(task.id, start())).rejects.toThrow(
        'not in auto',
      );

      expect(sendTeamMessage).not.toHaveBeenCalled();
      const stored = await taskDao.getById(task.id, orm.em.fork());
      expect(stored?.status).toBe('todo');
    });

    it('starts the AUTOPILOT a new run when the run’s own team cannot be read', async () => {
      const task = await seed();
      await runTeamAndReturn(task.id);

      await service.start(task.id, start({ startedBy: 'autopilot' }));

      expect(sendTeamMessage).not.toHaveBeenCalled();
      expect(startTeamRun).toHaveBeenCalledTimes(1);
    });
  });

  it('refuses to send a chat message into a TEAM run', async () => {
    // The card is re-pointed at an agent AFTER a team run, so the press now
    // resolves to the agent arm while the run it holds is still a team
    // run. `sendMessage` is guarded by `assertChatRun` and would answer
    // `NOT_A_CHAT_RUN`, leaving the card permanently un-runnable.
    //
    // The row carries an `agentKind` as well, which a team run does not
    // normally have: without it the agent-match disqualifier one line below
    // already refuses this run, and the `teamId` clause — the one this
    // test exists for — is never reached.
    const task = await seed();
    await runTeamAndReturn(task.id);
    const graphRun = await runDao.getById('wf-run-1');
    if (graphRun) {
      graphRun.agentKind = 'claude';
      await em.flush();
    }
    const row = await taskDao.getById(task.id);
    (row as Task).teamSlug = null;
    await em.flush();

    await service.start(task.id, start());

    expect(createChat).toHaveBeenCalledTimes(1);
    expect(saidBy(sendMessage)).not.toContainEqual([
      'wf-run-1',
      expect.anything(),
    ]);
  });

  it('carries the press’s own words into a NEW thread’s brief', async () => {
    const task = await seed({
      title: 'Fix the cap',
      description: 'Off by one.',
    });

    await service.start(task.id, start({ prompt: 'Start with the parser.' }));

    expect(saidBy(sendMessage)).toContainEqual([
      'run-1',
      'Fix the cap\n\nOff by one.\n\nStart with the parser.',
    ]);
  });

  it('returns the card to where it was when the chat cannot be created', async () => {
    const task = await seed();
    createChat.mockRejectedValueOnce(new Error('no such agent'));

    await expect(service.start(task.id, start())).rejects.toThrow(
      'no such agent',
    );

    // The move is the reservation, so a start that fails must undo it — a card
    // left in `in_progress` with no run is one no board can start again.
    const stored = await taskDao.getById(task.id);
    expect(stored?.status).toBe('todo');
    expect(stored?.runId).toBeNull();
    expect(stored?.worktreePath).toBeNull();
  });

  it('returns the card when the opening message fails, keeping nothing half-started', async () => {
    const task = await seed();
    sendMessage.mockRejectedValueOnce(new Error('agent refused'));

    await expect(service.start(task.id, start())).rejects.toThrow(
      'agent refused',
    );

    const stored = await taskDao.getById(task.id);
    expect(stored?.status).toBe('todo');
    expect(stored?.runId).toBeNull();
  });

  /**
   * A card that has already been worked in `run-1`, settled and back in To
   * do — the state a card is routinely in when its target is changed.
   */
  const workedOnce = async () => {
    const task = await seed();
    await service.start(task.id, start());
    const earlier = await runDao.getById('run-1');
    if (earlier) {
      earlier.status = 'completed';
      await em.flush();
    }
    await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
    createChat.mockClear();
    sendMessage.mockClear();
    return task;
  };

  /** The card's edge, read through a FRESH fork — the spec's own `em` caches. */
  const edgeOf = async (taskId: string) => {
    const stored = await taskDao.getById(taskId, orm.em.fork());
    return {
      status: stored?.status,
      runId: stored?.runId,
      branch: stored?.branch,
      worktreePath: stored?.worktreePath,
    };
  };

  // `run-1` still names the card through `Run.taskId`, so nulling the card's
  // end left a conversation claiming a card that had forgotten it — and the
  // next press opened a second thread beside it.
  it('keeps the card’s earlier thread when a start fails before making a run', async () => {
    const task = await workedOnce();
    const row = await taskDao.getById(task.id);
    (row as Task).teamSlug = 'deleted-from-the-library';
    await em.flush();
    startTeamRun.mockRejectedValueOnce(new Error('TEAM_NOT_FOUND'));

    await expect(
      service.start(task.id, start({ branch: 'geniro/other' })),
    ).rejects.toThrow('TEAM_NOT_FOUND');

    expect(await edgeOf(task.id)).toEqual({
      status: 'todo',
      runId: 'run-1',
      branch: 'geniro/task-1',
      worktreePath: worktree,
    });
  });

  it('puts the earlier thread back when a start fails after writing its own', async () => {
    const task = await workedOnce();
    // Another agent, so the press opens a NEW thread rather than continuing
    // `run-1` — and records it on the card before the send that fails.
    const row = await taskDao.getById(task.id);
    (row as Task).agentKind = 'cursor-agent';
    await em.flush();
    sendMessage.mockRejectedValueOnce(new Error('agent refused'));

    await expect(
      service.start(task.id, start({ branch: 'geniro/other' })),
    ).rejects.toThrow('agent refused');

    expect(deleteChat).toHaveBeenCalledWith('run-2');
    expect(await edgeOf(task.id)).toEqual({
      status: 'todo',
      runId: 'run-1',
      branch: 'geniro/task-1',
      worktreePath: worktree,
    });
  });

  // The restore re-checks `worktreePath` exists, so it can throw on its own —
  // and a card left in `in_progress` is refused by the very guard that
  // protects a live run, which is worse than a lost link.
  it('still returns the card to its column when putting the thread back fails', async () => {
    const task = await workedOnce();
    const row = await taskDao.getById(task.id);
    (row as Task).agentKind = 'cursor-agent';
    await em.flush();
    sendMessage.mockRejectedValueOnce(new Error('agent refused'));
    const real = tasks.update.bind(tasks);
    const update = vi
      .spyOn(tasks, 'update')
      .mockImplementationOnce(real)
      .mockRejectedValueOnce(new Error('INVALID_WORKTREE_PATH'))
      .mockImplementation(real);

    await expect(service.start(task.id, start())).rejects.toThrow(
      'agent refused',
    );

    expect(update).toHaveBeenCalledTimes(2);
    expect((await edgeOf(task.id)).status).toBe('todo');
    update.mockRestore();
  });

  it('refuses when neither the request nor the project names an agent', async () => {
    const bare = await projectDao.create({
      name: 'No agent',
      folder: '/tmp/geniro-task-runs-bare',
    });
    const task = await tasks.create({ projectId: bare.id, title: 'orphan' });
    await tasks.moveStatus(task.id, { from: 'backlog', to: 'todo' });

    await expect(service.start(task.id, start())).rejects.toMatchObject({
      message: expect.stringContaining('no agent or team'),
    });
    expect(createChat).not.toHaveBeenCalled();
  });

  it('refuses a SECOND start that arrives while the first is still in flight', async () => {
    const task = await seed();
    // `moveStatus` reads and then writes across an await, so two requests
    // arriving together can both find the card in `todo` and both pass it.
    // The synchronous claim is what closes that window, and losing the race
    // means two agents in two worktrees on one card.
    let release: (() => void) | undefined;
    createChat.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          release = () => {
            resolve(runWire('run-1'));
          };
        }),
    );

    const first = service.start(task.id, start());
    await expect(service.start(task.id, start())).rejects.toMatchObject({
      message: expect.stringContaining('already starting a run'),
    });

    // Release only once the first start has actually reached `createChat` —
    // it awaits the card read and the status move before it gets there.
    while (createChat.mock.calls.length === 0) {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    }
    release?.();
    await first.catch(() => undefined);
    expect(createChat).toHaveBeenCalledTimes(1);
  });

  // ── The autopilot's own bounds ─────────────────────────────────────────────
  //
  // The queue route narrows its handout to the free slots, and that is a
  // convenience: nothing obliges a conductor to ask. These pin the refusal at
  // the place the run is actually made.

  const arm = async (patch: {
    cap?: number;
    streak?: number;
  }): Promise<void> => {
    const project = await projectDao.getById(projectId, em);
    if (patch.cap !== undefined) {
      (project as Project).autopilotMaxConcurrent = patch.cap;
    }
    if (patch.streak !== undefined) {
      (project as Project).autopilotFailureStreak = patch.streak;
    }
    await em.flush();
  };

  it('refuses an autopilot start once the project is at its cap', async () => {
    await arm({ cap: 1 });
    const working = await seed({ title: 'working' });
    await service.start(working.id, start());
    const next = await seed({ title: 'next' });

    await expect(
      service.start(next.id, { ...start(), startedBy: 'autopilot' }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('is already running 1 of 1'),
    });
  });

  // The cap bounds a TIMER, not the person. Refusing them here would also mean
  // they could not run anything while the autopilot held every slot.
  it('lets a person start past the cap the autopilot is held to', async () => {
    await arm({ cap: 1 });
    const working = await seed({ title: 'working' });
    await service.start(working.id, start());
    const next = await seed({ title: 'next' });

    const started = await service.start(next.id, start());

    expect(started.status).toBe('in_progress');
  });

  it('refuses an autopilot start while the breaker is open', async () => {
    await arm({ streak: PROJECT_FAILURE_BREAKER_THRESHOLD });
    const task = await seed();

    await expect(
      service.start(task.id, { ...start(), startedBy: 'autopilot' }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('re-arm it'),
    });
  });

  it('refuses an autopilot start while a usage limit stands, and lets a person start', async () => {
    const row = await projectDao.getById(projectId, em);
    (row as Project).autopilotLimitUntil = new Date(Date.now() + 60_000);
    await em.flush();
    const task = await seed();

    await expect(
      service.start(task.id, { ...start(), startedBy: 'autopilot' }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('usage limit'),
    });

    const started = await service.start(task.id, start());

    expect(started.status).toBe('in_progress');
  });

  // How a user checks that whatever broke is fixed, before re-arming.
  it('lets a person start while the breaker is open', async () => {
    await arm({ streak: PROJECT_FAILURE_BREAKER_THRESHOLD });
    const task = await seed();

    const started = await service.start(task.id, start());

    expect(started.status).toBe('in_progress');
  });

  // The race neither the per-card claim nor the status compare-and-set can
  // see: two conductors picking two DIFFERENT cards, both counting a free
  // slot, both starting. Only serializing a project's starts closes it.
  it('keeps two simultaneous autopilot starts inside a cap of one', async () => {
    await arm({ cap: 1 });
    const first = await seed({ title: 'first' });
    const second = await seed({ title: 'second' });

    const settled = await Promise.allSettled([
      service.start(first.id, { ...start(), startedBy: 'autopilot' }),
      service.start(second.id, { ...start(), startedBy: 'autopilot' }),
    ]);

    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(createChat).toHaveBeenCalledTimes(1);
    const inProgress = (await taskDao.listForProject(projectId)).filter(
      (task) => task.status === 'in_progress',
    );
    expect(inProgress).toHaveLength(1);
  });

  describe('a card whose start fails', () => {
    /** The titles of To do, in the order the board draws them. */
    const todoOrder = async (): Promise<string[]> =>
      (await tasks.listForProject(projectId))
        .filter((card) => card.status === 'todo')
        .map((card) => card.title);

    /** Two cards that wait behind the one under test. */
    const withTwoBehind = async (): Promise<void> => {
      await seed({ title: 'second' });
      await seed({ title: 'third' });
    };

    it('keeps its place in To do when the chat cannot be created', async () => {
      const first = await seed({ title: 'first' });
      await withTwoBehind();
      createChat.mockRejectedValueOnce(new Error('no such agent'));

      await expect(service.start(first.id, start())).rejects.toThrow(
        'no such agent',
      );

      expect(await todoOrder()).toEqual(['first', 'second', 'third']);
    });

    it('keeps its place in Failed when a card is pressed there', async () => {
      const first = await seed({ title: 'first' });
      const second = await seed({ title: 'second' });
      await tasks.moveStatus(first.id, { from: 'todo', to: 'in_progress' });
      await tasks.moveStatus(first.id, { from: 'in_progress', to: 'failed' });
      await tasks.moveStatus(second.id, { from: 'todo', to: 'in_progress' });
      await tasks.moveStatus(second.id, { from: 'in_progress', to: 'failed' });
      createChat.mockRejectedValueOnce(new Error('no such agent'));

      await expect(
        service.start(first.id, start({ from: 'failed' })),
      ).rejects.toThrow('no such agent');

      const failed = (await tasks.listForProject(projectId)).filter(
        (card) => card.status === 'failed',
      );
      expect(failed.map((card) => card.title)).toEqual(['first', 'second']);
    });

    it('sends a card the AUTOPILOT could not start to the end of To do, so the next card is handed out', async () => {
      const first = await seed({ title: 'first' });
      await withTwoBehind();
      createChat.mockRejectedValueOnce(new Error('no such agent'));

      await expect(
        service.start(first.id, start({ startedBy: 'autopilot' })),
      ).rejects.toThrow('no such agent');

      expect(await todoOrder()).toEqual(['second', 'third', 'first']);
    });

    it('sends a card the AUTOPILOT could not continue in its own thread to the end of To do', async () => {
      const first = await workedOnce();
      await withTwoBehind();
      sendMessage.mockRejectedValueOnce(new Error('agent refused'));

      await expect(
        service.start(first.id, start({ startedBy: 'autopilot' })),
      ).rejects.toThrow('agent refused');

      expect(await todoOrder()).toEqual(['second', 'third', 'ship it']);
    });

    it('sends a card the AUTOPILOT could not continue in its own team run to the end of To do', async () => {
      snapshotApprovals = { 'dev-team': 'auto' };
      const first = await seed({ title: 'first' });
      await runTeamAndReturn(first.id);
      await withTwoBehind();
      sendTeamMessage.mockRejectedValueOnce(new Error('RUN_BUSY'));

      await expect(
        service.start(first.id, start({ startedBy: 'autopilot' })),
      ).rejects.toThrow('RUN_BUSY');

      expect(await todoOrder()).toEqual(['second', 'third', 'first']);
    });
  });

  describe('a card whose folder is changed while it is being started', () => {
    const PROJECT = '/tmp/geniro-task-runs-spec';
    const sent = (folder: string): StartTaskRun =>
      startTaskRunSchema.parse({ ...start(), folder });

    it.each<[string, { project?: string; card?: string }]>([
      ['its project was given another', { project: '/tmp/geniro-moved' }],
      ['the card was given one of its own', { card: '/tmp/geniro-moved' }],
    ])(
      'starts nothing in a copy of the old folder once %s, and can be started again',
      async (_, { project, card }) => {
        const task = await seed();
        if (project !== undefined) {
          await projectDao.updateById(projectId, { folder: project }, em);
        }
        await taskDao.updateById(task.id, { folder: card ?? null }, em);

        await expect(
          service.start(task.id, sent(PROJECT)),
        ).rejects.toMatchObject({
          errorCode: 'RUN_PROJECT_MOVED',
          statusCode: 409,
        });
        expect(createChat).not.toHaveBeenCalled();
        expect((await tasks.get(task.id)).status).toBe('todo');

        await service.start(task.id, sent('/tmp/geniro-moved'));
        expect(createChat).toHaveBeenCalledTimes(1);
      },
    );

    it('goes on in the copy an earlier run worked in, though the project has another folder', async () => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-begun-')));
      const repo = join(root, 'repo');
      const plain = join(root, 'plain');
      mkdirSync(join(repo, '.git'), { recursive: true });
      mkdirSync(plain);
      try {
        const task = await seed();
        linkWorktree(repo, worktree);
        await taskDao.updateById(task.id, { worktreePath: worktree }, em);
        await projectDao.updateById(projectId, { folder: plain }, em);

        await service.start(task.id, startTaskRunSchema.parse(start()));

        expect(createChat.mock.calls[0]![0]).toMatchObject({ cwd: worktree });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('goes by the folder the card names, whatever its project has', async () => {
      const task = await seed();
      await taskDao.updateById(task.id, { folder: '/tmp/geniro-own' }, em);
      await projectDao.updateById(
        projectId,
        { folder: '/tmp/geniro-moved' },
        em,
      );

      await service.start(task.id, sent('/tmp/geniro-own'));

      expect(createChat).toHaveBeenCalledTimes(1);
    });
  });

  describe('a card its user STOPPED', () => {
    const stop = async (taskId: string): Promise<void> => {
      await taskDao.setStoppedAt(taskId, new Date(), em);
    };
    const stoppedAtOf = async (taskId: string): Promise<Date | null> =>
      (await taskDao.getById(taskId, orm.em.fork()))?.stoppedAt ?? null;

    it('refuses an AUTOPILOT start — the queue’s hold is the fast answer, this is the line', async () => {
      const task = await seed();
      await stop(task.id);

      await expect(
        service.start(task.id, { ...start(), startedBy: 'autopilot' }),
      ).rejects.toMatchObject({
        message: expect.stringContaining('stopped by its user'),
      });
      expect(createChat).not.toHaveBeenCalled();
      expect(await stoppedAtOf(task.id)).toBeInstanceOf(Date);
    });

    it('holds a card a crash cut off the same way, until a Run press clears it', async () => {
      const task = await seed();
      await taskDao.setStoppedAt(task.id, new Date(), em, 'crash');

      await expect(
        service.start(task.id, { ...start(), startedBy: 'autopilot' }),
      ).rejects.toMatchObject({
        message: expect.stringContaining(
          'the daemon crashed while its agent was working',
        ),
      });
      expect(createChat).not.toHaveBeenCalled();

      await service.start(task.id, start());

      const after = await taskDao.getById(task.id, orm.em.fork());
      expect(after?.stoppedAt).toBeNull();
      expect(after?.interruptedBy).toBeNull();
    });

    it('stays stopped when the press that would have restarted it failed', async () => {
      // Nothing the user asked for has happened yet, so the card is not the
      // autopilot's to take.
      const task = await seed();
      await stop(task.id);
      sendMessage.mockRejectedValueOnce(new Error('agent refused'));

      await expect(service.start(task.id, start())).rejects.toThrow(
        'agent refused',
      );

      expect(await stoppedAtOf(task.id)).toBeInstanceOf(Date);
    });
  });

  describe('a card whose run finished', () => {
    const finishRun = async (runId: string): Promise<void> => {
      const run = await runDao.getById(runId);
      (run as Run).status = 'completed';
      await em.flush();
    };
    const setIntake = async (status: 'todo' | 'in_progress'): Promise<void> => {
      const project = await projectDao.getById(projectId);
      (project as Project).autopilotIntakeStatus = status;
      await em.flush();
    };

    it('refuses an AUTOPILOT start of a card in an in_progress intake, and sends nothing into its thread', async () => {
      await setIntake('in_progress');
      const task = await seed();
      await service.start(task.id, start({ from: 'todo' }));
      await finishRun('run-1');
      createChat.mockClear();
      sendMessage.mockClear();

      await expect(
        service.start(task.id, {
          ...start({ from: 'in_progress' }),
          startedBy: 'autopilot',
        }),
      ).rejects.toMatchObject({ errorCode: 'TASK_FINISHED' });

      expect(createChat).not.toHaveBeenCalled();
      expect(sendMessage).not.toHaveBeenCalled();
      expect((await tasks.get(task.id)).status).toBe('in_progress');
    });

    it('still continues the same thread when a Run press starts it from an in_progress intake', async () => {
      await setIntake('in_progress');
      const task = await seed();
      await service.start(task.id, start({ from: 'todo' }));
      await finishRun('run-1');
      createChat.mockClear();
      sendMessage.mockClear();

      await expect(
        service.start(task.id, start({ from: 'in_progress' })),
      ).resolves.toMatchObject({ status: 'in_progress', runId: 'run-1' });

      expect(createChat).not.toHaveBeenCalled();
      expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    });

    it('lets the AUTOPILOT continue a finished card that is back in todo, as it always did', async () => {
      await setIntake('todo');
      const task = await seed();
      await service.start(task.id, start());
      await finishRun('run-1');
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
      createChat.mockClear();
      sendMessage.mockClear();

      await expect(
        service.start(task.id, { ...start(), startedBy: 'autopilot' }),
      ).resolves.toMatchObject({ status: 'in_progress', runId: 'run-1' });

      expect(createChat).not.toHaveBeenCalled();
      expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    });
  });

  describe('a card attach_task linked to a running thread', () => {
    /** A card started on its thread, which has finished: the state an attach starts from. */
    const linkedAndFinished = async (approval: Run['approval'] = null) => {
      const task = await seed();
      await service.start(task.id, start({ from: 'todo' }));
      const run = await runDao.getById('run-1');
      (run as Run).status = 'completed';
      (run as Run).approval = approval;
      const row = await taskDao.getById(task.id);
      (row as Task).runAttachedAt = new Date();
      await em.flush();
      createChat.mockClear();
      sendMessage.mockClear();
      updateSettings.mockClear();
      return task;
    };

    it('continues the attached thread on a Run press, with no new run, and names the card in its instructions', async () => {
      const task = await linkedAndFinished();
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await expect(
        service.start(task.id, start({ from: 'todo' })),
      ).resolves.toMatchObject({ status: 'in_progress', runId: 'run-1' });

      expect(createChat).not.toHaveBeenCalled();
      expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
      expect(updateSettings).toHaveBeenCalledWith('run-1', {
        taskInstructions: expect.stringContaining(
          'This thread was attached to the board card',
        ),
      });
    });

    it('writes the card’s block on the server an attached thread works on, and puts the card back while it is silent', async () => {
      const task = await linkedAndFinished();
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
      machineRuns.add('run-1', 'dev');
      const ask = vi.fn(
        async (_runId: string, _ask: unknown): Promise<undefined> => {
          throw new Error('not answering');
        },
      );
      machineActs.use({ file: vi.fn(), act: vi.fn(), ask });

      await expect(
        service.start(task.id, start({ from: 'todo' })),
      ).rejects.toThrow('not answering');
      expect((await taskDao.getById(task.id, orm.em.fork()))?.status).toBe(
        'todo',
      );

      ask.mockReset();
      ask.mockImplementation(async () => undefined);
      await service.start(task.id, start({ from: 'todo' }));

      expect(ask.mock.calls.map(([, asked]) => asked)).toEqual([
        {
          kind: 'taskInstructions',
          text: expect.stringContaining(
            'This thread was attached to the board card',
          ),
        },
        expect.objectContaining({ kind: 'message' }),
      ]);
      expect(updateSettings).not.toHaveBeenCalled();
    });

    it('tells the attached thread of the issue tracker its card is linked to', async () => {
      const task = await linkedAndFinished();
      await linkCard(task.id, linkedToLinear());
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await service.start(task.id, start({ from: 'todo' }));

      expect(updateSettings).toHaveBeenCalledWith('run-1', {
        taskInstructions: expect.stringContaining(
          'https://linear.app/acme/issue/ENG-142/slug',
        ),
      });
    });

    it('sends a card the AUTOPILOT could not continue in its attached thread to the end of To do', async () => {
      const task = await linkedAndFinished('auto');
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
      await seed({ title: 'second' });
      await seed({ title: 'third' });
      sendMessage.mockRejectedValueOnce(new Error('agent refused'));

      await expect(
        service.start(task.id, start({ from: 'todo', startedBy: 'autopilot' })),
      ).rejects.toThrow('agent refused');

      const todo = (await tasks.listForProject(projectId)).filter(
        (card) => card.status === 'todo',
      );
      expect(todo.map((card) => card.title)).toEqual([
        'second',
        'third',
        'ship it',
      ]);
    });

    it('refuses an AUTOPILOT continuation of an attached thread that is not in auto, and leaves the card in its column', async () => {
      const task = await linkedAndFinished(null);
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await expect(
        service.start(task.id, {
          ...start({ from: 'todo' }),
          startedBy: 'autopilot',
        }),
      ).rejects.toMatchObject({ errorCode: 'TASK_ATTACHED_RUN_ASKS' });

      expect(sendMessage).not.toHaveBeenCalled();
      expect(updateSettings).not.toHaveBeenCalled();
      expect((await tasks.get(task.id)).status).toBe('todo');
    });

    it('leaves an attached TEAM thread its own modes: a Run press goes on in it as it is, the autopilot leaves one that asks alone', async () => {
      snapshotApprovals = { 'dev-team': 'ask' };
      const task = await seed();
      await runTeamAndReturn(task.id);
      const row = await taskDao.getById(task.id);
      (row as Task).runAttachedAt = new Date();
      await em.flush();

      await expect(
        service.start(task.id, start({ startedBy: 'autopilot' })),
      ).rejects.toMatchObject({ errorCode: 'TASK_ATTACHED_RUN_ASKS' });
      expect(sendTeamMessage).not.toHaveBeenCalled();

      await service.start(task.id, start());

      expect(saidBy(sendTeamMessage)).toContainEqual(['wf-run-1', 'ship it']);
      expect(putMembersInAuto).not.toHaveBeenCalled();
    });

    it('lets the AUTOPILOT continue an attached thread that is in auto', async () => {
      const task = await linkedAndFinished('auto');
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await expect(
        service.start(task.id, {
          ...start({ from: 'todo' }),
          startedBy: 'autopilot',
        }),
      ).resolves.toMatchObject({ status: 'in_progress', runId: 'run-1' });

      expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    });

    it('continues an attached thread that has never had a turn instead of calling it already running', async () => {
      const task = await linkedAndFinished();
      await runDao.updateById('run-1', { status: 'pending' }, em);
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await expect(
        service.start(task.id, start({ from: 'todo' })),
      ).resolves.toMatchObject({ status: 'in_progress', runId: 'run-1' });

      expect(createChat).not.toHaveBeenCalled();
      expect(saidBy(sendMessage)).toContainEqual(['run-1', 'ship it']);
    });

    it('still refuses a Run press while the attached thread is working', async () => {
      const task = await linkedAndFinished();
      await runDao.updateById('run-1', { status: 'running' }, em);
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await expect(
        service.start(task.id, start({ from: 'todo' })),
      ).rejects.toMatchObject({ errorCode: 'TASK_ALREADY_RUNNING' });

      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('drops the link to an archived thread, and starts the card as any other', async () => {
      const task = await linkedAndFinished();
      await runDao.updateById('run-1', { archivedAt: new Date() }, em);
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });

      await service.start(task.id, start({ from: 'todo' }));

      expect(createChat).toHaveBeenCalledTimes(1);
      expect(saidBy(sendMessage)).not.toContainEqual([
        'run-1',
        expect.anything(),
      ]);
      expect(
        (await taskDao.getById(task.id, orm.em.fork()))?.runAttachedAt,
      ).toBeNull();
    });
  });

  describe('a card the command center asked to start', () => {
    it('settles the request when its run starts, and announces the card once with it gone', async () => {
      const task = await seed();
      await taskDao.setStartRequest(
        task.id,
        {
          requestedAt: new Date(),
          byRunId: 'manager-run',
          approvedAt: new Date(),
        },
        em,
      );
      const announce = vi.spyOn(tasks, 'announceInPlace');

      const wire = await service.start(task.id, {
        ...start(),
        startedBy: 'manager',
      });

      expect(wire.startRequest).toBeNull();
      expect((await tasks.get(task.id)).startRequest).toBeNull();
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce.mock.calls[0]![0]).toMatchObject({ id: task.id });
    });
  });

  describe('a card whose worktree the autopilot could not prepare', () => {
    const failureOf = async (
      taskId: string,
    ): Promise<{ at: Date | null; reason: string | null }> => {
      const task = await taskDao.getById(taskId, orm.em.fork());
      return {
        at: task?.prepareFailedAt ?? null,
        reason: task?.prepareFailedReason ?? null,
      };
    };

    it.each([
      ['a Run press', {}],
      ['a later autopilot start', { startedBy: 'autopilot' as const }],
    ])('forgets the failure once %s has started it', async (_, by) => {
      const task = await seed();
      await taskDao.setPrepareFailure(
        task.id,
        {
          at: new Date(),
          reason: "fatal: 'x' is already used by worktree",
          cause: 'worktree',
        },
        em,
      );

      await service.start(task.id, { ...start(), ...by });

      expect(await failureOf(task.id)).toEqual({ at: null, reason: null });
    });

    it('keeps the failure when the start that would have cleared it failed', async () => {
      const task = await seed();
      await taskDao.setPrepareFailure(
        task.id,
        { at: new Date(), reason: 'fatal: nope', cause: 'worktree' },
        em,
      );
      sendMessage.mockRejectedValueOnce(new Error('agent refused'));

      await expect(service.start(task.id, start())).rejects.toThrow(
        'agent refused',
      );

      expect((await failureOf(task.id)).reason).toBe('fatal: nope');
    });
  });

  describe('a card that works in the current checkout', () => {
    let repo: string;

    beforeEach(async () => {
      repo = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-checkout-')));
      await onBranch('feature/login');
      await projectDao.updateById(
        projectId,
        { folder: repo, createWorktree: false },
        em,
      );
      createChat.mockImplementation(
        async (input: {
          taskId?: string;
          cwd?: string;
          workplace?: Run['workplace'];
          taskInstructions?: string;
        }) => {
          const run = await runDao.create({
            status: 'running',
            agentKind: 'claude',
            cwd: input.cwd ?? null,
            taskId: input.taskId ?? null,
            workplace: input.workplace ?? null,
            taskInstructions: input.taskInstructions ?? null,
          });
          return runWire(run.id);
        },
      );
    });
    afterEach(() => {
      rmSync(repo, { recursive: true, force: true });
    });

    const onBranch = async (branch: string): Promise<void> => {
      mkdirSync(join(repo, '.git'), { recursive: true });
      writeFileSync(join(repo, '.git', 'HEAD'), `ref: refs/heads/${branch}\n`);
    };
    const card = async (title = 'ship it') => {
      const task = await tasks.create({
        projectId,
        title,
        agentKind: 'claude',
      });
      await tasks.moveStatus(task.id, { from: 'backlog', to: 'todo' });
      return task;
    };
    const inCheckout = (over: Partial<StartTaskRun> = {}): StartTaskRun => ({
      from: 'todo',
      checkout: true,
      startDirty: false,
      ...over,
    });
    const chatIn = async (cwd: string, status: Run['status'] = 'running') =>
      runDao.create({ status, agentKind: 'claude', cwd, title: 'Fix login' });

    it.each(['user', 'autopilot', 'manager'] as const)(
      "a start by %s works in the project's folder on its own branch, and tells the agent to make neither",
      async (startedBy) => {
        const task = await card();

        const started = await service.start(task.id, inCheckout({ startedBy }));

        expect(started).toMatchObject({
          status: 'in_progress',
          worktreePath: repo,
          branch: 'feature/login',
          workplace: 'checkout',
        });
        expect(createChat).toHaveBeenCalledWith(
          expect.objectContaining({
            cwd: repo,
            workplace: 'checkout',
            taskInstructions: expect.stringContaining('create no git worktree'),
          }),
        );
      },
    );

    it('starts a card on a team there too, with the same instructions', async () => {
      const task = await card();
      await taskDao.updateById(task.id, { teamSlug: 'dev-team' }, em);

      await service.start(task.id, inCheckout());

      expect(startTeamRun.mock.calls[0]![1]).toMatchObject({
        cwd: repo,
        workplace: 'checkout',
      });
      expect(JSON.stringify(startTeamRun.mock.calls[0])).toContain(
        'create no git worktree',
      );
    });

    it('tells the agent to commit nothing on a main branch', async () => {
      await onBranch('main');
      const task = await card();

      await service.start(task.id, inCheckout());

      expect(createChat).toHaveBeenCalledWith(
        expect.objectContaining({
          taskInstructions: expect.stringContaining(
            '"main" checked out now, a main branch',
          ),
        }),
      );
    });

    it.each<[string, boolean, boolean | null, Partial<StartTaskRun>]>([
      [
        'a worktree start of a card set to none',
        false,
        null,
        { checkout: undefined },
      ],
      [
        'a checkout start of a card with a worktree of its own',
        false,
        true,
        {},
      ],
      ['a checkout start in a project that makes worktrees', true, null, {}],
    ])(
      'refuses %s and leaves the card where it was',
      async (_, projectOption, cardOption, over) => {
        await projectDao.updateById(
          projectId,
          { createWorktree: projectOption },
          em,
        );
        const task = await card();
        await taskDao.updateById(task.id, { createWorktree: cardOption }, em);

        await expect(
          service.start(task.id, inCheckout(over)),
        ).rejects.toMatchObject({ errorCode: 'TASK_WORKPLACE_CHANGED' });

        expect(createChat).not.toHaveBeenCalled();
        expect((await tasks.get(task.id)).status).toBe('todo');
      },
    );

    it('keeps a card with a standing worktree in it, whatever the option says', async () => {
      const task = await card();
      cutWorktree(task.id);

      await expect(service.start(task.id, inCheckout())).rejects.toMatchObject({
        errorCode: 'TASK_WORKPLACE_CHANGED',
      });
      await expect(service.start(task.id, start())).resolves.toMatchObject({
        worktreePath: worktree,
      });
    });

    it.each(['user', 'autopilot', 'manager'] as const)(
      'refuses a start by %s while another chat works in the folder, and names it',
      async (startedBy) => {
        await chatIn(repo);
        const task = await card();

        await expect(
          service.start(task.id, inCheckout({ startedBy })),
        ).rejects.toMatchObject({
          errorCode: 'TASK_CHECKOUT_BUSY',
          message: expect.stringContaining('Fix login'),
        });

        expect(createChat).not.toHaveBeenCalled();
        expect((await tasks.get(task.id)).status).toBe('todo');
      },
    );

    it.each<[string, boolean | null | undefined]>([
      ['has uncommitted changes', true],
      ['could not be read', null],
      ['was not measured', undefined],
    ])('refuses a start in a checkout that %s', async (_, startDirty) => {
      const task = await card();

      await expect(
        service.start(
          task.id,
          inCheckout({ startDirty: startDirty as boolean }),
        ),
      ).rejects.toMatchObject({ errorCode: 'TASK_CHECKOUT_NOT_CLEAN' });
      expect(createChat).not.toHaveBeenCalled();
    });

    it('lets a person start anyway, and nobody else', async () => {
      await chatIn(repo);
      const task = await card();
      const anyway = inCheckout({ checkoutConfirmed: true, startDirty: true });

      for (const startedBy of ['autopilot', 'manager'] as const) {
        await expect(
          service.start(task.id, { ...anyway, startedBy }),
        ).rejects.toMatchObject({ errorCode: 'TASK_CHECKOUT_BUSY' });
      }
      await expect(service.start(task.id, anyway)).resolves.toMatchObject({
        worktreePath: repo,
      });
    });

    it('lets only one of two cards of different projects into one checkout at once', async () => {
      const inner = join(repo, 'packages');
      mkdirSync(inner);
      const other = await projectDao.create({
        name: 'Inner',
        folder: inner,
        agentKind: 'claude',
        createWorktree: false,
      });
      const first = await card('first');
      const second = await tasks.create({
        projectId: other.id,
        title: 'second',
        status: 'todo',
        agentKind: 'claude',
      });

      const settled = await Promise.allSettled([
        service.start(first.id, inCheckout()),
        service.start(second.id, inCheckout()),
      ]);

      expect(settled.map((one) => one.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(createChat).toHaveBeenCalledTimes(1);
    });

    describe('because its folder is in no git repository, with a worktree for each task', () => {
      let plain: string;

      beforeEach(async () => {
        plain = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-plain-')));
        await projectDao.updateById(
          projectId,
          { folder: plain, createWorktree: true },
          em,
        );
      });
      afterEach(() => rmSync(plain, { recursive: true, force: true }));

      const inFolder = (over: Partial<StartTaskRun> = {}): StartTaskRun =>
        inCheckout({ startDirty: undefined, ...over });

      it('works in that folder, clears a branch an earlier run left, and asks for no clean git state', async () => {
        const task = await card();
        await taskDao.updateById(task.id, { branch: 'geniro/earlier' }, em);

        const started = await service.start(
          task.id,
          inFolder({ startedBy: 'autopilot' }),
        );

        expect(started).toMatchObject({
          branch: null,
          worktreePath: plain,
          workplace: 'folder',
        });
        expect(createChat).toHaveBeenCalledWith(
          expect.objectContaining({ workplace: 'folder' }),
        );
        const { taskInstructions } = createChat.mock.calls[0]![0] as {
          taskInstructions: string;
        };
        expect(taskInstructions).toContain('is in no git repository');
        expect(taskInstructions).not.toContain('The user set it so');
      });

      it('refuses a start whose caller took it for a worktree one', async () => {
        const task = await card();

        for (const over of [{ checkout: undefined }, { branch: 'x' }]) {
          await expect(
            service.start(task.id, inFolder({ checkout: undefined, ...over })),
          ).rejects.toMatchObject({ errorCode: 'TASK_WORKPLACE_CHANGED' });
        }
        expect(createChat).not.toHaveBeenCalled();
      });

      it('refuses everyone while another thread works there, and lets only a person start anyway', async () => {
        await chatIn(plain);
        const task = await card();

        for (const over of [
          { startedBy: 'user' },
          { startedBy: 'autopilot', checkoutConfirmed: true },
          { startedBy: 'manager', checkoutConfirmed: true },
        ] as const) {
          await expect(
            service.start(task.id, inFolder(over)),
          ).rejects.toMatchObject({
            errorCode: 'TASK_CHECKOUT_BUSY',
            message: expect.stringContaining('Fix login'),
          });
        }
        expect(createChat).not.toHaveBeenCalled();
        expect((await tasks.get(task.id)).status).toBe('todo');

        await expect(
          service.start(task.id, inFolder({ checkoutConfirmed: true })),
        ).resolves.toMatchObject({ worktreePath: plain });
      });

      it('lets one of two simultaneous autopilot starts in, and the other once the first ends', async () => {
        const cards = [await card('first'), await card('second')];
        const both = () =>
          Promise.allSettled(
            cards.map(({ id }) =>
              service.start(id, inFolder({ startedBy: 'autopilot' })),
            ),
          );
        await projectDao.updateById(
          projectId,
          { autopilotEnabled: true, autopilotMaxConcurrent: 3 },
          em,
        );

        const [first, second] = await both();

        expect(first).toMatchObject({ status: 'fulfilled' });
        expect(second).toMatchObject({
          status: 'rejected',
          reason: { errorCode: 'TASK_CHECKOUT_BUSY' },
        });
        const { runId } = await tasks.get(cards[0]!.id);
        await runDao.updateById(runId!, { status: 'completed' }, em);
        expect((await both())[1]).toMatchObject({ status: 'fulfilled' });
      });
    });

    it('continues the same thread in the checkout, its own work not counted as another’s', async () => {
      const task = await card();
      const { runId } = await service.start(task.id, inCheckout());
      await runDao.updateById(runId!, { status: 'completed' }, em);
      live.hold(runId!, 'background command');
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
      createChat.mockClear();

      await expect(service.start(task.id, inCheckout())).resolves.toMatchObject(
        { runId, worktreePath: repo },
      );

      expect(createChat).not.toHaveBeenCalled();
      expect(saidBy(sendMessage)).toContainEqual([runId, 'ship it']);
    });

    it('moves a thread into the worktree once its card is set to get one, and drops the checkout instructions', async () => {
      const task = await card();
      const { runId } = await service.start(task.id, inCheckout());
      await runDao.updateById(runId!, { status: 'completed' }, em);
      await tasks.moveStatus(task.id, { from: 'in_progress', to: 'todo' });
      await taskDao.updateById(task.id, { createWorktree: true }, em);
      cutWorktree(task.id);

      await service.start(task.id, start());

      const run = await runDao.getById(runId!, orm.em.fork());
      expect(run?.cwd).toBe(worktree);
      expect(run?.workplace).toBe('worktree');
      expect(run?.taskInstructions).not.toContain('create no git worktree');
    });

    it('keeps saying where a past run worked once the option changes', async () => {
      const task = await card();
      const { runId } = await service.start(task.id, inCheckout());
      await runDao.updateById(runId!, { status: 'completed' }, em);

      await projectDao.updateById(projectId, { createWorktree: true }, em);

      expect((await tasks.get(task.id)).workplace).toBe('checkout');
      expect((await runDao.getById(runId!, orm.em.fork()))?.workplace).toBe(
        'checkout',
      );
    });
  });

  describe('a cardless start in a project', () => {
    const cardless = (
      over: Partial<ProjectRunStart> = {},
    ): ProjectRunStart => ({
      projectId,
      title: 'Ask the repo',
      prompt: 'list the open PRs',
      target: { agentKind: 'claude' },
      startedBy: 'user',
      ...over,
    });

    it("starts an agent thread in the project's folder, filed in the project group, owned by the project and not a card", async () => {
      usageSignals.length = 0;
      const started = await service.startProjectRun(cardless());

      expect(usageSignals).toEqual([
        {
          kind: 'capability',
          runId: 'run-1',
          capability: 'card_start',
          ok: true,
        },
      ]);

      expect(started).toEqual({ runId: 'run-1' });
      expect(createChat).toHaveBeenCalledTimes(1);
      expect(createChat.mock.calls[0]![0]).toMatchObject({
        agentKind: 'claude',
        cwd: '/tmp/geniro-task-runs-spec',
        groupId: 'group-7',
        projectId,
        firstMessage: 'list the open PRs',
      });
      expect(createChat.mock.calls[0]![0].taskId).toBeUndefined();
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(saidBy(sendMessage)).toContainEqual([
        'run-1',
        'list the open PRs',
      ]);
    });

    it('starts a team run for the team the request names, and sends it no second message', async () => {
      const started = await service.startProjectRun(
        cardless({
          target: { teamSlug: 'dev-team' },
          storedPrompt: 'the open PRs?',
          startedFrom: 'slack',
        }),
      );

      expect(started).toEqual({ runId: 'wf-run-1' });
      expect(startTeamRun).toHaveBeenCalledWith(
        'dev-team',
        expect.objectContaining({
          cwd: '/tmp/geniro-task-runs-spec',
          groupId: 'group-7',
          prompt: 'list the open PRs',
          storedPrompt: 'the open PRs?',
          startedFrom: 'slack',
          projectId,
          membersInAuto: false,
        }),
      );
      expect(createChat).not.toHaveBeenCalled();
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('never runs in a folder the caller names: a smuggled cwd is ignored for the project folder', async () => {
      await service.startProjectRun({
        ...cardless(),
        cwd: worktree,
      } as ProjectRunStart);

      expect(createChat).toHaveBeenCalledTimes(1);
      expect(createChat.mock.calls[0]![0]).toMatchObject({
        cwd: '/tmp/geniro-task-runs-spec',
      });
    });

    it('makes no run once the project was given another folder than the one its copy was cut from', async () => {
      await expect(
        service.startProjectRun(cardless({ folder: '/tmp/geniro-before' })),
      ).rejects.toMatchObject({ errorCode: 'RUN_PROJECT_MOVED' });
      expect(createChat).not.toHaveBeenCalled();
      await service.startProjectRun(
        cardless({ folder: '/tmp/geniro-task-runs-spec' }),
      );
      expect(createChat).toHaveBeenCalledTimes(1);
    });

    it('makes the run under the id its caller kept', async () => {
      await service.startProjectRun(cardless({ runId: 'kept' }));
      expect(createChat.mock.calls[0]![0]).toMatchObject({ runId: 'kept' });
      await service.startProjectRun(
        cardless({ runId: 'kept-team', target: { teamSlug: 'dev-team' } }),
      );
      expect(startTeamRun).toHaveBeenCalledWith(
        'dev-team',
        expect.objectContaining({ runId: 'kept-team' }),
      );
    });

    it('refuses a start that names no agent or team, and makes no run', async () => {
      const bare = await projectDao.create({
        name: 'No agent',
        folder: '/tmp/geniro-task-runs-bare',
      });

      const failure = await service
        .startProjectRun(cardless({ projectId: bare.id, target: {} }))
        .then(
          () => null,
          (error: unknown) => error,
        );

      expect(failure).toBeInstanceOf(BadRequestException);
      expect(failure).toMatchObject({
        message: expect.stringContaining('no agent or team'),
      });
      expect(createChat).not.toHaveBeenCalled();
      expect(startTeamRun).not.toHaveBeenCalled();
    });

    it('deletes the run it made and rethrows when the opening message fails', async () => {
      sendMessage.mockRejectedValueOnce(new Error('agent refused'));

      await expect(service.startProjectRun(cardless())).rejects.toThrow(
        'agent refused',
      );

      expect(deleteChat).toHaveBeenCalledWith('run-1');
      expect(await runDao.getById('run-1')).toBeNull();
    });

    it('checks an epic in the worktree main cut for it, and starts nothing when it is not there', async () => {
      const folder = join(worktreesRoot, 'check-1');
      mkdirSync(folder);
      await service.startProjectRun(cardless({ worktree: 'check-1' }));
      expect(createChat.mock.calls[0]![0]).toMatchObject({ cwd: folder });
      rmSync(folder, { recursive: true });

      await expect(
        service.startProjectRun(cardless({ worktree: 'check-1' })),
      ).rejects.toMatchObject({ errorCode: 'RUN_WORKTREE_MISSING' });
      expect(createChat).toHaveBeenCalledTimes(1);
    });

    describe('for a schedule', () => {
      const scheduled = (
        over: Partial<NonNullable<ProjectRunStart['schedule']>> = {},
      ): ProjectRunStart =>
        cardless({
          startedBy: 'schedule',
          schedule: {
            scheduleId: 'sched-1',
            fireId: 'fire-1',
            worktree: true,
            firstRow: "Scheduled run of 'Nightly'",
            ...over,
          },
        });

      afterEach(() => {
        rmSync(join(worktreesRoot, 'sched-fire-1'), {
          recursive: true,
          force: true,
        });
      });

      const cutFireWorktree = (fireId: string): string => {
        const folder = join(worktreesRoot, `sched-${fireId}`);
        mkdirSync(folder);
        return folder;
      };

      it("runs in the fire's own worktree, filed under the project, and links the run to its schedule and fire", async () => {
        const folder = cutFireWorktree('fire-1');

        const started = await service.startProjectRun(scheduled());

        expect(createChat.mock.calls[0]![0]).toMatchObject({
          cwd: folder,
          groupId: 'group-7',
          projectId,
        });
        const run = await runDao.getById(started.runId, em.fork());
        expect(run).toMatchObject({
          scheduleId: 'sched-1',
          scheduleFireId: 'fire-1',
        });
      });

      it.each([
        ['a schedule', () => service.startProjectRun(scheduled())],
        [
          'the manager',
          () => service.startProjectRun(cardless({ startedBy: 'manager' })),
        ],
        ['a board card', async () => service.start((await seed()).id, start())],
      ])(
        'opens the chat of %s with a message nobody typed, so its words start no agents',
        async (_name, begin) => {
          cutFireWorktree('fire-1');

          await begin();

          expect(sendMessage).toHaveBeenCalledTimes(1);
          expect(sendMessage.mock.calls[0]![3] ?? {}).not.toHaveProperty(
            'typedAt',
          );
        },
      );

      it('makes a chat no user started', async () => {
        cutFireWorktree('fire-1');

        await service.startProjectRun(scheduled());

        expect(createChat.mock.calls[0]![0]).toMatchObject({
          startedUnattended: true,
        });
      });

      it('writes the first info row before the prompt reaches the agent', async () => {
        cutFireWorktree('fire-1');

        await service.startProjectRun(scheduled());

        expect(noteInfo).toHaveBeenCalledWith(
          'run-1',
          "Scheduled run of 'Nightly'",
        );
        expect(noteInfo.mock.invocationCallOrder[0]).toBeLessThan(
          sendMessage.mock.invocationCallOrder[0]!,
        );
      });

      it('refuses with SCHEDULE_WORKTREE_MISSING when main cut no worktree, and makes no run', async () => {
        const failure = await service
          .startProjectRun(scheduled({ fireId: 'fire-without-folder' }))
          .then(
            () => null,
            (error: unknown) => error,
          );

        expect(failure).toMatchObject({
          errorCode: 'SCHEDULE_WORKTREE_MISSING',
        });
        expect(createChat).not.toHaveBeenCalled();
      });

      it("works in the project's folder when the schedule has no worktree", async () => {
        await service.startProjectRun(scheduled({ worktree: false }));

        expect(createChat.mock.calls[0]![0]).toMatchObject({
          cwd: '/tmp/geniro-task-runs-spec',
        });
      });

      it('leaves the members of a scheduled team their own modes', async () => {
        await service.startProjectRun({
          ...scheduled({ worktree: false }),
          target: { teamSlug: 'dev-team' },
        });

        expect(startTeamRun).toHaveBeenCalledWith(
          'dev-team',
          expect.objectContaining({ membersInAuto: false }),
        );
      });

      it("keeps the schedule's own approval instead of forcing auto", async () => {
        cutFireWorktree('fire-1');

        await service.startProjectRun({
          ...scheduled(),
          target: { agentKind: 'claude', approval: 'ask' },
        });

        expect(createChat.mock.calls[0]![0]).toMatchObject({ approval: 'ask' });
      });

      it('forces auto for the autopilot, so the check above is not trivially true', async () => {
        await service.startProjectRun({
          ...cardless({ startedBy: 'autopilot' }),
          target: { agentKind: 'claude', approval: 'ask' },
        });

        expect(createChat.mock.calls[0]![0]).toMatchObject({
          approval: 'auto',
        });
      });

      it('deletes the run and rethrows when the first info row cannot be written', async () => {
        cutFireWorktree('fire-1');
        noteInfo.mockRejectedValueOnce(new Error('disk full'));

        await expect(service.startProjectRun(scheduled())).rejects.toThrow(
          'disk full',
        );

        expect(deleteChat).toHaveBeenCalledWith('run-1');
        expect(sendMessage).not.toHaveBeenCalled();
      });
    });
  });
});
