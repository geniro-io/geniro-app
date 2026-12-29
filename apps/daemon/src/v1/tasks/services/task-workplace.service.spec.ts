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
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { RunDao } from '../../agents/dao/run.dao';
import { checkoutStateOf } from '../../agents/utils/repository-root';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import { TaskWorkplaceService } from './task-workplace.service';

describe('TaskWorkplaceService', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let taskDao: TaskDao;
  let projectDao: ProjectDao;
  let runDao: RunDao;
  let service: TaskWorkplaceService;
  let live: ReturnType<typeof fakeLiveWork>;
  let root: string;
  let repo: string;
  let worktrees: string;

  beforeAll(async () => {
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
  afterAll(() => orm.close(true));

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-workplace-')));
    repo = join(root, 'repo');
    worktrees = join(root, 'worktrees');
    mkdirSync(join(repo, '.git'), { recursive: true });
    mkdirSync(join(repo, 'apps', 'ui'), { recursive: true });
    mkdirSync(worktrees);
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/feature/x\n');
    live = fakeLiveWork();
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    service = new TaskWorkplaceService(
      em,
      taskDao,
      projectDao,
      runDao,
      live.liveWork,
      { worksElsewhere: async () => false } as unknown as TeamOverlayService,
      worktrees,
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const cardIn = async (
    project: Partial<Project> = {},
    task: Partial<Task> = {},
  ): Promise<Task> => {
    const owner = await projectDao.create({
      name: 'Board',
      folder: repo,
      ...project,
    });
    await em.flush();
    const row = await taskDao.create({
      projectId: owner.id,
      title: 'card',
      status: 'todo',
      position: 0,
      ...task,
    });
    await em.flush();
    return row;
  };
  const thread = async (patch: Partial<Run>): Promise<string> => {
    const run = await runDao.create({
      status: 'running',
      agentKind: 'claude',
      ...patch,
    });
    await em.flush();
    return run.id;
  };

  it('gives a project and a card nobody set the worktree they always had', async () => {
    const card = await cardIn();

    expect(await service.read(card.id)).toMatchObject({ place: 'worktree' });
  });

  it.each<[boolean, boolean | null, 'worktree' | 'checkout']>([
    [true, null, 'worktree'],
    [false, null, 'checkout'],
    [true, false, 'checkout'],
    [false, true, 'worktree'],
  ])(
    'a project set to %s and a card set to %s work in the %s',
    async (project, task, place) => {
      const card = await cardIn(
        { createWorktree: project },
        { createWorktree: task },
      );

      expect(await service.read(card.id)).toMatchObject({ place });
    },
  );

  it('keeps a card in a worktree that still stands with the option off', async () => {
    const card = await cardIn({ createWorktree: false });
    mkdirSync(join(worktrees, card.id));

    expect(await service.read(card.id)).toMatchObject({ place: 'worktree' });
  });

  it('works in a folder in no repository itself with the option on, a worktree left standing or not, and names who is there', async () => {
    const plain = join(root, 'plain');
    mkdirSync(plain);
    const chat = await thread({ cwd: plain, title: 'Chat' });
    await thread({ cwd: join(root, 'plain-other') });
    const card = await cardIn({ folder: plain });

    const inFolder = {
      place: 'checkout',
      folder: plain,
      repository: false,
      cutsWorktrees: false,
      branch: null,
      workingThreads: [{ runId: chat, title: 'Chat' }],
    };
    expect(await service.read(card.id)).toMatchObject(inFolder);
    mkdirSync(join(worktrees, card.id));
    expect(await service.read(card.id)).toMatchObject(inFolder);
  });

  it('leaves a missing folder to the worktree it cannot be cut from', async () => {
    const card = await cardIn();
    const gone = await checkoutStateOf(join(root, 'gone'));

    expect(service.usesCheckout(card, { createWorktree: true }, gone)).toBe(
      false,
    );
  });

  it('answers the attached thread for a card linked to one', async () => {
    const runId = await thread({ cwd: repo, status: 'completed' });
    const card = await cardIn(
      { createWorktree: false },
      { runId, runAttachedAt: new Date() },
    );

    expect(await service.read(card.id)).toMatchObject({
      place: 'thread',
      workingThreads: [],
    });
  });

  it("names the branch and every other thread at work in the same checkout, whichever of its folders it is in, and never the card's own", async () => {
    const own = await thread({ cwd: repo });
    const chat = await thread({ cwd: join(repo, 'apps', 'ui'), title: 'Chat' });
    const waiting = await thread({ cwd: repo, status: 'completed' });
    live.hold(waiting, 'monitor');
    await thread({ cwd: repo, status: 'completed' });
    await thread({ cwd: `${repo}-other` });
    const tree = join(repo, 'wt');
    mkdirSync(tree);
    writeFileSync(join(tree, '.git'), 'gitdir: /nowhere\n');
    await thread({ cwd: tree });
    const card = await cardIn({ createWorktree: false }, { runId: own });

    const place = await service.read(card.id);

    expect(place).toMatchObject({
      place: 'checkout',
      folder: repo,
      repository: true,
      branch: 'feature/x',
      mainBranch: false,
    });
    expect(place.workingThreads.map(({ runId }) => runId).sort()).toEqual(
      [chat, waiting].sort(),
    );
  });

  it.each<[string, boolean]>([
    ['a worktree', true],
    ['the checkout', false],
  ])(
    'refuses a card that works in %s of a folder that is gone',
    async (_, createWorktree) => {
      const gone = join(root, 'gone');
      const card = await cardIn({ createWorktree }, { folder: gone });

      await expect(service.read(card.id)).rejects.toMatchObject({
        errorCode: 'INVALID_TASK_FOLDER',
      });
    },
  );

  it('answers an attached card whose folder is gone, as its thread does not use it', async () => {
    const runId = await thread({ cwd: repo, status: 'completed' });
    const card = await cardIn(
      {},
      { folder: join(root, 'gone'), runId, runAttachedAt: new Date() },
    );

    expect(await service.read(card.id)).toMatchObject({ place: 'thread' });
  });

  it('refuses an unknown card', async () => {
    await expect(service.read('nope')).rejects.toMatchObject({
      errorCode: 'TASK_NOT_FOUND',
    });
  });
});
