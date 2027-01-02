import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import type { BaseException } from '@packages/common';
import { Subject } from 'rxjs';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ChatService } from '../../agents/services/chat.service';
import { EpicToolsBroker } from '../../agents/services/epic-tools.broker';
import type { NotifyBroker } from '../../agents/services/notify.broker';
import { readUserFlag, writeUserFlag } from '../../agents/utils/user-flag';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { readReportEpicCheckArgs } from '../../mcp/tools/report-epic-check/report-epic-check.reader';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Run } from '../../runs/entity/run.entity';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { TeamStoreService } from '../../teams/services/team-store.service';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { EpicCheckDao } from '../dao/epic-check.dao';
import { EpicPlanDao } from '../dao/epic-plan.dao';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { TaskDao } from '../dao/task.dao';
import { startEpicRunSchema } from '../dto/epic.dto';
import { EpicCheck } from '../entity/epic-check.entity';
import { EpicPlan } from '../entity/epic-plan.entity';
import { LabelInstruction } from '../entity/label-instruction.entity';
import { Task } from '../entity/task.entity';
import type { PlanEpicArgs, ReportEpicCheckArgs } from '../epics.types';
import type { ProjectRunStart, TaskWire } from '../tasks.types';
import { EpicReaderService } from './epic-reader.service';
import { EpicsService } from './epics.service';
import { LabelInstructionsService } from './label-instructions.service';
import type { TaskAttachmentService } from './task-attachment.service';
import { TaskEventBus } from './task-events.bus';
import type { TaskQueueService } from './task-queue.service';
import { TaskRunsService } from './task-runs.service';
import { TasksService } from './tasks.service';

const PLANNER = 'planner-run';

