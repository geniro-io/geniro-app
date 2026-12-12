import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { RunDao } from '../../agents/dao/run.dao';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { CallContext } from '../../runs/entity/call-context.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import { TaskAttachmentService } from '../services/task-attachment.service';
import { TaskEventBus } from '../services/task-events.bus';
import { TasksService } from '../services/tasks.service';
import { findTaskByRef, heldCardOf } from './task-refs';

const ATTACHMENTS_ROOT = join(tmpdir(), 'geniro-task-refs-spec');

describe('findTaskByRef and heldCardOf (in-memory sqlite)', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let tasks: TasksService;
  let projectDao: ProjectDao;
  let taskDao: TaskDao;
  let runDao: RunDao;
  let daos: { projectDao: ProjectDao; taskDao: TaskDao };
  let runSeq: number;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, Run, Item, NodeState, CallContext],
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
  });

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    projectDao = new ProjectDao(em);
    taskDao = new TaskDao(em);
    runDao = new RunDao(em);
    tasks = new TasksService(
      em,
      taskDao,
      projectDao,
      new TaskEventBus(),
      new TaskAttachmentService(ATTACHMENTS_ROOT),
      runDao,
      fakeLiveWork().liveWork,
    );
    daos = { projectDao, taskDao };
    runSeq = 0;
  });

  const board = (taskKey: string | null, name = 'Board') =>
    projectDao.create({ name, folder: '/tmp/geniro-task-refs-spec', taskKey });

  it('names a card by its key, in any letter case', async () => {
    const project = await board('KEY');
    const task = await tasks.create({
      projectId: project.id,
      title: 'Ship it',
    });

    await expect(findTaskByRef('KEY-1', daos, em)).resolves.toMatchObject({
      id: task.id,
    });
    await expect(findTaskByRef('key-1', daos, em)).resolves.toMatchObject({
      id: task.id,
    });
  });

  it('names a card by its id', async () => {
    const project = await board('KEY');
    const task = await tasks.create({
      projectId: project.id,
      title: 'Ship it',
    });

    await expect(findTaskByRef(task.id, daos, em)).resolves.toMatchObject({
      id: task.id,
    });
  });

  it('names nothing for an unknown key or id', async () => {
    const project = await board('KEY');
    await tasks.create({ projectId: project.id, title: 'Ship it' });

    await expect(findTaskByRef('KEY-2', daos, em)).resolves.toBeNull();
    await expect(findTaskByRef('no-such-card', daos, em)).resolves.toBeNull();
  });

  it('returns every card a key names when two projects share that key', async () => {
    const first = await board('SAME', 'First');
    const second = await board('SAME', 'Second');
    const a = await tasks.create({ projectId: first.id, title: 'In first' });
    const b = await tasks.create({ projectId: second.id, title: 'In second' });

    const found = await findTaskByRef('SAME-1', daos, em);

    expect(Array.isArray(found)).toBe(true);
    expect((found as Task[]).map((task) => task.id).sort()).toEqual(
      [a.id, b.id].sort(),
    );
  });

  it("picks the preferred project's card when a shared key names several", async () => {
    const first = await board('SAME', 'First');
    const second = await board('SAME', 'Second');
    const a = await tasks.create({ projectId: first.id, title: 'In first' });
    await tasks.create({ projectId: second.id, title: 'In second' });

    await expect(
      findTaskByRef('SAME-1', daos, em, first.id),
    ).resolves.toMatchObject({ id: a.id });
  });

  it('keeps the list when the preferred project holds none of the matches', async () => {
    const first = await board('SAME', 'First');
    const second = await board('SAME', 'Second');
    const other = await board('OTH', 'Other');
    await tasks.create({ projectId: first.id, title: 'In first' });
    await tasks.create({ projectId: second.id, title: 'In second' });

    const found = await findTaskByRef('SAME-1', daos, em, other.id);

    expect(Array.isArray(found)).toBe(true);
    expect(found as Task[]).toHaveLength(2);
  });

  /** A thread of `projectId` that works `taskId` on its own row. */
  const threadOn = async (taskId: string | null): Promise<Run> => {
    runSeq += 1;
    return runDao.create({
      id: `run-${runSeq}`,
      teamId: null,
      status: 'running',
      agentKind: 'claude',
      taskId,
    });
  };

  /** Point the card's run pointer at `runId`, as an attach or a start does. */
  const pointCardAt = async (taskId: string, runId: string | null) => {
    const card = await taskDao.getById(taskId, em);
    (card as Task).runId = runId;
    await em.flush();
  };

  describe('heldCardOf', () => {
    it('returns the card a run works, while that card names the run back', async () => {
      const project = await board('KEY');
      const task = await tasks.create({
        projectId: project.id,
        title: 'Ship it',
      });
      const run = await threadOn(task.id);
      await pointCardAt(task.id, run.id);

      await expect(
        heldCardOf(run.id, { runDao, taskDao }, em),
      ).resolves.toMatchObject({
        id: task.id,
      });
    });

    it('returns nothing for an older thread of a card that now names another run', async () => {
      const project = await board('KEY');
      const task = await tasks.create({
        projectId: project.id,
        title: 'Ship it',
      });
      const older = await threadOn(task.id);
      const newer = await threadOn(null);
      await pointCardAt(task.id, newer.id);

      await expect(
        heldCardOf(older.id, { runDao, taskDao }, em),
      ).resolves.toBeNull();
    });

    it('returns nothing for a run that works no card', async () => {
      const run = await threadOn(null);

      await expect(
        heldCardOf(run.id, { runDao, taskDao }, em),
      ).resolves.toBeNull();
    });

    it('returns nothing for a run that does not exist', async () => {
      await expect(
        heldCardOf('no-such-run', { runDao, taskDao }, em),
      ).resolves.toBeNull();
    });
  });
});
