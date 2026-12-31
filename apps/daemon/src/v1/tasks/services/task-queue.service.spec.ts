import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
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
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { RunTeamService } from '../../teams/services/run-team.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Team } from '../../teams/teams.types';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { linkWorktree } from '../__tests__/linked-worktree';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import { RefusedStartsService } from './refused-starts.service';
import { TaskEventBus } from './task-events.bus';
import {
  attachedThreadAsksReason,
  CHECKOUT_RETRY_MS,
  checkoutBusyReason,
  checkoutNotCleanReason,
  missingTeamReason,
  PREPARE_FAILURE_RETRY_MS,
  stoppedByUserReason,
  TaskQueueService,
  worktreeUnpreparedReason,
} from './task-queue.service';
import { TaskWorkplaceService } from './task-workplace.service';

/** A minimal, valid single-member team — content is irrelevant to this spec. */
const DEV_TEAM_TEAM: Team = teamOf([member('coder')], { name: 'Dev Team' });

/** What a card with a thread is told to press: Run task sits in its ⋯ menu. */
const FROM_MENU = 'open the task and choose Run task in its ⋯ menu';

/**
 * Real database, real DAOs, real `TeamStoreService` over a throwaway
 * library directory — the split under test JOINS the two, so faking either
 * side would assert the wiring and prove nothing about the join.
 *
 * This spec owns the eligible/blocked tests that used to live in
 * `ProjectQueueService`'s own spec; that service now answers `readRaw` alone
 * (see its spec for the raw-count coverage).
 */