describe('EpicsService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let taskDao: TaskDao;
  let projectDao: ProjectDao;
  let runDao: RunDao;
  let planDao: EpicPlanDao;
  let checkDao: EpicCheckDao;
  let tasks: TasksService;
  let epics: EpicsService;
  let runs: MachineRuns;
  let acts: MachineActs;
  let broker: EpicToolsBroker;
  let project: Project;
  let statuses: Subject<{ runId: string; status: string }>;
  let started: ProjectRunStart[];
  let startProjectRun: (input: ProjectRunStart) => Promise<{ runId: string }>;
  let said: [string, string][];
  let flags: { runId: string; action: string }[];
  let told: string[];
  let heldBack: number;
  let lowered: number[];
  let queue: {
    enabled: boolean;
    breakerOpen: boolean;
    cap: number;
    running: number;
  };

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, Run, EpicPlan, EpicCheck, LabelInstruction],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(() => orm.close(true));

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    planDao = new EpicPlanDao(em);
    checkDao = new EpicCheckDao(em);
    const labelDao = new LabelInstructionDao(em);
    const reader = new EpicReaderService(taskDao, planDao, checkDao, runDao);
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      new TaskEventBus(),
      { removeTask: async () => undefined } as unknown as TaskAttachmentService,
      runDao,
      fakeLiveWork().liveWork,
      reader,
    );
    statuses = new Subject();
    started = [];
    said = [];
    flags = [];
    told = [];
    heldBack = 0;
    lowered = [];
    queue = { enabled: true, breakerOpen: false, cap: 2, running: 1 };
    broker = new EpicToolsBroker();
    startProjectRun = async () => {
      const runId = `run-${started.length}`;
      await aRun(runId, 'running');
      return { runId };
    };
    runs = new MachineRuns();
    acts = new MachineActs(runs);
    acts.answers('raiseFlag', async (runId, { message, action, replaces }) => {
      if ((await standingFlag(runId)) !== null && !replaces) {
        heldBack += 1;
        return { seq: null };
      }
      told.push(message);
      const seq = flags.push({ runId, action });
      await runDao.updateById(
        runId,
        {
          userFlag: writeUserFlag({
            message,
            seq,
            at: new Date().toISOString(),
            memberId: null,
            action,
          }),
        },
        em.fork(),
      );
      return { seq };
    });
    acts.answers('lowerFlag', () => Promise.resolve({ lowered: true }));
    epics = new EpicsService(
      em,
      taskDao,
      planDao,
      checkDao,
      projectDao,
      runDao,
      reader,
      tasks,
      {
        startProjectRun: async (input: ProjectRunStart) => {
          started.push(input);
          return startProjectRun(input);
        },
      } as unknown as TaskRunsService,
      { read: async () => queue } as unknown as TaskQueueService,
      new LabelInstructionsService(em, labelDao, projectDao),
      labelDao,
      {
        sendMessage: async (runId: string, text: string) => {
          said.push([runId, text]);
          await runDao.clearUserFlag(runId, em.fork());
        },
      } as unknown as ChatService,
      {} as TeamExecutorService,
      {
        list: async () => [
          { slug: 'dev-team', projectId: null },
          { slug: 'elsewhere', projectId: 'another' },
        ],
      } as unknown as TeamStoreService,
      {
        list: async () => ({ agents: [{ id: 'rosa', projectId: null }] }),
      } as unknown as AgentLibraryStore,
      {
        clear: async (runId: string, seq: number) => {
          lowered.push(seq);
          if ((await standingFlag(runId))?.seq === seq) {
            await runDao.clearUserFlag(runId, em.fork());
          }
        },
      } as unknown as NotifyBroker,
      {
        allStatuses: () => statuses,
      } as unknown as AgentEventBus,
      broker,
      acts,
    );
    epics.onModuleInit();
    project = await projectDao.create({
      name: 'Web',
      folder: '/tmp/geniro-epics-spec',
      taskKey: 'WEB',
      autopilotEnabled: true,
    });
    await aRun(PLANNER, 'running');
  });

  async function aRun(id: string, status: Run['status']): Promise<void> {
    await runDao.create(
      { id, status, projectId: project?.id ?? null, agentKind: 'claude' },
      em.fork(),
    );
  }

  const standingFlag = async (runId: string) =>
    readUserFlag(await runDao.userFlagOf(runId, em.fork()));

  async function anEpic(title = 'Checkout on one page'): Promise<TaskWire> {
    return tasks.create({
      projectId: project.id,
      type: 'epic',
      title,
      description: 'A customer pays without leaving the page.',
    });
  }

  const plan = (
    epic: TaskWire,
    over: Partial<PlanEpicArgs> = {},
  ): PlanEpicArgs => ({
    epic: epic.id,
    base_revision: 0,
    done_when: ['The order goes through', 'Old links still open'],
    tasks: [
      { ref: 'one', type: 'research', title: 'One' },
      { ref: 'two', type: 'feature', title: 'Two', waits_for: ['one'] },
    ],
    ...over,
  });

  const children = (epic: TaskWire): Promise<Task[]> =>
    taskDao.listOfEpics([epic.id], em.fork());

  const settledChecks = (): Promise<EpicCheck[]> =>
    vi.waitFor(async () => {
      const rows = await checkDao.getAll({}, {}, em.fork());
      expect(rows.length).toBeGreaterThan(0);
      return rows;
    });

  async function approvedEpic(): Promise<TaskWire> {
    const epic = await anEpic();
    await broker.propose(PLANNER, plan(epic));
    await epics.approve(epic.id, 1);
    return epic;
  }

  async function closeAll(epic: TaskWire): Promise<void> {
    for (const task of await children(epic)) {
      if (task.status !== 'done') {
        await tasks.moveStatus(task.id, { from: task.status, to: 'done' });
      }
    }
  }

  it('creates nothing until the plan is approved, then exactly its tasks, waiting as planned', async () => {
    const epic = await anEpic();

    expect(await broker.propose(PLANNER, plan(epic))).toMatchObject({
      status: 'proposed',
      revision: 1,
      adds: 2,
    });
    expect(await children(epic)).toEqual([]);
    expect(flags).toEqual([{ runId: PLANNER, action: 'approve' }]);
    expect((await tasks.get(epic.id)).epic).toMatchObject({
      phase: 'plan_ready',
      needs: 'approve',
    });

    await epics.approve(epic.id, 1);

    const [one, two] = await children(epic);
    expect(one).toMatchObject({
      title: 'One',
      type: 'research',
      status: 'backlog',
    });
    expect(JSON.parse(two!.blockedBy)).toEqual([one!.id]);
    expect(lowered).toEqual([1]);
    expect((await tasks.get(two!.id)).step).toBe(2);
  });

  it.each([
    ['approved on an armed board', true, 'todo', false, 'backlog'],
    ['approved and started', true, 'todo', true, 'todo'],
    [
      'approved where the autopilot takes Later',
      true,
      'backlog',
      false,
      'todo',
    ],
    [
      'started where the autopilot takes Later',
      true,
      'backlog',
      true,
      'backlog',
    ],
    ['approved with the autopilot off', false, 'backlog', false, 'backlog'],
  ] as const)(
    'puts the new tasks where only a start hands them to the autopilot: %s',
    async (_case, autopilotEnabled, autopilotIntakeStatus, start, column) => {
      await projectDao.updateById(
        project.id,
        { autopilotEnabled, autopilotIntakeStatus },
        em.fork(),
      );
      const epic = await anEpic();
      await broker.propose(PLANNER, plan(epic));

      await epics.approve(epic.id, 1, start);

      expect((await children(epic)).map(({ status }) => status)).toEqual([
        column,
        column,
      ]);
    },
  );

  it('tells the user how many tasks a plan has, those the epic held already counted', async () => {
    const epic = await anEpic();
    const held = await tasks.create({
      projectId: project.id,
      parentId: epic.id,
      title: 'Held',
    });
    await tasks.create({
      projectId: project.id,
      parentId: epic.id,
      title: 'Left out',
    });

    await broker.propose(PLANNER, plan(epic, { tasks: [{ task: held.id }] }));
    expect(told.at(-1)).toContain('is ready: 1 task.');

    await epics.approve(epic.id, 1);
    await broker.propose(
      PLANNER,
      plan(epic, {
        base_revision: 1,
        tasks: [{ type: 'bug', title: 'Instead' }],
      }),
    );
    expect(told.at(-1)).toContain('1 task to add, 1 to cancel');
  });

  it('queues the whole plan on a start, the tasks it keeps in Later among them, in its order', async () => {
    const epic = await anEpic();
    const aTask = (title: string, over: object = {}) =>
      tasks.create({
        projectId: project.id,
        parentId: epic.id,
        title,
        ...over,
      });
    const last = await aTask('Last');
    const first = await aTask('First');
    const gone = await aTask('Taken out');
    const working = await aTask('Working', { status: 'in_progress' });
    const proposal = () =>
      plan(epic, {
        tasks: [
          { task: first.id },
          { type: 'bug', title: 'New' },
          { task: last.id },
          { task: gone.id },
          { task: working.id },
        ],
      });
    await broker.propose(PLANNER, proposal());
    expect((await epics.read(epic.id)).proposal?.waiting).toEqual({
      backlog: 3,
      todo: 0,
    });
    await tasks.update(gone.id, { parentId: null });

    await epics.approve(epic.id, 1, true);

    const board = await taskDao.listBoard(project.id, em.fork());
    const inColumn = (status: string) =>
      board
        .filter((task) => task.status === status && task.type !== 'epic')
        .sort((a, b) => a.position - b.position)
        .map(({ title }) => title);
    expect(inColumn('todo')).toEqual(['First', 'New', 'Last']);
    expect(inColumn('backlog')).toEqual(['Taken out']);
    expect(inColumn('in_progress')).toEqual(['Working']);
  });

  it('leaves the tasks a plan keeps where they stand when it is only approved', async () => {
    const epic = await anEpic();
    const held = await tasks.create({
      projectId: project.id,
      parentId: epic.id,
      title: 'Queued',
      status: 'todo',
    });
    await broker.propose(PLANNER, plan(epic, { tasks: [{ task: held.id }] }));

    await epics.approve(epic.id, 1);

    expect((await tasks.get(held.id)).status).toBe('todo');
  });

  describe('several plans of one thread waiting at once', () => {
    const askedNow = async () => {
      const flag = await standingFlag(PLANNER);
      return {
        says: flag?.message,
        epic: flag === null ? null : await epics.ofThread(PLANNER, flag.seq),
      };
    };
    const agree = (title: string) =>
      vi.waitFor(async () => {
        const { says, epic } = await askedNow();
        expect(says).toContain(`“${title}”`);
        expect(epic?.title).toBe(title);
      });

    it('puts under the words of the flag the plan those words name', async () => {
      await broker.propose(PLANNER, plan(await anEpic('Older')));
      await broker.propose(PLANNER, plan(await anEpic('Newer')));

      await agree('Newer');
    });

    it.each([
      ['approved', (id: string) => epics.approve(id, 1)],
      ['sent back with words', (id: string) => epics.decline(id, 1, 'Fewer')],
    ])('asks about the next one once a plan is %s', async (_case, answer) => {
      await broker.propose(PLANNER, plan(await anEpic('Oldest')));
      const canceled = await anEpic('Canceled');
      await broker.propose(PLANNER, plan(canceled));
      const newest = await anEpic('Newest');
      await broker.propose(PLANNER, plan(newest));
      await tasks.moveStatus(canceled.id, { from: 'backlog', to: 'canceled' });

      await answer(newest.id);

      await agree('Oldest');
    });

    it.each([
      ['approved', (id: string) => epics.approve(id, 1)],
      ['declined', (id: string) => epics.decline(id, 1, null)],
    ])(
      'asks about the next one once a plan is %s whose flag a message or a dismissal took down before',
      async (_case, answer) => {
        await broker.propose(PLANNER, plan(await anEpic('Older')));
        const newer = await anEpic('Newer');
        await broker.propose(PLANNER, plan(newer));
        await runDao.clearUserFlag(PLANNER, em.fork());

        await answer(newer.id);

        await agree('Older');
      },
    );

    it('leaves a flag the agent raised since where it stands', async () => {
      await broker.propose(PLANNER, plan(await anEpic('Older')));
      const newer = await anEpic('Newer');
      await broker.propose(PLANNER, plan(newer));
      const own = writeUserFlag({
        message: 'Which key?',
        seq: 99,
        at: new Date().toISOString(),
        memberId: null,
        action: null,
      });
      await runDao.updateById(PLANNER, { userFlag: own }, em.fork());

      await epics.approve(newer.id, 1);
      await vi.waitFor(() => expect(heldBack).toBe(1));

      expect((await standingFlag(PLANNER))?.message).toBe('Which key?');
    });

    describe('in a chat of another machine, which keeps the flag', () => {
      const there: { flag: { seq: number; message: string } | null } = {
        flag: null,
      };
      let refused: number;
      let newer: TaskWire;

      beforeEach(async () => {
        there.flag = null;
        refused = 0;
        let seq = 0;
        runs.add(PLANNER, 'dev');
        acts.use({
          ask: (_runId, ask) => {
            if (ask.kind === 'lowerFlag' && there.flag?.seq === ask.seq) {
              there.flag = null;
            }
            if (ask.kind !== 'raiseFlag') {
              return Promise.resolve({ lowered: true });
            }
            if (there.flag !== null && !ask.replaces) {
              refused += 1;
              return Promise.resolve({ seq: null });
            }
            seq += 1;
            there.flag = { seq, message: ask.message };
            return Promise.resolve({ seq });
          },
        });
        await broker.propose(PLANNER, plan(await anEpic('Older')));
        newer = await anEpic('Newer');
        await broker.propose(PLANNER, plan(newer));
        expect(there.flag).toMatchObject({
          message: expect.stringContaining('“Newer”'),
        });
      });

      it('asks about the next one once the answered flag is down there', async () => {
        await epics.approve(newer.id, 1);

        await vi.waitFor(() =>
          expect(there.flag?.message).toContain('“Older”'),
        );
        expect((await epics.ofThread(PLANNER, 3))?.title).toBe('Older');
      });

      it('leaves a flag the agent raised there since where it stands', async () => {
        there.flag = { seq: 99, message: 'Which key?' };

        await epics.approve(newer.id, 1);
        await vi.waitFor(() => expect(refused).toBe(1));

        expect(there.flag.message).toBe('Which key?');
      });
    });
  });

  it('two approvals pressed at once make one set of cards', async () => {
    const epic = await anEpic();
    await broker.propose(PLANNER, plan(epic));

    await Promise.all([epics.approve(epic.id, 1), epics.approve(epic.id, 1)]);

    expect(await children(epic)).toHaveLength(2);
  });

  it('refuses a change made from an older plan and saves nothing', async () => {
    const epic = await approvedEpic();

    expect(await broker.propose(PLANNER, plan(epic))).toMatchObject({
      status: 'refused',
      code: 'PLAN_CHANGED',
    });
    expect(await planDao.listOf([epic.id], em.fork())).toHaveLength(1);
  });

  it('a change adds its task, keeps the rest and cancels the one it leaves out', async () => {
    const epic = await approvedEpic();
    const [one] = await children(epic);

    await broker.propose(
      PLANNER,
      plan(epic, {
        base_revision: 1,
        done_when: undefined,
        tasks: [
          { task: one!.id },
          { type: 'bug', title: 'Three', waits_for: [one!.id] },
        ],
      }),
    );
    await epics.approve(epic.id, 2);

    expect(
      (await children(epic)).map(({ title, status }) => [title, status]),
    ).toEqual([
      ['One', 'backlog'],
      ['Two', 'canceled'],
      ['Three', 'backlog'],
    ]);
    expect((await epics.read(epic.id)).doneWhen).toHaveLength(2);
  });

  it('refuses an approval that would cancel a task started since, changing nothing', async () => {
    const epic = await approvedEpic();
    const [one, two] = await children(epic);
    await broker.propose(
      PLANNER,
      plan(epic, { base_revision: 1, tasks: [{ task: one!.id }] }),
    );
    await tasks.moveStatus(two!.id, { from: 'backlog', to: 'in_progress' });

    await expect(epics.approve(epic.id, 2)).rejects.toMatchObject({
      errorCode: 'PLAN_CHANGED',
    });
    expect((await children(epic))[1]!.status).toBe('in_progress');
    expect((await epics.read(epic.id)).proposal?.revision).toBe(2);
  });

  it.each([
    ['cancels', () => [{ type: 'bug' as const, title: 'Three' }]],
    [
      'reorders',
      (one: string, two: string) => [
        { task: one },
        { ref: 'new', type: 'bug' as const, title: 'Three' },
        { task: two, waits_for: ['new'] },
      ],
    ],
  ])(
    'refuses an approval that %s a card taken out of the epic since, changing nothing',
    async (_case, tasksOf) => {
      const epic = await approvedEpic();
      const [one, two] = await children(epic);
      await broker.propose(
        PLANNER,
        plan(epic, { base_revision: 1, tasks: tasksOf(one!.id, two!.id) }),
      );
      await tasks.update(two!.id, { parentId: null });

      await expect(epics.approve(epic.id, 2)).rejects.toMatchObject({
        errorCode: 'PLAN_CHANGED',
      });

      expect(await children(epic)).toHaveLength(1);
      expect(await tasks.get(two!.id)).toMatchObject({
        status: 'backlog',
        blockedBy: [{ id: one!.id }],
      });
      expect((await epics.read(epic.id)).proposal?.revision).toBe(2);
    },
  );

  it('sends the words of a refusal into the thread that planned, and hands them to the next one', async () => {
    const epic = await anEpic();
    await broker.propose(PLANNER, plan(epic));

    await epics.decline(epic.id, 1, 'Fewer tasks');
    await epics.startRun(epic.id, { kind: 'plan' });

    expect(said).toEqual([[PLANNER, 'Fewer tasks']]);
    expect(started[0]!.prompt).toContain('Fewer tasks');
    expect(await children(epic)).toEqual([]);
  });

  it('raises its flag, takes it down and says a refusal where the planning agent works', async () => {
    const epic = await anEpic();
    const asked: unknown[] = [];
    runs.add(PLANNER, 'dev');
    acts.use({
      ask: (runId, ask) => {
        asked.push([runId, { ...ask, messageId: undefined }]);
        return Promise.resolve(ask.kind === 'raiseFlag' ? { seq: 7 } : {});
      },
      act: () => Promise.resolve(),
      file: () => Promise.reject(new Error('no file')),
    });

    await broker.propose(PLANNER, plan(epic));
    await epics.decline(epic.id, 1, 'Fewer tasks');

    expect(asked).toEqual([
      [
        PLANNER,
        expect.objectContaining({ kind: 'raiseFlag', action: 'approve' }),
      ],
      [PLANNER, { kind: 'message', text: 'Fewer tasks', byPerson: true }],
    ]);
    expect([flags, said]).toEqual([[], []]);
    expect(lowered).toHaveLength(1);
  });

  it('keeps an approval possible once the planning thread is deleted', async () => {
    const epic = await anEpic();
    await broker.propose(PLANNER, plan(epic));
    await runDao.deleteById(PLANNER, em.fork());

    await epics.approve(epic.id, 1);

    expect(await children(epic)).toHaveLength(2);
  });

  it('asks for one check once the last task closes, whatever closed it', async () => {
    const epic = await approvedEpic();
    const [one, two] = await children(epic);
    await tasks.moveStatus(one!.id, { from: 'backlog', to: 'done' });
    await tasks.moveStatus(two!.id, { from: 'backlog', to: 'canceled' });
    await settledChecks();
    await epics.onApplicationBootstrap();
    await epics.approve(epic.id, 1);

    expect(await settledChecks()).toHaveLength(1);
    expect((await tasks.get(epic.id)).epic!.phase).toBe('check_waiting');
  });

  it('offers the armed autopilot a check only while a slot is free', async () => {
    const epic = await approvedEpic();
    for (const task of await children(epic)) {
      await tasks.moveStatus(task.id, { from: 'backlog', to: 'done' });
    }
    await settledChecks();

    expect(await epics.dueChecks(project.id)).toEqual([epic.id]);
    queue.running = 2;
    expect(await epics.dueChecks(project.id)).toEqual([]);
    queue = { ...queue, running: 0, enabled: false };
    expect(await epics.dueChecks(project.id)).toEqual([]);
  });

  it('takes the answers of the checking thread alone, and waits for the user to close the epic', async () => {
    const epic = await approvedEpic();
    await closeAll(epic);
    await settledChecks();
    await epics.startRun(epic.id, { kind: 'check', startedBy: 'autopilot' });
    const results = [
      { criterion: 1, verdict: 'met' as const, evidence: 'paid' },
      { criterion: 2, verdict: 'not_met' as const, evidence: '404' },
    ];

    expect(
      await broker.reportCheck(PLANNER, { epic: epic.id, results }),
    ).toMatchObject({ status: 'refused', code: 'CHECK_ONLY' });
    expect(
      await broker.reportCheck('run-1', {
        epic: epic.id,
        results: results.slice(1),
      }),
    ).toMatchObject({ status: 'refused', code: 'CHECK_INCOMPLETE' });
    expect(
      await broker.reportCheck('run-1', { epic: epic.id, results }),
    ).toEqual({ status: 'reported', unmet: 1, unchecked: 0 });

    const wire = await tasks.get(epic.id);
    expect(wire.status).toBe('in_review');
    expect(wire.epic).toMatchObject({
      phase: 'checked',
      needs: 'check',
      unmet: 1,
    });
    expect((await epics.read(epic.id)).doneWhen[1]).toMatchObject({
      verdict: 'not_met',
      evidence: '404',
    });
  });

  it('takes at the first try the call the checking agent is shown, naming each condition by its number', async () => {
    const epic = await approvedEpic();
    await closeAll(epic);
    await settledChecks();
    await epics.startRun(epic.id, { kind: 'check', startedBy: 'autopilot' });
    const { prompt } = started.at(-1)!;
    const shown = /report_epic_check\((\{.*?\})\)`/.exec(prompt)![1]!;
    const read = readReportEpicCheckArgs(
      JSON.parse(shown) as Record<string, unknown>,
    );
    expect(read.ok).toBe(true);
    const args = (read as { query: ReportEpicCheckArgs }).query;

    expect(args.results.map(({ criterion }) => criterion)).toEqual([1, 2]);
    expect(prompt).toContain('1. The order goes through');
    expect(prompt).toContain('2. Old links still open');
    expect(
      await broker.reportCheck('run-1', { ...args, epic: epic.id }),
    ).toMatchObject({ status: 'reported' });
  });

  it('checks again after a task added for what was not met', async () => {
    const epic = await approvedEpic();
    await closeAll(epic);
    await settledChecks();
    await epics.startRun(epic.id, { kind: 'check' });
    await broker.reportCheck('run-1', {
      epic: epic.id,
      results: [1, 2].map((criterion) => ({
        criterion,
        verdict: 'not_met',
        evidence: '',
      })),
    });
    await broker.propose(
      'run-1',
      plan(epic, {
        base_revision: 1,
        tasks: [
          ...(await children(epic)).map((task) => ({ task: task.id })),
          { type: 'bug', title: 'Fix the link' },
        ],
      }),
    );
    await epics.approve(epic.id, 2);
    expect((await tasks.get(epic.id)).epic!.phase).toBe('working');

    await closeAll(epic);

    await vi.waitFor(async () => {
      expect(
        (await checkDao.getAll({}, {}, em.fork())).map((row) => row.state),
      ).toEqual(['superseded', 'queued']);
    });
  });

  it('closing an epic takes its unanswered plan off what waits for the user', async () => {
    const epic = await anEpic();
    await broker.propose(PLANNER, plan(epic));
    expect(flags).toEqual([{ runId: PLANNER, action: 'approve' }]);

    await tasks.moveStatus(epic.id, { from: 'backlog', to: 'canceled' });

    await vi.waitFor(() => expect(lowered).toEqual([1]));
  });

  it('asks nothing about an epic the user closed while it was being checked', async () => {
    const epic = await approvedEpic();
    await closeAll(epic);
    await settledChecks();
    await epics.startRun(epic.id, { kind: 'check' });
    await tasks.moveStatus(epic.id, { from: 'in_progress', to: 'done' });
    flags = [];

    await broker.reportCheck('run-1', {
      epic: epic.id,
      results: [1, 2].map((criterion) => ({
        criterion,
        verdict: 'met',
        evidence: '',
      })),
    });

    expect(flags).toEqual([]);
    expect((await tasks.get(epic.id)).status).toBe('done');
  });

  it('a check whose thread ended without an answer is offered again', async () => {
    const epic = await approvedEpic();
    await closeAll(epic);
    await settledChecks();
    await epics.startRun(epic.id, { kind: 'check' });

    statuses.next({ runId: 'run-1', status: 'completed' });

    await vi.waitFor(async () => {
      expect((await tasks.get(epic.id)).epic).toMatchObject({
        phase: 'check_waiting',
        needs: 'check',
      });
    });
  });

  describe('checked in the copy main cut for it', () => {
    const COPY = 'check-00000000-0000-4000-8000-000000000000';
    const OWN = '/tmp/geniro-epics-own';
    const ELSEWHERE = '/tmp/geniro-epics-elsewhere';
    let root: string;
    const createChat = vi.fn(async (_input: { cwd: string }) => {
      await aRun('check-run', 'running');
      return { id: 'check-run' };
    });

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'geniro-epics-'));
      mkdirSync(join(root, COPY));
      createChat.mockClear();
      const runs = new TaskRunsService(
        em,
        taskDao,
        projectDao,
        runDao,
        tasks,
        {
          createChat,
          offeredApproval: () => undefined,
          sendMessage: async () => undefined,
        } as never,
        {} as never,
        {} as never,
        { resolveAutoGroupId: async () => null } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { publishUsageSignal: () => undefined } as never,
        { locationOf: async () => null } as never,
        {} as never,
        {} as never,
        {} as never,
        root,
      );
      startProjectRun = (input) => runs.startProjectRun(input);
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    /** The epic is checked in a copy of `folder`, after `meanwhile` happened. */
    async function checkIn(
      folder: string,
      {
        own = null,
        meanwhile = async () => undefined,
      }: {
        own?: string | null;
        meanwhile?: (epic: TaskWire) => Promise<unknown>;
      } = {},
    ): Promise<string> {
      const epic = await approvedEpic();
      await closeAll(epic);
      await settledChecks();
      await taskDao.updateById(
        epic.id,
        { folder: own, agentKind: 'claude' },
        em.fork(),
      );
      await meanwhile(epic);
      const sent = { kind: 'check', worktree: COPY, folder };
      return epics.startRun(epic.id, startEpicRunSchema.parse(sent)).then(
        (wire) => wire.epic!.phase,
        (error: unknown) => (error as BaseException).errorCode,
      );
    }

    const moveProject = () =>
      projectDao.updateById(project.id, { folder: ELSEWHERE }, em.fork());

    it('starts in it while the project keeps its folder', async () => {
      expect(await checkIn(project.folder)).toBe('checking');
      expect(createChat.mock.calls[0]![0].cwd).toBe(join(root, COPY));
    });

    it('starts nothing once the project has another folder, and stays due', async () => {
      expect(await checkIn(project.folder, { meanwhile: moveProject })).toBe(
        'RUN_PROJECT_MOVED',
      );
      expect(createChat).not.toHaveBeenCalled();
      expect(await epics.dueChecks(project.id)).toHaveLength(1);
    });

    it('goes by the folder the epic names, whatever the project has', async () => {
      expect(await checkIn(OWN, { own: OWN, meanwhile: moveProject })).toBe(
        'checking',
      );
    });

    it('starts nothing once the epic names another folder', async () => {
      expect(
        await checkIn(OWN, {
          own: OWN,
          meanwhile: (epic) =>
            taskDao.updateById(epic.id, { folder: ELSEWHERE }, em.fork()),
        }),
      ).toBe('RUN_PROJECT_MOVED');
      expect(createChat).not.toHaveBeenCalled();
    });
  });

  it('never hands an epic out as work, holds no slot with it and keeps it off waiting lists', async () => {
    const epic = await anEpic();
    await tasks.moveStatus(epic.id, { from: 'backlog', to: 'todo' });
    const task = await tasks.create({ projectId: project.id, title: 'T' });

    expect(
      (await taskDao.listForProject(project.id, em.fork())).map(({ id }) => id),
    ).toEqual([task.id]);
    await expect(
      tasks.update(task.id, { blockedBy: [epic.id] }),
    ).rejects.toMatchObject({ errorCode: 'EPIC_CANNOT_WAIT' });
  });

  it('refuses an epic inside an epic, and a task turned into an epic while something waits for it', async () => {
    const epic = await anEpic();
    await expect(
      tasks.create({
        projectId: project.id,
        type: 'epic',
        parentId: epic.id,
        title: 'inner',
      }),
    ).rejects.toMatchObject({ errorCode: 'EPIC_NO_PARENT' });
    const first = await tasks.create({ projectId: project.id, title: 'a' });
    await tasks.create({
      projectId: project.id,
      title: 'b',
      blockedBy: [first.id],
    });
    await expect(
      tasks.update(first.id, { type: 'epic' }),
    ).rejects.toMatchObject({ errorCode: 'EPIC_CANNOT_WAIT' });
  });

  it('a deleted epic leaves its tasks on the board', async () => {
    const epic = await approvedEpic();
    await tasks.remove(epic.id);
    const left = await taskDao.listForProject(project.id, em.fork());
    expect(left.map(({ parentId }) => parentId)).toEqual([null, null]);
  });
});
