import { mkdtempSync, rmSync } from 'node:fs';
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

import { recordSentStatements } from '../../../db/__tests__/sent-statements';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type * as environments from '../../../environments';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { ProjectDao } from '../dao/project.dao';
import { Project } from '../entity/project.entity';
import { PROJECT_FAILURE_BREAKER_THRESHOLD } from '../projects.types';
import { ProjectQueueService } from './project-queue.service';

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
 * Real database, real DAOs. What is under test is a count taken over rows —
 * how many of a project's cards hold a run that is still live — so faking the
 * DAOs would assert the arrangement and prove nothing about the answer.
 *
 * `readRaw` no longer decides which waiting cards may actually start —
 * `TaskQueueService.read` (`apps/daemon/src/v1/tasks/services/task-queue.service.spec.ts`)
 * does that now, joining this service's raw read against the team
 * library. This spec covers only the counts and rows `readRaw` itself
 * computes.
 */
describe('ProjectQueueService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let service: ProjectQueueService;
  let projectDao: ProjectDao;
  let taskDao: TaskDao;
  let runDao: RunDao;
  let itemDao: ItemDao;
  let em: EntityManager;
  let folder: string;
  let projectId: string;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'geniro-queue-'));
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
    itemDao = new ItemDao(em);
    service = new ProjectQueueService(em, projectDao, taskDao, runDao, itemDao);

    const project = await projectDao.create({
      name: 'board',
      folder,
      agentKind: 'claude',
      autopilotEnabled: true,
      autopilotIntakeStatus: 'todo',
      autopilotMaxConcurrent: 2,
    });
    await em.flush();
    projectId = project.id;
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

  it('lists the intake column, unfiltered, and reports its count', async () => {
    await addTask('second', 'todo', 1);
    await addTask('first', 'todo', 0);
    await addTask('not intake', 'backlog', 0);

    const queue = await service.readRaw(projectId);

    // `listForProject`'s own order (status asc, position asc) already puts a
    // single-status subset in position order — `readRaw` does no sort of its
    // own on top of it.
    expect(queue.waitingTasks.map((task) => task.title)).toEqual([
      'first',
      'second',
    ]);
    expect(queue.waitingTasks).toHaveLength(2);
    expect(queue.running).toBe(0);
    expect(queue.cap).toBe(2);
  });

  it('counts every live card by its column, naming the empty ones and leaving deleted cards out', async () => {
    await addTask('idea', 'backlog', 0);
    await addTask('next', 'todo', 0);
    await addTask('also next', 'todo', 1);
    await addTask('shipped', 'done', 0);
    const gone = await addTask('deleted', 'in_review', 0);
    gone.deletedAt = new Date();
    await em.flush();

    const queue = await service.readRaw(projectId);

    expect(queue.statusCounts).toEqual({
      backlog: 1,
      todo: 2,
      in_progress: 0,
      in_review: 0,
      done: 1,
      failed: 0,
      canceled: 0,
    });
  });

  // The handout is what the conductor cuts a worktree from, and it runs in
  // another process with only the raw read in hand — so the project's own
  // folder rides the raw answer directly (unresolved), and it is
  // `TaskQueueService`'s `toQueued` that resolves the inheritance per card.
  it('carries the project’s own folder, for the splitter to fall back to', async () => {
    const queue = await service.readRaw(projectId);

    expect(queue.folder).toBe(folder);
  });

  // What the splitter needs to resolve a card's run target: who works in the
  // project by default, passed through unresolved.
  it('carries who works here by default, and moves its run settings with it', async () => {
    await arm({ teamSlug: 'dev-team' });
    const team = await service.readRaw(projectId);
    await arm({ teamSlug: null, agentId: 'rosa' });
    const agent = await service.readRaw(projectId);

    expect([team.teamSlug, team.agentId]).toEqual(['dev-team', null]);
    expect([agent.teamSlug, agent.agentId]).toEqual([null, 'rosa']);
    expect(agent.runSettings).not.toBe(team.runSettings);
  });

  it('narrows the free-slot count to what the cap allows', async () => {
    const run = await addRun('running');
    await addTask('working', 'in_progress', 0, run.id);
    await addTask('a', 'todo', 1);
    await addTask('b', 'todo', 2);

    const queue = await service.readRaw(projectId);

    expect(queue.running).toBe(1);
    // Two waiting, a cap of two, one slot taken — one slot free, not two.
    expect(queue.waitingTasks).toHaveLength(2);
    expect(queue.freeSlots).toBe(1);
    expect(queue.handOutWork).toBe(true);
  });

  describe('a run whose turn ended', () => {
    let held: Set<string>;

    beforeEach(() => {
      held = new Set();
      service.useSlotHoldsBetweenTurns((runId) => held.has(runId));
    });

    async function working(
      teamId: string | null,
      title: string,
      position: number,
    ): Promise<{ run: Run; task: Task }> {
      const run = await addRun('running', teamId === null ? 'claude' : null);
      run.teamId = teamId;
      await em.flush();
      return {
        run,
        task: await addTask(title, 'in_progress', position, run.id),
      };
    }

    async function fillThreeSlots(
      teamId: string | null,
    ): Promise<{ runs: [Run, Run, Run]; tasks: [Task, Task, Task] }> {
      await arm({ autopilotMaxConcurrent: 3 });
      const one = await working(teamId, 'one', 0);
      const two = await working(teamId, 'two', 1);
      const three = await working(teamId, 'three', 2);
      await addTask('fourth', 'todo', 0);
      return {
        runs: [one.run, two.run, three.run],
        tasks: [one.task, two.task, three.task],
      };
    }

    it.each([
      ['a chat', null],
      ['a team run', 'dev-team'],
    ])(
      'keeps the slot of %s waiting on the user, and gives it back once answered and finished',
      async (_kind, teamId) => {
        const {
          runs: [asking],
        } = await fillThreeSlots(teamId);
        asking.status = 'completed';
        await em.flush();
        held.add(asking.id);

        const waiting = await service.readRaw(projectId);

        expect(waiting.running).toBe(3);
        expect(waiting.active.map((active) => active.runId)).toContain(
          asking.id,
        );
        expect(waiting.freeSlots).toBe(0);
        expect(waiting.handOutWork).toBe(false);

        held.delete(asking.id);

        const answered = await service.readRaw(projectId);

        expect(answered.running).toBe(2);
        expect(answered.freeSlots).toBe(1);
        expect(answered.handOutWork).toBe(true);
      },
    );

    it('gives the slot back once its card reaches a column that releases it, work still out', async () => {
      const {
        runs: [left],
        tasks: [task],
      } = await fillThreeSlots(null);
      left.status = 'completed';
      await em.flush();
      held.add(left.id);
      for (const status of ['in_review', 'done', 'failed'] as const) {
        task.status = status;
        await em.flush();

        const queue = await service.readRaw(projectId);

        expect(queue.running).toBe(2);
        expect(queue.active.map((row) => row.runId)).not.toContain(left.id);
        expect(queue.working.map((row) => row.runId)).toContain(left.id);
      }
    });

    describe('waiting on the user’s decision', () => {
      let deciding: Set<string>;
      let asked: string[][];

      beforeEach(() => {
        deciding = new Set();
        asked = [];
        service.useDecisionHolds((runIds) => {
          asked.push([...runIds]);
          return Promise.resolve(
            new Set(runIds.filter((runId) => deciding.has(runId))),
          );
        });
      });

      async function settled(title: string, position: number): Promise<Run> {
        const run = await addRun('completed');
        await addTask(title, 'in_progress', position, run.id);
        return run;
      }

      it('keeps A’s slot at a cap of one, so B is not handed out', async () => {
        await arm({ autopilotMaxConcurrent: 1 });
        const a = await settled('A', 0);
        await addTask('B', 'todo', 0);
        await addTask('C', 'todo', 1);
        deciding.add(a.id);

        const queue = await service.readRaw(projectId);

        expect(queue.running).toBe(1);
        expect(queue.active.map((active) => active.runId)).toEqual([a.id]);
        expect(queue.handOutWork).toBe(false);
      });

      it('counts A and B both deciding, so C waits too', async () => {
        await arm({ autopilotMaxConcurrent: 1 });
        const a = await settled('A', 0);
        const b = await settled('B', 1);
        await addTask('C', 'todo', 0);
        deciding.add(a.id).add(b.id);

        const queue = await service.readRaw(projectId);

        expect(queue.running).toBe(2);
        expect(queue.handOutWork).toBe(false);
      });

      it('hands the slot back once the decision is gone, or its card leaves for In review', async () => {
        await arm({ autopilotMaxConcurrent: 1 });
        const a = await settled('A', 0);
        await addTask('B', 'todo', 0);
        deciding.add(a.id);
        const [taskA] = await taskDao.listByRunIds([a.id], em);
        const card = await taskDao.getById(taskA!.id, em);
        card!.status = 'in_review';
        await em.flush();

        expect((await service.readRaw(projectId)).handOutWork).toBe(true);

        card!.status = 'in_progress';
        await em.flush();
        deciding.delete(a.id);

        expect((await service.readRaw(projectId)).handOutWork).toBe(true);
      });

      it('asks only about settled runs nothing else holds', async () => {
        await arm({ autopilotMaxConcurrent: 3 });
        const live = await addRun('running');
        await addTask('live', 'in_progress', 0, live.id);
        const carded = await settled('carded', 1);
        held.add(carded.id);
        const plain = await settled('plain', 2);

        await service.readRaw(projectId);

        expect(asked).toEqual([[plain.id]]);
      });
    });

    it('gives the slot back when its card leaves for a releasing column while its turn is still open', async () => {
      await arm({ autopilotMaxConcurrent: 1 });
      const run = await addRun('running');
      const task = await addTask(
        'asking in its turn',
        'in_progress',
        0,
        run.id,
      );
      await addTask('next', 'todo', 0);

      expect((await service.readRaw(projectId)).handOutWork).toBe(false);

      for (const status of ['in_review', 'done', 'failed'] as const) {
        task.status = status;
        await em.flush();

        const queue = await service.readRaw(projectId);

        expect(queue.running).toBe(0);
        expect(queue.handOutWork).toBe(true);
        expect(queue.active).toEqual([]);
        expect(queue.working.map((row) => row.id)).toEqual([task.id]);
      }
    });

    it('holds no slot when it failed, was stopped or was archived, whatever is held', async () => {
      const {
        runs: [failed, stopped, archived],
      } = await fillThreeSlots(null);
      failed.status = 'failed';
      stopped.status = 'cancelled';
      archived.status = 'completed';
      archived.archivedAt = new Date();
      await em.flush();
      held.add(failed.id).add(stopped.id).add(archived.id);

      const queue = await service.readRaw(projectId);

      expect(queue.running).toBe(0);
      expect(queue.working).toEqual([]);
    });
  });

  describe('the cards that are actually working', () => {
    it('names each one, its run, the CLI running it and the thread it is', async () => {
      await arm({ taskKey: 'WEB' });
      const run = await addRun('running', 'cursor-agent');
      run.title = 'Fix login redirect loop';
      const task = await addTask('working', 'in_progress', 0, run.id);
      task.number = 41;
      await em.flush();
      await addTask('waiting', 'todo', 1);

      const queue = await service.readRaw(projectId);

      expect(queue.active).toEqual([
        {
          id: task.id,
          runId: run.id,
          agentKind: 'cursor-agent',
          title: 'Fix login redirect loop',
          taskIdentifier: 'WEB-41',
          taskTitle: 'working',
          teamSlug: null,
          startedAt: run.createdAt.toISOString(),
        },
      ]);
    });

    it('names the library team of a team run, and no team for a thread’s own', async () => {
      const library = await addRun('running', null);
      library.teamId = 'dev-team';
      const own = await addRun('running', null);
      own.teamId = `chat:${own.id}`;
      await em.flush();
      const byLibrary = await addTask(
        'library team',
        'in_progress',
        0,
        library.id,
      );
      const byOwn = await addTask('own team', 'in_progress', 1, own.id);

      const queue = await service.readRaw(projectId);

      const slugOf = (id: string) =>
        queue.active.find((active) => active.id === id)?.teamSlug;
      expect(slugOf(byLibrary.id)).toBe('dev-team');
      expect(slugOf(byOwn.id)).toBeNull();
    });

    it('dates each one by the newest message the thread was sent, not by when it was created', async () => {
      const run = await addRun('running');
      run.createdAt = new Date('2026-12-01T09:00:00.000Z');
      await em.flush();
      await addTask('restarted', 'in_progress', 0, run.id);
      const message = (
        seq: number,
        at: string,
        role: 'user' | 'assistant',
        memberId: string | null = null,
      ) =>
        itemDao.create({
          runId: run.id,
          seq,
          kind: 'message',
          role,
          memberId,
          payload: '{"text":"x"}',
          createdAt: new Date(at),
        });
      await message(1, '2026-12-01T09:00:01.000Z', 'user');
      await message(2, '2026-12-01T09:05:00.000Z', 'assistant');
      await message(3, '2026-12-03T14:00:00.000Z', 'user');
      await message(4, '2026-12-03T14:30:00.000Z', 'assistant');
      await message(5, '2026-12-03T15:00:00.000Z', 'user', 'qa');
      await em.flush();

      const queue = await service.readRaw(projectId);

      expect(queue.active[0]?.startedAt).toBe('2026-12-03T14:00:00.000Z');
    });

    it('is the same set the count is taken from', async () => {
      // One query answering both is what stops a card drawn with a spinner
      // while the header counts one fewer.
      const run = await addRun('running');
      await addTask('working', 'in_progress', 0, run.id);
      await addTask('finished', 'in_review', 1, (await addRun('completed')).id);

      const queue = await service.readRaw(projectId);

      expect(queue.running).toBe(queue.active.length);
      expect(queue.active).toHaveLength(1);
    });

    it('leaves out a card whose run is over but still recorded', async () => {
      // `runId !== null` is not liveness — the settled report is read through
      // exactly that id, so it stays put after the agent has gone.
      const run = await addRun('completed');
      await addTask('reported', 'in_review', 0, run.id);

      const queue = await service.readRaw(projectId);

      expect(queue.active).toEqual([]);
    });
  });

  // The reason the count asks the RUNS and not the `in_progress` column: a card
  // dragged back to `todo` by hand still points at the agent working it, and a
  // count that believed the column would hand out a slot that is not free.
  it('counts a live run whose card was dragged out of in_progress', async () => {
    const run = await addRun('running');
    await addTask('dragged back', 'todo', 0, run.id);
    await addTask('waiting', 'todo', 1);

    const queue = await service.readRaw(projectId);

    expect(queue.running).toBe(1);
  });

  it('does not count an archived run as working, even while it still reads pending', async () => {
    const run = await addRun('pending');
    Object.assign(run, { archivedAt: new Date() });
    await em.flush();
    await addTask('shelved', 'in_progress', 0, run.id);

    const queue = await service.readRaw(projectId);

    expect(queue.running).toBe(0);
    expect(queue.active).toEqual([]);
  });

  // A run the daemon's own shutdown cut off is closed `failed`, never
  // `cancelled`, and its card is put back in the intake column to be picked up
  // again — listed here, the autopilot would leave it alone as one the user
  // stopped. (That such a run is never written `cancelled` is pinned where it
  // is decided, in `ChatService` and `TeamExecutorService`.)
  it('names as stopped only a card whose run was cancelled, not one closed failed', async () => {
    const stopped = await addTask(
      'stopped',
      'todo',
      0,
      (await addRun('cancelled')).id,
    );
    await addTask('interrupted', 'todo', 1, (await addRun('failed')).id);

    const queue = await service.readRaw(projectId);

    expect(queue.stoppedTaskIds).toEqual([stopped.id]);
    expect(queue.waitingTasks).toHaveLength(2);
  });

  it('names as finished only a card whose run completed, not one cancelled, failed or still running', async () => {
    const finished = await addTask(
      'finished',
      'in_progress',
      0,
      (await addRun('completed')).id,
    );
    await addTask('cancelled', 'todo', 1, (await addRun('cancelled')).id);
    await addTask('failed', 'todo', 2, (await addRun('failed')).id);
    await addTask('running', 'in_progress', 3, (await addRun('running')).id);

    const queue = await service.readRaw(projectId);

    expect(queue.finishedTaskIds).toEqual([finished.id]);
  });

  it('names as attached the cards whose thread attach_task linked, and not one whose run is archived', async () => {
    const attached = await addTask(
      'attached',
      'in_progress',
      0,
      (await addRun('running')).id,
    );
    await addTask('started', 'in_progress', 1, (await addRun('running')).id);
    const archived = await addRun('running');
    archived.archivedAt = new Date();
    const gone = await addTask('gone', 'in_progress', 2, archived.id);
    for (const task of [attached, gone]) {
      const row = await taskDao.getById(task.id, em);
      (row as Task).runAttachedAt = new Date();
    }
    await em.flush();

    const queue = await service.readRaw(projectId);

    expect([...queue.attachedRuns.keys()]).toEqual([attached.id]);
  });

  it('counts as working neither slot nor card an attached thread that has never had a turn, but keeps a started card whose run is still pending', async () => {
    const attached = await addTask(
      'attached',
      'in_progress',
      0,
      (await addRun('pending')).id,
    );
    const starting = await addTask(
      'starting',
      'in_progress',
      1,
      (await addRun('pending')).id,
    );
    const row = await taskDao.getById(attached.id, em);
    (row as Task).runAttachedAt = new Date();
    await em.flush();

    const queue = await service.readRaw(projectId);

    expect(queue.active.map((active) => active.id)).toEqual([starting.id]);
    expect([...queue.attachedRuns.keys()]).toEqual([attached.id]);
  });

  it('names as stopped a card the settle MARKED, after its run has moved past `cancelled`', async () => {
    // The user typed into the stopped thread; its run now reads `completed`.
    // The card's own mark is what still says they stopped it — once, however
    // the two sources overlap.
    const carriedOn = await addTask(
      'carried on',
      'todo',
      0,
      (await addRun('completed')).id,
    );
    await taskDao.setStoppedAt(carriedOn.id, new Date(), em);
    const bothSay = await addTask(
      'both say so',
      'todo',
      1,
      (await addRun('cancelled')).id,
    );
    await taskDao.setStoppedAt(bothSay.id, new Date(), em);

    const queue = await service.readRaw(projectId);

    expect([...queue.stoppedTaskIds].sort()).toEqual(
      [carriedOn.id, bothSay.id].sort(),
    );
  });

  it('does not count a settled run — a card that has been through review runs again', async () => {
    const run = await addRun('completed');
    await addTask('reviewed', 'in_review', 0, run.id);
    await addTask('next', 'todo', 1);

    const queue = await service.readRaw(projectId);

    expect(queue.running).toBe(0);
    // Only 'next' sits in the intake column — 'reviewed' moved to in_review.
    expect(queue.waitingTasks.map((task) => task.title)).toEqual(['next']);
  });

  describe('what a queue read loads of each run', () => {
    const TEAM_COPY = JSON.stringify({ members: ['x'.repeat(2_000)] });

    async function card(
      title: string,
      status: Task['status'],
      position: number,
      runStatus: Run['status'],
      patch: Partial<Run> = {},
      attach = false,
    ): Promise<{ task: Task; run: Run }> {
      const run = await addRun(runStatus, 'cursor-agent');
      Object.assign(run, {
        title: `thread of ${title}`,
        teamSnapshot: TEAM_COPY,
        teamBaseSnapshot: TEAM_COPY,
        ...patch,
      });
      await em.flush();
      const task = await addTask(title, status, position, run.id);
      if (attach) {
        const row = await taskDao.getById(task.id, em);
        (row as Task).runAttachedAt = new Date();
        await em.flush();
      }
      return { task, run };
    }

    it('loads no team copy of a run whose card is not attached, and answers as it did for every kind of card', async () => {
      const running = await card('running', 'in_progress', 0, 'running', {
        teamId: 'dev-team',
      });
      const cancelled = await card('cancelled', 'todo', 1, 'cancelled');
      const completed = await card('completed', 'in_progress', 2, 'completed');
      const archived = await card('archived', 'in_progress', 3, 'running', {
        archivedAt: new Date(),
      });
      const starting = await card('starting', 'in_progress', 4, 'pending');
      const attached = await card(
        'attached',
        'in_progress',
        5,
        'running',
        {},
        true,
      );
      const waiting = await card(
        'waiting',
        'in_progress',
        6,
        'pending',
        {},
        true,
      );
      const attachedRunIds = new Set([attached.run.id, waiting.run.id]);
      const recording = await recordSentStatements(orm);
      let queue;
      try {
        queue = await service.readRaw(projectId);
      } finally {
        recording.stop();
      }

      expect(queue.active.map((entry) => entry.id).sort()).toEqual(
        [running.task.id, starting.task.id, attached.task.id].sort(),
      );
      expect(
        queue.active.find((entry) => entry.id === running.task.id),
      ).toEqual({
        id: running.task.id,
        runId: running.run.id,
        agentKind: 'cursor-agent',
        title: 'thread of running',
        taskIdentifier: null,
        taskTitle: 'running',
        teamSlug: 'dev-team',
        startedAt: running.run.createdAt.toISOString(),
      });
      expect(queue.running).toBe(3);
      expect(queue.stoppedTaskIds).toEqual([cancelled.task.id]);
      expect(queue.finishedTaskIds).toEqual([completed.task.id]);
      expect([...queue.attachedRuns.keys()].sort()).toEqual(
        [attached.task.id, waiting.task.id].sort(),
      );
      expect(queue.attachedRuns.get(attached.task.id)?.teamSnapshot).toBe(
        TEAM_COPY,
      );
      expect(queue.attachedRuns.get(waiting.task.id)?.status).toBe('pending');
      expect(queue.active.some((entry) => entry.id === archived.task.id)).toBe(
        false,
      );

      const wholeRowReads = recording.sent.filter(
        ({ sql }) =>
          /from `runs`/.test(sql) &&
          (sql.includes('team_snapshot') ||
            sql.includes('team_base_snapshot') ||
            /select\s+(distinct\s+)?`?\w+`?\.\*/i.test(sql)),
      );
      expect(wholeRowReads.length).toBeGreaterThan(0);
      for (const { params } of wholeRowReads) {
        expect(params.length).toBeGreaterThan(0);
        for (const param of params) {
          expect(attachedRunIds).toContain(param);
        }
      }
    });

    it('loads no whole run row at all when no card is attached', async () => {
      await card('running', 'in_progress', 0, 'running');
      await card('completed', 'in_review', 1, 'completed');
      const recording = await recordSentStatements(orm);
      try {
        await service.readRaw(projectId);
      } finally {
        recording.stop();
      }

      const runReads = recording.sent.filter(({ sql }) =>
        /from `runs`/.test(sql),
      );
      expect(runReads.length).toBeGreaterThan(0);
      for (const { sql } of runReads) {
        expect(sql).not.toContain('team_snapshot');
        expect(sql).not.toContain('team_base_snapshot');
        expect(sql).not.toMatch(/select\s+(distinct\s+)?`?\w+`?\.\*/i);
      }
    });
  });

  describe('on a stand (GENIRO_STAND=1)', () => {
    afterEach(() => {
      stand.on = false;
    });

    it('hands out nothing on an armed board with free slots, and still reports the column', async () => {
      stand.on = true;
      await addTask('a', 'todo', 0);

      const queue = await service.readRaw(projectId);

      expect(queue.enabled).toBe(true);
      expect(queue.freeSlots).toBeGreaterThan(0);
      expect(queue.handOutWork).toBe(false);
      expect(queue.waitingTasks).toHaveLength(1);
    });
  });

  it('hands out nothing while the project is disarmed, and still reports the column', async () => {
    await arm({ autopilotEnabled: false });
    await addTask('a', 'todo', 0);

    const queue = await service.readRaw(projectId);

    expect(queue.enabled).toBe(false);
    expect(queue.handOutWork).toBe(false);
    expect(queue.waitingTasks).toHaveLength(1);
  });

  it('hands out nothing while the breaker is open', async () => {
    await arm({ autopilotFailureStreak: PROJECT_FAILURE_BREAKER_THRESHOLD });
    await addTask('a', 'todo', 0);

    const queue = await service.readRaw(projectId);

    expect(queue.breakerOpen).toBe(true);
    expect(queue.handOutWork).toBe(false);
  });

  it('hands out nothing while a usage limit stands, and works again once it lapses', async () => {
    await addTask('a', 'todo', 0);
    await arm({ autopilotLimitUntil: new Date(Date.now() + 60_000) });

    const held = await service.readRaw(projectId);

    expect(held.limitHoldUntil).not.toBeNull();
    expect(held.handOutWork).toBe(false);

    await arm({ autopilotLimitUntil: new Date(Date.now() - 1) });

    const lapsed = await service.readRaw(projectId);

    expect(lapsed.limitHoldUntil).toBeNull();
    expect(lapsed.handOutWork).toBe(true);
  });

  it('keeps the breaker shut one failure short of the threshold', async () => {
    await arm({
      autopilotFailureStreak: PROJECT_FAILURE_BREAKER_THRESHOLD - 1,
    });
    await addTask('a', 'todo', 0);

    const queue = await service.readRaw(projectId);

    expect(queue.breakerOpen).toBe(false);
    expect(queue.handOutWork).toBe(true);
  });

  it('reports no free slots and no hand-out when every slot is taken', async () => {
    const first = await addRun('running');
    const second = await addRun('pending');
    await addTask('one', 'in_progress', 0, first.id);
    await addTask('two', 'in_progress', 1, second.id);
    await addTask('queued', 'todo', 2);

    const queue = await service.readRaw(projectId);

    expect(queue.running).toBe(2);
    expect(queue.freeSlots).toBe(0);
    expect(queue.handOutWork).toBe(false);
  });

  it('reads the intake column the project names, not a hardcoded one', async () => {
    await arm({ autopilotIntakeStatus: 'backlog' });
    await addTask('in backlog', 'backlog', 0);
    await addTask('in todo', 'todo', 0);

    const queue = await service.readRaw(projectId);

    expect(queue.intakeStatus).toBe('backlog');
    expect(queue.waitingTasks.map((task) => task.title)).toEqual([
      'in backlog',
    ]);
  });

  it('refuses a project that does not exist', async () => {
    await expect(service.readRaw('nope')).rejects.toMatchObject({
      message: expect.stringContaining('does not exist'),
    });
  });
});