describe('TaskQueueService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let projectQueue: ProjectQueueService;
  let service: TaskQueueService;
  let links: MachineLinks;
  let teams: TeamStoreService;
  let projectDao: ProjectDao;
  let taskDao: TaskDao;
  let runDao: RunDao;
  let em: EntityManager;
  let folder: string;
  let teamsDir: string;
  let projectId: string;
  let live: ReturnType<typeof fakeLiveWork>;
  let worktreesRoot: string;
  let taskEvents: TaskEventBus;
  let projectEvents: ProjectEventBus;

  beforeAll(async () => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-task-queue-')));
    mkdirSync(join(folder, '.git'));
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, Run, Item],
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
    rmSync(folder, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    projectDao = new ProjectDao(em);
    taskDao = new TaskDao(em);
    runDao = new RunDao(em);
    projectQueue = new ProjectQueueService(
      em,
      projectDao,
      taskDao,
      runDao,
      new ItemDao(em),
    );

    teamsDir = mkdtempSync(join(tmpdir(), 'geniro-task-queue-teams-'));
    teams = new TeamStoreService({ teamsDir });
    // Present in the library for every test unless a test says otherwise — the
    // team cases below are about a team that DOES exist.
    await teams.create(DEV_TEAM_TEAM, 'dev-team');

    live = fakeLiveWork();
    worktreesRoot = join(teamsDir, 'worktrees');
    taskEvents = new TaskEventBus();
    projectEvents = new ProjectEventBus();
    const refusedStarts = new RefusedStartsService(taskEvents, projectEvents);
    refusedStarts.onModuleInit();
    links = new MachineLinks();
    service = new TaskQueueService(
      projectQueue,
      teams,
      new TeamOverlayService(teams, projectDao, em),
      new RunTeamService(em, runDao, teams),
      new TaskWorkplaceService(
        em,
        taskDao,
        projectDao,
        runDao,
        live.liveWork,
        new TeamOverlayService(teams, projectDao, em),
        worktreesRoot,
      ),
      refusedStarts,
      taskEvents,
      links,
    );

    const project = await projectDao.create({
      name: 'board',
      folder,
      // Names a worker, because the handout asks whether each card COULD be
      // started: a project with none blocks every card on its board, which is
      // its own group of cases below rather than the background condition for
      // the ones about capacity and ordering. `coder` is the team member's
      // saved agent.
      agentId: 'coder',
      autopilotEnabled: true,
      autopilotIntakeStatus: 'todo',
      autopilotMaxConcurrent: 2,
    });
    await em.flush();
    projectId = project.id;
  });

  afterEach(() => {
    rmSync(teamsDir, { recursive: true, force: true });
    rmSync(`${teamsDir}-agents`, { recursive: true, force: true });
  });

  async function addTask(
    title: string,
    status: Task['status'],
    position: number,
    runId: string | null = null,
  ): Promise<Task> {
    const task = await taskDao.create({
      projectId,
      title,
      status,
      position,
      runId,
    });
    await em.flush();
    return task;
  }

  async function addRun(
    status: Run['status'],
    agentKind: Run['agentKind'] = 'claude',
  ): Promise<Run> {
    const run = await runDao.create({ status, agentKind });
    await em.flush();
    return run;
  }

  async function arm(patch: Partial<Project>): Promise<void> {
    const project = await projectDao.getById(projectId, em);
    Object.assign(project as Project, patch);
    await em.flush();
  }

  it.each<[string, 'no-answer' | 'needs-update', string, boolean]>([
    ['does not answer', 'no-answer', 'Dev server does not answer.', true],
    ['needs an update', 'needs-update', 'Dev server needs an update.', false],
  ])(
    'holds a card whose server %s, and says so',
    async (_, state, reason, retries) => {
      links.set({
        machines: [
          {
            id: 'dev-server',
            name: 'Dev server',
            geniroId: 'g',
            state,
            silentSince: null,
            port: null,
            session: null,
          },
        ],
      });
      const card = await addTask('far', 'todo', 0);
      await taskDao.updateById(card.id, { location: 'machine:dev-server' }, em);

      const queue = await service.read(projectId);

      expect(queue.eligible).toEqual([]);
      expect(queue.blocked).toMatchObject([
        { id: card.id, kind: 'machine', reason },
      ]);
      expect(queue.blocked[0]!.retryInMs !== null).toBe(retries);
    },
  );

  it('hands out the intake column, oldest first, when nothing is running', async () => {
    await addTask('second', 'todo', 1);
    await addTask('first', 'todo', 0);
    await addTask('not intake', 'backlog', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible.map((task) => task.title)).toEqual([
      'first',
      'second',
    ]);
    expect(queue.waiting).toBe(2);
    expect(queue.running).toBe(0);
    expect(queue.cap).toBe(2);
  });

  // The handout is what the conductor cuts a worktree from, and it runs in
  // another process with only this reply in hand — so the inheritance is
  // resolved HERE. A card that names no folder takes the project's; one that
  // names its own keeps it, which is the whole point of the column.
  it('leaves a task whose run the user STOPPED to the user — the armed autopilot never restarts it', async () => {
    // REPORTED as "i stopped thread - and i seee my messae was sent second
    // time": the settle returns a stopped card to the intake column so a press
    // can start it again, and the armed autopilot read that as waiting work,
    // restarting the card within seconds and re-sending its brief.
    const stoppedRun = await addRun('cancelled');
    await addTask('stopped by me', 'todo', 0, stoppedRun.id);
    await addTask('waiting', 'todo', 1);

    const queue = await service.read(projectId);

    expect(queue.eligible.map((task) => task.title)).toEqual(['waiting']);
    expect(queue.blocked).toEqual([
      expect.objectContaining({
        title: 'stopped by me',
        identifier: null,
        reason: stoppedByUserReason(FROM_MENU),
        // A Run press answers it, not the run settings — and nothing retries.
        kind: 'stopped',
        retryInMs: null,
      }),
    ]);
  });

  it('does not flag a stopped task on a DISARMED board — nothing unattended would restart it', async () => {
    await arm({ autopilotEnabled: false });
    const stoppedRun = await addRun('cancelled');
    await addTask('stopped by me', 'todo', 0, stoppedRun.id);

    const queue = await service.read(projectId);

    expect(queue.blocked).toEqual([]);
  });

  it('starts nothing from a project saved with Done as its intake column, and keeps the setting', async () => {
    await arm({ autopilotIntakeStatus: 'done' });
    await addTask('closed by hand', 'done', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible).toEqual([]);
    expect(queue.waiting).toBe(0);
    expect(queue.intakeStatus).toBe('done');
  });

  it('offers a card on its way to a server neither again nor in place of the next one', async () => {
    const head = await addTask('head', 'todo', 0);
    await addTask('behind', 'todo', 1);
    await addTask('third', 'todo', 2);
    const letGo = projectQueue.holdSlot(projectId, head.id);
    const handedOut = async (): Promise<unknown> => {
      const queue = await service.read(projectId);
      return [queue.running, queue.eligible.map((task) => task.title)];
    };

    await expect(handedOut()).resolves.toEqual([1, ['behind']]);
    letGo();
    await expect(handedOut()).resolves.toEqual([0, ['head', 'behind']]);
  });

  describe('a card whose start was refused for good', () => {
    let head: Task;
    beforeEach(async () => {
      await arm({ autopilotMaxConcurrent: 1 });
      head = await addTask('head', 'todo', 0);
      await addTask('behind', 'todo', 1);
      await service.holdRefusedStart(head, 'claude is not installed.');
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const handedOut = async (): Promise<string[]> =>
      (await service.read(projectId)).eligible.map((task) => task.title);

    it('stays held with its reason however long nothing changes, and the card behind it is handed out', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: Date.now() + 30 * 24 * 60 * 60_000,
      });

      const queue = await service.read(projectId);

      expect(queue.eligible.map((task) => task.title)).toEqual(['behind']);
      expect(queue.blocked).toEqual([
        {
          id: head.id,
          title: 'head',
          identifier: null,
          kind: 'start',
          retryInMs: null,
          reason:
            'its agent could not be started: claude is not installed — once that is fixed, open the task and press Run task, or switch the autopilot off and on; until then it leaves this task alone',
        },
      ]);
    });

    it('keeps its reason while no slot is free', async () => {
      const run = await runDao.create({
        status: 'running',
        agentKind: 'claude',
        teamId: null,
      });
      await em.flush();
      await addTask('at work', 'in_progress', 0, run.id);

      const queue = await service.read(projectId);

      expect(queue.eligible).toEqual([]);
      expect(queue.blocked.map((task) => task.id)).toEqual([head.id]);
    });

    it.each<[string, () => Promise<unknown>]>([
      [
        'the card is edited',
        () =>
          em.nativeUpdate(Task, { id: head.id }, { description: 'Try again' }),
      ],
      [
        'the project’s run settings change',
        () =>
          em.nativeUpdate(
            Project,
            { id: projectId },
            { agentId: null, teamSlug: 'dev-team' },
          ),
      ],
      [
        'the card leaves its column, as a Run press makes it do',
        async () => {
          taskEvents.publishTaskChanged({
            taskId: head.id,
            projectId,
            status: 'in_progress',
          });
        },
      ],
      [
        'the project’s autopilot is switched',
        async () => projectEvents.publishAutopilotSwitch(projectId),
      ],
    ])('is handed out again once %s', async (_, act) => {
      expect(await handedOut()).toEqual(['behind']);

      await act();
      em.clear();

      expect(await handedOut()).toEqual(['head']);
    });

    it('is handed out again once its epic is given to somebody else', async () => {
      const epic = await taskDao.create({
        projectId,
        type: 'epic',
        title: 'The whole',
        status: 'in_progress',
        position: 0,
        teamSlug: 'gone',
      });
      await em.nativeUpdate(Task, { id: head.id }, { parentId: epic.id });
      em.clear();
      expect((await service.read(projectId)).blocked).toEqual([
        expect.objectContaining({ id: head.id, kind: 'missing-team' }),
      ]);

      await em.nativeUpdate(Task, { id: epic.id }, { teamSlug: 'dev-team' });
      em.clear();

      expect(await handedOut()).toEqual(['head']);
    });

    it('stays held when only its place in the column, or another project’s autopilot, changes', async () => {
      await em.nativeUpdate(
        Task,
        { id: head.id },
        { position: 7, updatedAt: new Date(Date.now() + 1_000) },
      );
      projectEvents.publishAutopilotSwitch('another-project');
      em.clear();

      expect(await handedOut()).toEqual(['behind']);
    });

    it.each<[string, () => Promise<unknown>]>([
      [
        'its team is saved',
        async () => {
          const { team } = await teams.get('dev-team');
          await teams.save('dev-team', { ...team, description: 'Now better' });
        },
      ],
      [
        'one of its agents is saved',
        async () => {
          const { agent } = await teams.agents.get('coder');
          await teams.agents.save('coder', {
            agent: { ...agent, role: 'Reads the CLI' },
          });
        },
      ],
    ])('is handed out again once %s', async (_, act) => {
      await em.nativeUpdate(Task, { id: head.id }, { teamSlug: 'dev-team' });
      em.clear();
      await service.holdRefusedStart(head, 'coder names no CLI');
      expect(await handedOut()).toEqual(['behind']);

      await act();

      expect(await handedOut()).toEqual(['head']);
    });

    it('is not held when it left the column before the refusal was reported', async () => {
      const gone = await addTask('gone', 'in_progress', 0);

      await service.holdRefusedStart(gone, 'x');
      await em.nativeUpdate(Task, { id: gone.id }, { status: 'todo' });
      em.clear();

      expect(
        (await service.read(projectId)).blocked.map((task) => task.id),
      ).toEqual([head.id]);
    });
  });

  describe('a card whose worktree main could not prepare', () => {
    const GIT_LINE =
      "fatal: 'geniro/task-x' is already used by worktree at '/tmp/x'";
    // Only `Date` is frozen, so the hold's remainder the service measures is
    // exact; the database and its timers run as usual.
    beforeEach(() => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-10-16T12:00:00Z'),
      });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const failedAgo = async (task: Task, ms: number): Promise<void> => {
      await taskDao.setPrepareFailure(
        task.id,
        { at: new Date(Date.now() - ms), reason: GIT_LINE, cause: 'worktree' },
        em,
      );
    };

    it('is held in blocked with git’s reason, and does not take the one free slot from the card behind it', async () => {
      // The starvation this exists for: cap 1, the failing card at the head of
      // the column, handed out (and failing) on every tick.
      await arm({ autopilotMaxConcurrent: 1 });
      const head = await addTask('head', 'todo', 0);
      await addTask('behind', 'todo', 1);
      await failedAgo(head, 30_000);

      const queue = await service.read(projectId);

      expect(queue.eligible.map((task) => task.title)).toEqual(['behind']);
      expect(queue.blocked).toEqual([
        {
          id: head.id,
          title: 'head',
          identifier: null,
          reason: worktreeUnpreparedReason(
            GIT_LINE,
            'open the task and press Run task',
          ),
          kind: 'worktree',
          // What is left of the hold, so an open board can re-read then.
          retryInMs: 5 * 60_000 - 30_000,
        },
      ]);
      expect(queue.blocked[0]?.reason).toContain(GIT_LINE);
    });

    it.each([
      ['exactly', PREPARE_FAILURE_RETRY_MS],
      ['a second past', PREPARE_FAILURE_RETRY_MS + 1_000],
    ])(
      'is handed out again %s the backoff, so a failure that healed does not park it',
      async (_, ago) => {
        await arm({ autopilotMaxConcurrent: 1 });
        const head = await addTask('head', 'todo', 0);
        await addTask('behind', 'todo', 1);
        await failedAgo(head, ago);

        const queue = await service.read(projectId);

        expect(queue.eligible.map((task) => task.title)).toEqual(['head']);
        expect(queue.blocked).toEqual([]);
      },
    );

    it('is handed out when its mark lies in the future — a clock set back must not hold it for hours', async () => {
      await arm({ autopilotMaxConcurrent: 1 });
      const head = await addTask('head', 'todo', 0);
      await failedAgo(head, -60 * 60_000);

      const queue = await service.read(projectId);

      expect(queue.eligible.map((task) => task.title)).toEqual(['head']);
    });

    it('is reported by its settings problem, not as a timed hold, when it has both', async () => {
      // The run settings are where that one is answered; a worktree kind would
      // hide the button that leads there for the rest of the hold.
      await arm({ agentKind: null, agentId: null, teamSlug: null });
      const head = await addTask('head', 'todo', 0);
      await failedAgo(head, 30_000);

      const queue = await service.read(projectId);

      expect(queue.blocked).toEqual([
        expect.objectContaining({ id: head.id, kind: 'run-target' }),
      ]);
    });

    it('is not flagged on a DISARMED board — only the autopilot is held by it', async () => {
      await arm({ autopilotEnabled: false });
      const head = await addTask('head', 'todo', 0);
      await failedAgo(head, 30_000);

      const queue = await service.read(projectId);

      expect(queue.blocked).toEqual([]);
    });
  });

  describe('a card that works in the current checkout', () => {
    const RUN_STEP = 'open the task and press Run task';

    const threadIn = async (
      cwd: string,
      patch: Partial<Run> = {},
    ): Promise<Run> => {
      const run = await runDao.create({
        status: 'running',
        agentKind: 'claude',
        cwd,
        title: 'Fix login',
        ...patch,
      });
      await em.flush();
      return run;
    };
    const notClean = async (task: Task, ago: number): Promise<void> => {
      await taskDao.setPrepareFailure(
        task.id,
        {
          at: new Date(Date.now() - ago),
          reason: 'its folder has 3 files with uncommitted changes',
          cause: 'checkout',
        },
        em,
      );
    };

    beforeEach(async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-10-16T12:00:00Z'),
      });
      await arm({ createWorktree: false });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('is handed out marked so, one card per checkout, while cards with a worktree keep the other slots', async () => {
      const first = await addTask('first', 'todo', 0);
      const second = await addTask('second', 'todo', 1);
      const isolated = await addTask('isolated', 'todo', 2);
      isolated.createWorktree = true;
      await em.flush();

      const queue = await service.read(projectId);

      expect(queue.eligible.map(({ id, checkout }) => [id, checkout])).toEqual([
        [first.id, true],
        [isolated.id, false],
      ]);
      expect(queue.queued.map(({ id }) => id)).toContain(second.id);
    });

    it.each<[string, Partial<Run>, boolean]>([
      ['an ordinary chat working there', {}, false],
      [
        'a finished one with a command left running',
        { status: 'completed' },
        true,
      ],
    ])(
      'waits for %s, names it, and gives the slot to a card with a worktree',
      async (_, patch, held) => {
        await arm({ autopilotMaxConcurrent: 1 });
        const chat = await threadIn(folder, patch);
        if (held) {
          live.hold(chat.id, 'background command');
        }
        const head = await addTask('head', 'todo', 0);
        const isolated = await addTask('isolated', 'todo', 1);
        isolated.createWorktree = true;
        await em.flush();

        const queue = await service.read(projectId);

        expect(queue.eligible.map((task) => task.id)).toEqual([isolated.id]);
        expect(queue.blocked).toEqual([
          {
            id: head.id,
            title: 'head',
            identifier: null,
            reason: checkoutBusyReason(
              [{ runId: chat.id, title: 'Fix login', taskIdentifier: null }],
              RUN_STEP,
            ),
            kind: 'checkout',
            retryInMs: CHECKOUT_RETRY_MS,
          },
        ]);
        expect(queue.blocked[0]?.reason).toContain('Fix login');
      },
    );

    it('is not held by a finished thread, an archived one, or one in a worktree inside the folder', async () => {
      const nested = join(folder, 'nested-worktree');
      mkdirSync(nested, { recursive: true });
      writeFileSync(join(nested, '.git'), 'gitdir: /nowhere\n');
      await threadIn(folder, { status: 'completed' });
      await threadIn(folder, { archivedAt: new Date() });
      await threadIn(nested);
      const card = await addTask('card', 'todo', 0);

      const queue = await service.read(projectId);

      expect(queue.eligible.map((task) => task.id)).toEqual([card.id]);
      expect(queue.blocked).toEqual([]);
    });

    it('is held a minute over uncommitted changes, with what was found', async () => {
      const head = await addTask('head', 'todo', 0);
      await notClean(head, 20_000);

      const queue = await service.read(projectId);

      expect(queue.eligible).toEqual([]);
      expect(queue.blocked).toEqual([
        expect.objectContaining({
          id: head.id,
          kind: 'checkout',
          reason: checkoutNotCleanReason(
            'its folder has 3 files with uncommitted changes',
            RUN_STEP,
          ),
          retryInMs: 40_000,
        }),
      ]);

      await notClean(head, CHECKOUT_RETRY_MS);
      expect(
        (await service.read(projectId)).eligible.map((task) => task.id),
      ).toEqual([head.id]);
    });

    it('is not held over uncommitted changes once it is set to get a worktree', async () => {
      const head = await addTask('head', 'todo', 0);
      await notClean(head, 20_000);
      head.createWorktree = true;
      await em.flush();

      const queue = await service.read(projectId);

      expect(queue.eligible).toMatchObject([{ id: head.id, checkout: false }]);
    });
  });

  describe('a card whose folder is in no git repository, with a worktree for each task', () => {
    let plain: string;

    beforeEach(async () => {
      plain = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-plain-')));
      await arm({ autopilotMaxConcurrent: 3 });
    });
    afterEach(() => rmSync(plain, { recursive: true, force: true }));

    const plainCard = async (title: string, position: number) => {
      const card = await addTask(title, 'todo', position);
      card.folder = plain;
      await em.flush();
      return card;
    };

    it('is handed out one at a time, while cards of a git folder all go side by side', async () => {
      const first = await plainCard('first', 0);
      await plainCard('second', 1);
      const git = [
        await addTask('git one', 'todo', 2),
        await addTask('git two', 'todo', 3),
      ];

      const queue = await service.read(projectId);

      expect(queue.eligible.map(({ id, checkout }) => [id, checkout])).toEqual([
        [first.id, true],
        ...git.map(({ id }) => [id, false]),
      ]);
    });

    it('waits for the thread working there, by name, and is handed out once it ends', async () => {
      const run = await runDao.create({
        status: 'running',
        agentKind: 'claude',
        cwd: plain,
        title: 'Tidy the notes',
      });
      const second = await plainCard('second', 0);

      const held = await service.read(projectId);

      expect(held.eligible).toEqual([]);
      expect(held.blocked).toEqual([
        expect.objectContaining({
          id: second.id,
          kind: 'checkout',
          reason: expect.stringContaining('"Tidy the notes" is working'),
          retryInMs: CHECKOUT_RETRY_MS,
        }),
      ]);

      await runDao.updateById(run.id, { status: 'completed' }, em);
      expect(
        (await service.read(projectId)).eligible.map(({ id }) => id),
      ).toEqual([second.id]);
    });
  });

  it('keeps a stopped task the user’s after they carried its THREAD on themselves', async () => {
    // The same report reached by a second road. Typing into the stopped
    // thread moves its run to `running` and then `completed`, and a run that
    // no longer reads `cancelled` was the end of the only record of the Stop —
    // so the card went back to being waiting work and the autopilot continued
    // it with the whole brief again. The mark is the CARD's now.
    const carriedOn = await addRun('completed');
    const task = await addTask('stopped by me', 'todo', 0, carriedOn.id);
    await taskDao.setStoppedAt(task.id, new Date(), em);
    await addTask('waiting', 'todo', 1);

    const queue = await service.read(projectId);

    expect(queue.eligible.map((row) => row.title)).toEqual(['waiting']);
    expect(queue.blocked).toEqual([
      expect.objectContaining({
        title: 'stopped by me',
        identifier: null,
        reason: stoppedByUserReason(FROM_MENU),
      }),
    ]);
  });

  it.each([
    ['crash', 'the daemon crashed'],
    ['unknown', 'the daemon stopped unexpectedly'],
  ] as const)(
    'holds a card a %s cut off, and says why on the board',
    async (cause, clause) => {
      const run = await addRun('failed');
      const task = await addTask('cut off', 'todo', 0, run.id);
      await taskDao.setStoppedAt(task.id, new Date(), em, cause);
      await addTask('waiting', 'todo', 1);

      const queue = await service.read(projectId);

      expect(queue.eligible.map((row) => row.title)).toEqual(['waiting']);
      expect(queue.blocked).toEqual([
        expect.objectContaining({
          title: 'cut off',
          identifier: null,
          reason: `${clause} while its agent was working — check the worktree, then open the task and choose Run task in its ⋯ menu to continue`,
        }),
      ]);
    },
  );

  it('never hands out an intake card whose run is still LIVE', async () => {
    // Being worked — in its thread, or after a hand drag out of `in_progress`
    // — is not waiting. The start route refuses it (`TASK_ALREADY_RUNNING`),
    // so handing it out cost a worktree cut and given back on every tick.
    const live = await addRun('running');
    await addTask('being worked', 'todo', 0, live.id);
    await addTask('waiting', 'todo', 1);

    const queue = await service.read(projectId);

    expect(queue.eligible.map((row) => row.title)).toEqual(['waiting']);
    // Drawn as working rather than as refused — nothing about it is broken.
    expect(queue.blocked).toEqual([]);
    expect(queue.active.map((row) => row.runId)).toEqual([live.id]);
  });

  describe('a card attached to its thread', () => {
    it('reports runAttached on a queued card whose attach linked a thread, and not on one its own start made', async () => {
      const attachedRun = await runDao.create({
        status: 'completed',
        agentKind: 'claude',
        teamId: null,
        approval: 'auto',
      });
      const startedRun = await runDao.create({
        status: 'completed',
        agentKind: 'claude',
        teamId: null,
      });
      await em.flush();
      const attached = await addTask('attached', 'todo', 0, attachedRun.id);
      const started = await addTask('started', 'todo', 1, startedRun.id);
      const row = await taskDao.getById(attached.id, em);
      (row as Task).runAttachedAt = new Date();
      await em.flush();

      const queue = await service.read(projectId);

      expect(
        queue.eligible.find((task) => task.id === attached.id),
      ).toMatchObject({
        runAttached: true,
      });
      expect(
        queue.eligible.find((task) => task.id === started.id),
      ).toMatchObject({
        runAttached: false,
      });
    });
  });

  describe('a card attached to a thread that may ask', () => {
    const attach = async (run: Partial<Run>, position = 0): Promise<Task> => {
      const thread = await runDao.create({
        status: 'completed',
        agentKind: 'claude',
        title: 'Fix login',
        ...run,
      });
      await em.flush();
      const card = await addTask('attached', 'todo', position, thread.id);
      (await taskDao.getById(card.id, em))!.runAttachedAt = new Date();
      await em.flush();
      return card;
    };
    const askingTeam = teamSnapshotOf(
      teamOf([member('lead'), member('coder', { approval: 'ask' })], {
        name: 'Dev Team',
      }),
    );

    it.each([
      ['team', { teamId: 'dev-team', teamSnapshot: askingTeam }],
      [
        'team no copy of which can be read',
        { teamId: 'dev-team', teamSnapshot: '{' },
      ],
      ['chat', { teamId: null, approval: 'ask' as const }],
      ['chat with no mode of its own', { teamId: null, approval: null }],
    ])(
      'holds a card of an attached %s in blocked, and gives the one free slot to the card behind it',
      async (_kind, run) => {
        await arm({ autopilotMaxConcurrent: 1 });
        const card = await attach(run);
        const plain = await addTask('plain', 'todo', 1);

        const queue = await service.read(projectId);

        expect(queue.eligible.map((task) => task.id)).toEqual([plain.id]);
        expect(queue.waiting).toBe(1);
        expect(queue.blocked).toEqual([
          expect.objectContaining({
            id: card.id,
            kind: 'attached',
            reason: attachedThreadAsksReason('Fix login', FROM_MENU),
            retryInMs: null,
          }),
        ]);
      },
    );

    it('hands out a card whose attached team thread has every member in auto', async () => {
      const card = await attach({
        teamId: 'dev-team',
        teamSnapshot: teamSnapshotOf(DEV_TEAM_TEAM),
      });

      const queue = await service.read(projectId);

      expect(queue.eligible).toMatchObject([
        { id: card.id, runAttached: true },
      ]);
      expect(queue.blocked).toEqual([]);
    });

    it('hands out a card whose OWN earlier thread still asks, since starting it puts that thread in auto', async () => {
      const card = await attach({
        teamId: 'dev-team',
        teamSnapshot: askingTeam,
      });
      (await taskDao.getById(card.id, em))!.runAttachedAt = null;
      await em.flush();

      const queue = await service.read(projectId);

      expect(queue.eligible.map((task) => task.id)).toEqual([card.id]);
    });

    it('is not held on a DISARMED board — only the autopilot leaves it alone', async () => {
      await arm({ autopilotEnabled: false });
      await attach({ teamId: 'dev-team', teamSnapshot: askingTeam });

      expect((await service.read(projectId)).blocked).toEqual([]);
    });
  });

  describe('a card whose run finished', () => {
    async function addFinishedRun(teamId: string | null): Promise<Run> {
      const run = await runDao.create({
        status: 'completed',
        agentKind: 'claude',
        teamId,
      });
      await em.flush();
      return run;
    }

    it.each([
      ['chat', null],
      ['team', 'dev-team'],
    ] as const)(
      'is neither handed out nor blocked from an in_progress intake, for a finished %s run',
      async (_kind, teamId) => {
        await arm({ autopilotIntakeStatus: 'in_progress' });
        const run = await addFinishedRun(teamId);
        await addTask('finished', 'in_progress', 0, run.id);
        await addTask('waiting', 'in_progress', 1);

        const queue = await service.read(projectId);

        expect(queue.eligible.map((task) => task.title)).toEqual(['waiting']);
        expect(queue.blocked).toEqual([]);
      },
    );

    it.each(['todo', 'backlog'] as const)(
      'is still handed out from a %s intake, as it always was',
      async (intake) => {
        await arm({ autopilotIntakeStatus: intake });
        const run = await addFinishedRun(null);
        await addTask('finished', intake, 0, run.id);

        const queue = await service.read(projectId);

        expect(queue.eligible.map((task) => task.title)).toEqual(['finished']);
      },
    );

    it('is still held as stopped when its user stopped it before carrying the thread on', async () => {
      await arm({ autopilotIntakeStatus: 'in_progress' });
      const run = await addFinishedRun(null);
      const task = await addTask('stopped', 'in_progress', 0, run.id);
      await taskDao.setStoppedAt(task.id, new Date(), em);

      const queue = await service.read(projectId);

      expect(queue.eligible).toEqual([]);
      expect(queue.blocked).toEqual([
        expect.objectContaining({
          title: 'stopped',
          kind: 'stopped',
          reason: stoppedByUserReason(FROM_MENU),
        }),
      ]);
    });
  });

  it('hands out a begun card from the repository its copy is in, once the project has another folder', async () => {
    const before = realpathSync(mkdtempSync(join(teamsDir, 'before-')));
    const begun = await addTask('begun', 'todo', 0);
    const fresh = await addTask('fresh', 'todo', 1);
    begun.worktreePath = linkWorktree(before, join(worktreesRoot, begun.id));
    await em.flush();

    const queue = await service.read(projectId);

    expect(
      Object.fromEntries(queue.eligible.map((task) => [task.id, task.folder])),
    ).toEqual({ [begun.id]: before, [fresh.id]: folder });
  });

  it('hands out the folder each CARD names, else the project one', async () => {
    const own = mkdtempSync(join(tmpdir(), 'geniro-card-'));
    try {
      const inherits = await addTask('inherits', 'todo', 0);
      const names = await addTask('names its own', 'todo', 1);
      names.folder = own;
      await em.flush();

      const queue = await service.read(projectId);

      expect(
        Object.fromEntries(
          queue.eligible.map((task) => [task.id, task.folder]),
        ),
      ).toEqual({ [inherits.id]: folder, [names.id]: own });
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  });

  // The conductor cuts a worktree BEFORE it asks the daemon to start the run,
  // so a card the start route would refuse costs a `git worktree add` and a
  // prune every tick, forever — the breaker cannot end it, because a run that
  // never started never failed. Keeping such a card out of `eligible` is what
  // stops that, and naming it is what lets the board explain itself.
  it('blocks a card no rung names an agent or a team for', async () => {
    await arm({ agentKind: null, agentId: null, teamSlug: null });
    const orphan = await addTask('nothing to run me', 'todo', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible).toEqual([]);
    expect(queue.blocked).toEqual([
      {
        id: orphan.id,
        title: 'nothing to run me',
        identifier: null,
        reason: expect.any(String),
        kind: 'run-target',
        retryInMs: null,
      },
    ]);
    // Not waiting: the autopilot would never start it, so `waiting` leaves
    // it out and `blocked` names it.
    expect(queue.waiting).toBe(0);
  });

  it.each<[string, Team]>([
    ['runs every member on auto', DEV_TEAM_TEAM],
    [
      'has a member that asks',
      teamOf([member('coder', { approval: 'ask' })], { name: 'Dev Team' }),
    ],
    [
      'has a pool member that is not on auto',
      teamOf(
        [
          member('coder', {
            pool: [{ agent: 'codex', approval: 'acceptEdits' }],
          }),
        ],
        { name: 'Dev Team' },
      ),
    ],
  ])('HANDS OUT a card whose team %s', async (_, team) => {
    await teams.create(team, 'board-team');
    await arm({ agentKind: null, teamSlug: 'board-team' });
    const card = await addTask('run me as a team', 'todo', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible.map((task) => task.id)).toEqual([card.id]);
    expect(queue.blocked).toEqual([]);
  });

  it('HANDS OUT a card when the project’s based team puts a member on ask', async () => {
    await arm({ agentKind: null, teamSlug: 'dev-team' });
    await teams.createBased(
      {
        name: 'Dev web',
        basedOn: 'dev-team',
        projectId,
        changes: { members: { coder: { settings: { approval: 'ask' } } } },
      },
      'dev-web',
    );
    const card = await addTask('run me as a team', 'todo', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible.map((task) => task.id)).toEqual([card.id]);
    expect(queue.blocked).toEqual([]);
  });

  it('holds a card whose based team cannot be put together, without failing the rest of the board', async () => {
    await arm({ agentKind: null, teamSlug: 'dev-team' });
    await teams.createBased(
      { name: 'Dev web', basedOn: 'dev-team', projectId },
      'dev-web',
    );
    writeFileSync(
      teams.locate('dev-web').path,
      `name: Dev web
project: ${projectId}
basedOn: dev-team
changes:
  instructionBlocks:
    - { id: b, title: One, text: x, audience: everyone }
    - { id: b, title: Two, text: y, audience: everyone }
`,
    );
    const card = await addTask('run me as a team', 'todo', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible).toEqual([]);
    expect(queue.blocked).toMatchObject([
      {
        id: card.id,
        reason: 'Team “Dev web” can’t be put together.',
        detail: expect.stringMatching(/dev-web\.team\.yaml\n.*Duplicate/),
        kind: 'overlay',
      },
    ]);
  });

  // A card naming a team the LIBRARY no longer holds — a team deleted
  // out from under a task (a rename keeps the file, so deletion is the
  // reachable cause; see `TeamStoreService.save`/`delete`). Without this
  // check the card would be handed out and refused by every start.
  it('blocks a card whose team slug is not in the library, with a reason naming it', async () => {
    await arm({ agentKind: null, agentId: null, teamSlug: null });
    const card = await addTask('run me as a ghost team', 'todo', 0);
    card.teamSlug = 'ghost-team';
    await em.flush();

    const queue = await service.read(projectId);

    expect(queue.eligible).toEqual([]);
    expect(queue.blocked).toEqual([
      {
        id: card.id,
        title: 'run me as a ghost team',
        identifier: null,
        reason: missingTeamReason('ghost-team'),
        kind: 'missing-team',
        retryInMs: null,
      },
    ]);
  });

  // A blocked card must not occupy one of the slots the handout is narrowed
  // to, or one misconfigured card at the head of a cap-1 column would starve
  // every runnable card behind it — the same standstill, reached the other way.
  it('does not let a blocked card consume a free slot', async () => {
    // The project names nothing, so a card is runnable only if it says so
    // itself. `blocked` sits at position 0 — ahead of `runnable` in the very
    // ordering the cap is applied to.
    await arm({
      agentKind: null,
      agentId: null,
      teamSlug: null,
      autopilotMaxConcurrent: 1,
    });
    await addTask('blocked', 'todo', 0);
    const runnable = await addTask('runnable', 'todo', 1);
    runnable.agentKind = 'claude';
    await em.flush();

    const queue = await service.read(projectId);

    expect(queue.eligible.map((task) => task.title)).toEqual(['runnable']);
    expect(queue.blocked.map((task) => task.title)).toEqual(['blocked']);
  });

  it('reports blocked cards even while the autopilot is disarmed', async () => {
    // A card naming nothing is broken whether or not the timer is running, and
    // a user who arms the project to find out why nothing happens has been
    // told nothing.
    await arm({
      agentKind: null,
      agentId: null,
      teamSlug: null,
      autopilotEnabled: false,
    });
    await addTask('nothing to run me', 'todo', 0);

    const queue = await service.read(projectId);

    expect(queue.eligible).toEqual([]);
    expect(queue.blocked).toHaveLength(1);
  });

  it('names a MISSING team on a disarmed board too, not just an armed one', async () => {
    // The library check used to sit inside the 'team-unattended' arm, which
    // `resolveRunTarget` only produces under 'autopilot' — so on a disarmed
    // board a card naming a deleted team resolved cleanly to
    // `{kind: 'team'}` and landed in `startable`. Nothing said it was
    // broken, and a hand press cut a worktree before 404ing
    // TEAM_NOT_FOUND: the same dead end the armed board's churn loop is,
    // reached by the one door left open there.
    await arm({
      agentKind: null,
      agentId: null,
      teamSlug: null,
      autopilotEnabled: false,
    });
    const card = await addTask('run me as a ghost team', 'todo', 0);
    card.teamSlug = 'ghost-team';
    await em.flush();

    const queue = await service.read(projectId);

    expect(queue.blocked).toEqual([
      {
        id: card.id,
        title: 'run me as a ghost team',
        identifier: null,
        reason: missingTeamReason('ghost-team'),
        kind: 'missing-team',
        retryInMs: null,
      },
    ]);
  });

  it('narrows the handout to the free slots', async () => {
    const run = await addRun('running');
    await addTask('working', 'in_progress', 0, run.id);
    await addTask('a', 'todo', 1);
    await addTask('b', 'todo', 2);

    const queue = await service.read(projectId);

    expect(queue.running).toBe(1);
    // Two waiting, a cap of two, one slot taken — so one goes out, not two.
    expect(queue.waiting).toBe(2);
    expect(queue.eligible.map((task) => task.title)).toEqual(['a']);
  });

  describe('cards blocked by other cards', () => {
    async function blockBy(task: Task, ...blockers: Task[]): Promise<void> {
      task.blockedBy = JSON.stringify(blockers.map((blocker) => blocker.id));
      await em.flush();
    }

    it('holds a card while a card it is blocked by is not done, and hands it out once that one is', async () => {
      const blocker = await addTask('design system', 'backlog', 0);
      const card = await addTask('part 1', 'todo', 0);
      await blockBy(card, blocker);

      const held = await service.read(projectId);
      expect(held.eligible.map((t) => t.id)).toEqual([]);
      expect(held.blocked).toEqual([
        {
          id: card.id,
          title: 'part 1',
          identifier: null,
          reason: expect.stringContaining('"design system" (backlog)'),
          kind: 'dependency',
          retryInMs: null,
        },
      ]);

      blocker.status = 'done';
      await em.flush();

      const freed = await service.read(projectId);
      expect(freed.eligible.map((t) => t.id)).toEqual([card.id]);
      expect(freed.blocked).toEqual([]);
    });

    it('keeps holding while any one of several blockers is unfinished', async () => {
      const done = await addTask('done one', 'done', 0);
      const open = await addTask('open one', 'in_review', 0);
      const card = await addTask('card', 'todo', 0);
      await blockBy(card, done, open);

      const queue = await service.read(projectId);
      expect(queue.blocked.map((t) => t.reason)).toEqual([
        expect.stringContaining('"open one" (in_review)'),
      ]);
      expect(queue.blocked[0]!.reason).not.toContain('done one');
    });

    it('lets a deleted blocker stop blocking', async () => {
      const blocker = await addTask('gone', 'todo', 1);
      const card = await addTask('card', 'todo', 0);
      await blockBy(card, blocker);
      await taskDao.deleteById(blocker.id);
      await em.flush();

      const queue = await service.read(projectId);
      expect(queue.eligible.map((t) => t.id)).toEqual([card.id]);
      expect(queue.blocked).toEqual([]);
    });

    it('reports a run-settings problem ahead of the wait, since only a person can fix it', async () => {
      const blocker = await addTask('blocker', 'backlog', 0);
      const card = await addTask('ghost', 'todo', 0);
      card.teamSlug = 'ghost-team';
      await blockBy(card, blocker);

      expect(
        (await service.read(projectId)).blocked.map((t) => t.kind),
      ).toEqual(['missing-team']);
    });

    it('does not report the hold on a disarmed board, where a Run press is the only start', async () => {
      const project = await projectDao.getById(projectId);
      project!.autopilotEnabled = false;
      const blocker = await addTask('blocker', 'backlog', 0);
      const card = await addTask('card', 'todo', 0);
      await blockBy(card, blocker);

      expect((await service.read(projectId)).blocked).toEqual([]);
    });
  });
  describe('the whole queue, for the slots readout', () => {
    async function busy(count: number): Promise<void> {
      for (let i = 0; i < count; i += 1) {
        await addTask(
          `working ${i}`,
          'in_progress',
          i,
          (await addRun('running')).id,
        );
      }
    }

    it('lists every waiting card in hand-out order while every slot is taken, handing none out', async () => {
      await busy(2);
      for (const position of [5, 2, 9, 0, 7]) {
        await addTask(`card ${position}`, 'todo', position);
      }

      const queue = await service.read(projectId);

      expect(queue.eligible).toEqual([]);
      expect(queue.queued.map((task) => task.title)).toEqual([
        'card 0',
        'card 2',
        'card 5',
        'card 7',
        'card 9',
      ]);
    });

    it('still lists the queue while the autopilot waits out a usage limit', async () => {
      await arm({ autopilotLimitUntil: new Date(Date.now() + 3_600_000) });
      await addTask('waits', 'todo', 0);

      const queue = await service.read(projectId);

      expect(queue.eligible).toEqual([]);
      expect(queue.queued.map((task) => task.title)).toEqual(['waits']);
    });

    it('names each queued and blocked card by its key', async () => {
      await arm({ taskKey: 'WEB' });
      const queued = await addTask('queued', 'todo', 0);
      queued.number = 47;
      const stopped = await addTask(
        'stopped',
        'todo',
        1,
        (await addRun('cancelled')).id,
      );
      stopped.number = 45;
      await em.flush();

      const queue = await service.read(projectId);

      expect(queue.queued.map((task) => task.identifier)).toEqual(['WEB-47']);
      expect(queue.blocked.map((task) => task.identifier)).toEqual(['WEB-45']);
    });

    it('counts as waiting only the cards the autopilot would start, not the blocked or running ones in the intake column', async () => {
      await arm({ autopilotMaxConcurrent: 1 });
      const running = await addTask(
        'running',
        'in_progress',
        0,
        (await addRun('running')).id,
      );
      const first = await addTask('blocked one', 'todo', 1);
      const second = await addTask('blocked two', 'todo', 2);
      await addTask('free', 'todo', 3);
      first.blockedBy = JSON.stringify([running.id]);
      second.blockedBy = JSON.stringify([running.id]);
      await em.flush();

      const queue = await service.read(projectId);

      expect(queue.running).toBe(1);
      expect(queue.waiting).toBe(1);
      expect(queue.queued.map((task) => task.title)).toEqual(['free']);
      expect(queue.blocked.map((task) => [task.title, task.kind])).toEqual([
        ['blocked one', 'dependency'],
        ['blocked two', 'dependency'],
      ]);
      expect(queue.eligible).toEqual([]);
    });

    it('names a library team running a card, and no team for a thread’s own', async () => {
      const library = await addRun('running', null);
      library.teamId = 'dev-team';
      const own = await addRun('running', null);
      own.teamId = `chat:${own.id}`;
      const gone = await addRun('running', null);
      gone.teamId = 'deleted-team';
      await em.flush();
      await addTask('library', 'in_progress', 0, library.id);
      await addTask('own', 'in_progress', 1, own.id);
      await addTask('gone', 'in_progress', 2, gone.id);

      const queue = await service.read(projectId);

      expect(
        Object.fromEntries(queue.active.map((a) => [a.taskTitle, a.teamName])),
      ).toEqual({ library: 'Dev Team', own: null, gone: null });
    });
  });
});
