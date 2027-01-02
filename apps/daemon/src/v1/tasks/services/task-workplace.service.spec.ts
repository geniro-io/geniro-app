import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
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
import { RunDao } from '../../agents/dao/run.dao';
import type * as repositoryRoot from '../../agents/utils/repository-root';
import { checkoutStateOf } from '../../agents/utils/repository-root';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { fakeLiveWork } from '../__tests__/fake-live-work';
import { linkWorktree } from '../__tests__/linked-worktree';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import { TaskWorkplaceService } from './task-workplace.service';

/** What happens on the disk once a folder's branch was read. */
const disk = vi.hoisted(() => ({ onceRead: (_folder: string): void => {} }));
vi.mock('../../agents/utils/repository-root', async (importOriginal) => {
  const actual = await importOriginal<typeof repositoryRoot>();
  return {
    ...actual,
    checkoutStateOf: async (folder: string) => {
      const state = await actual.checkoutStateOf(folder);
      disk.onceRead(folder);
      return state;
    },
  };
});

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
  /** Where the card's saved agent works; null for this Mac. */
  let agentAt: string | null;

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
    agentAt = null;
    taskDao = new TaskDao(em);
    projectDao = new ProjectDao(em);
    runDao = new RunDao(em);
    service = new TaskWorkplaceService(
      em,
      taskDao,
      projectDao,
      runDao,
      live.liveWork,
      {
        locationOf: async () => agentAt,
        agentHere: async (agentId: string) => agentId,
      } as unknown as TeamOverlayService,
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

  const linkTree = (tree: string, head: string): string =>
    linkWorktree(repo, tree, head);

  it.each<[string, string | null, string | null, Date | null, boolean]>([
    ['the Mac, where it ran', null, null, null, true],
    ['the server it ran on', 'machine:a', 'machine:a', null, true],
    ['another server', 'machine:a', 'machine:b', null, false],
    ['a server, having run on the Mac', null, 'machine:a', null, false],
    ['the Mac, having run on a server', 'machine:a', null, null, false],
    ['the Mac, its chat archived', null, null, new Date(), false],
  ])(
    'says whether a Run on %s goes on in the card’s chat',
    async (_, ranAt, now, archivedAt, continues) => {
      const runId = await thread({
        status: 'completed',
        teamId: 'agent:rosa',
        agentId: 'rosa',
        location: ranAt,
        archivedAt,
      });
      const card = await cardIn({}, { agentId: 'rosa', runId });
      agentAt = now;

      expect(await service.read(card.id)).toMatchObject({ continues });
    },
  );

  it.each<
    [
      string,
      Record<'card' | 'epic' | 'agent' | 'project', string | null>,
      string | null,
    ]
  >([
    [
      'This Mac on the card over a server agent and project',
      { card: 'mac', epic: null, agent: 'machine:a', project: 'machine:b' },
      null,
    ],
    [
      'the card over its initiative',
      { card: 'machine:a', epic: 'machine:b', agent: null, project: null },
      'machine:a',
    ],
    [
      'the initiative over the agent',
      { card: null, epic: 'machine:b', agent: 'machine:a', project: null },
      'machine:b',
    ],
    [
      'the agent’s own place over the project',
      { card: null, epic: null, agent: 'machine:a', project: 'machine:b' },
      'machine:a',
    ],
    [
      'the project for an agent with no place of its own',
      { card: null, epic: null, agent: null, project: 'machine:b' },
      'machine:b',
    ],
  ])('takes %s for where a run goes', async (_, said, expected) => {
    agentAt = said.agent;
    const card = await cardIn(
      { location: said.project },
      { agentId: 'rosa', location: said.card },
    );
    if (said.epic !== null) {
      const epic = await taskDao.create({
        projectId: card.projectId,
        type: 'epic',
        title: 'initiative',
        status: 'todo',
        position: 1,
        location: said.epic,
      });
      await taskDao.updateById(card.id, { parentId: epic.id }, em);
    }

    expect(await service.read(card.id)).toMatchObject({ location: expected });
  });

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

  it('names the copy a card already has, on the branch it is on now', async () => {
    const card = await cardIn();
    const copy = linkTree(
      join(worktrees, card.id),
      'ref: refs/heads/agent/moved-here\n',
    );

    expect(await service.read(card.id)).toMatchObject({
      place: 'worktree',
      folder: repo,
      existing: { folder: copy, worktreeOf: repo, branch: 'agent/moved-here' },
    });
  });

  it('names the copy by its real path, as the thread that worked there does', async () => {
    const alias = join(root, 'alias');
    symlinkSync(worktrees, alias);
    const card = await cardIn();
    const copy = linkTree(
      join(worktrees, card.id),
      'ref: refs/heads/geniro/task\n',
    );

    expect(
      await new TaskWorkplaceService(
        em,
        taskDao,
        projectDao,
        runDao,
        live.liveWork,
        { worksElsewhere: async () => false } as unknown as TeamOverlayService,
        alias,
      ).read(card.id),
    ).toMatchObject({ existing: { folder: copy } });
  });

  describe('once its project was given a folder in another repository', () => {
    let elsewhere: string;
    beforeEach(() => {
      elsewhere = join(root, 'elsewhere');
      mkdirSync(join(elsewhere, '.git'), { recursive: true });
      writeFileSync(join(elsewhere, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    });

    /** A card whose worktree of `repo` stands, in a project that names `folder` now. */
    const begun = async (
      folder: string,
      { ran = true, own = null }: { ran?: boolean; own?: string | null } = {},
    ): Promise<{ id: string; copy: string }> => {
      const card = await cardIn({ folder });
      const copy = linkTree(
        join(worktrees, card.id),
        'ref: refs/heads/geniro/task\n',
      );
      await taskDao.updateById(
        card.id,
        { worktreePath: ran ? copy : null, folder: own },
        em,
      );
      return { id: card.id, copy };
    };

    it('goes on in the copy its work is in', async () => {
      const { id, copy } = await begun(elsewhere);

      expect(await service.read(id)).toMatchObject({
        place: 'worktree',
        folder: repo,
        existing: { folder: copy, worktreeOf: repo },
      });
    });

    it('goes on in it when the new folder is in no repository', async () => {
      const plain = join(root, 'plain');
      mkdirSync(plain);
      const { id, copy } = await begun(plain);

      expect(await service.read(id)).toMatchObject({
        place: 'worktree',
        existing: { folder: copy },
      });
    });

    it.each<[string, { ran?: boolean; own?: () => string }]>([
      ['a card no run of which worked in the copy', { ran: false }],
      ['a card given that folder itself', { own: () => elsewhere }],
    ])('leaves the old repository for %s', async (_, { ran, own }) => {
      const { id } = await begun(own === undefined ? elsewhere : repo, {
        ran,
        own: own?.() ?? null,
      });

      expect(await service.read(id)).toMatchObject({
        folder: elsewhere,
        existing: null,
      });
    });
  });

  it('names no copy when it is removed while it is read', async () => {
    const card = await cardIn();
    const copy = linkTree(
      join(worktrees, card.id),
      'ref: refs/heads/geniro/task\n',
    );
    disk.onceRead = (folder) => {
      if (folder === copy) {
        rmSync(copy, { recursive: true });
      }
    };
    try {
      expect(await service.read(card.id)).toMatchObject({
        place: 'worktree',
        existing: null,
      });
    } finally {
      disk.onceRead = () => {};
    }
  });

  it('names no copy where the next run cuts a new one, or works in the folder itself', async () => {
    const card = await cardIn();
    expect(await service.read(card.id)).toMatchObject({
      place: 'worktree',
      existing: null,
    });

    const inFolder = await cardIn({ createWorktree: false });
    expect(await service.read(inFolder.id)).toMatchObject({
      place: 'checkout',
      existing: null,
    });
  });

  it('names no copy a run would not continue: a plain folder in another repository, or a detached HEAD', async () => {
    mkdirSync(join(worktrees, '.git'));
    writeFileSync(
      join(worktrees, '.git', 'HEAD'),
      'ref: refs/heads/somebody-else\n',
    );
    const card = await cardIn();
    mkdirSync(join(worktrees, card.id));
    expect(await service.read(card.id)).toMatchObject({ existing: null });

    const detached = await cardIn();
    linkTree(join(worktrees, detached.id), `${'a'.repeat(40)}\n`);
    expect(await service.read(detached.id)).toMatchObject({ existing: null });
  });

  const attachedTo = async (cwd: string | undefined): Promise<string> => {
    const runId = await thread({ cwd, status: 'completed' });
    const card = await cardIn({}, { runId, runAttachedAt: new Date() });
    return card.id;
  };

  it('names the folder an attached thread works in, not the card’s', async () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(join(elsewhere, '.git'), { recursive: true });
    writeFileSync(join(elsewhere, '.git', 'HEAD'), 'ref: refs/heads/theirs\n');

    expect(await service.read(await attachedTo(elsewhere))).toMatchObject({
      place: 'thread',
      folder: repo,
      existing: { folder: elsewhere, worktreeOf: null, branch: 'theirs' },
    });
  });

  it('names the repository an attached thread’s copy was cut from', async () => {
    const theirs = linkTree(
      join(worktrees, 'another-card'),
      'ref: refs/heads/geniro/task-another-card\n',
    );

    expect(await service.read(await attachedTo(theirs))).toMatchObject({
      existing: {
        folder: theirs,
        worktreeOf: repo,
        branch: 'geniro/task-another-card',
      },
    });
  });

  it('names no folder for an attached thread whose folder is gone, since its next turn moves', async () => {
    expect(
      await service.read(await attachedTo(join(repo, 'gone'))),
    ).toMatchObject({ place: 'thread', existing: null });
  });

  it('names no folder for an attached thread that has none', async () => {
    expect(await service.read(await attachedTo(undefined))).toMatchObject({
      place: 'thread',
      existing: null,
    });
  });

  it('refuses an unknown card', async () => {
    await expect(service.read('nope')).rejects.toMatchObject({
      errorCode: 'TASK_NOT_FOUND',
    });
  });
});
