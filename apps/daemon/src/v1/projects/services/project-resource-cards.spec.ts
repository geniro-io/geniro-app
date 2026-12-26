import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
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
import type { ResourceCardInput } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import type {
  ResourceCardAdapter,
  ResourceCardPrepared,
} from '../../agents/services/resource-card.service';
import { Run } from '../../runs/entity/run.entity';
import { RunGroup } from '../../runs/entity/run-group.entity';
import { LabelInstructionDao } from '../../tasks/dao/label-instruction.dao';
import { TaskDao } from '../../tasks/dao/task.dao';
import { LabelInstruction } from '../../tasks/entity/label-instruction.entity';
import { Task } from '../../tasks/entity/task.entity';
import { ProjectDao } from '../dao/project.dao';
import { ProjectInstructionChangeDao } from '../dao/project-instruction-change.dao';
import { Project } from '../entity/project.entity';
import { ProjectInstructionChange } from '../entity/project-instruction-change.entity';
import { ProjectEventBus } from './project-events.bus';
import { ProjectResourceCards } from './project-resource-cards';
import type { ProjectRootsService } from './project-roots.service';
import { ProjectScopeService } from './project-scope.service';
import { ProjectsService } from './projects.service';

const sameFolderRoots = {
  rootsOf: async (cwds: Iterable<string | null>) =>
    new Map(
      [...cwds]
        .filter((cwd): cwd is string => cwd !== null)
        .map((cwd) => [cwd, cwd]),
    ),
} as unknown as ProjectRootsService;

const ctx = { runId: 'run-1', memberId: 'member-1' };
const press = { runId: 'run-1', requestId: 'request-1' };

function cardOf(prepared: ResourceCardPrepared): ResourceCardInput {
  if (!prepared.ok) {
    throw new Error(`refused: ${prepared.code}: ${prepared.message}`);
  }
  return prepared.card.input;
}

function planOf(prepared: ResourceCardPrepared): Record<string, unknown> {
  if (!prepared.ok) {
    throw new Error(`refused: ${prepared.code}`);
  }
  return prepared.card.plan;
}

/**
 * The project cards over real services and a real database: a card's refusals,
 * its rows and its write are what the user sees and presses, so none of them is
 * faked.
 */
describe('project resource cards (in-memory sqlite)', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let service: ProjectsService;
  let cards: ProjectResourceCards;
  let taskDao: TaskDao;
  let labelDao: LabelInstructionDao;
  let folder: string;
  let otherFolder: string;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'geniro-project-card-'));
    otherFolder = mkdtempSync(join(tmpdir(), 'geniro-project-card-'));
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [
          Project,
          ProjectInstructionChange,
          Task,
          LabelInstruction,
          Run,
          RunGroup,
        ],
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
    for (const dir of [folder, otherFolder]) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    await orm.schema.clear();
    em = orm.em.fork();
    const projectDao = new ProjectDao(em);
    taskDao = new TaskDao(em);
    labelDao = new LabelInstructionDao(em);
    const runDao = new RunDao(em);
    const groupDao = new RunGroupDao(em);
    const changeDao = new ProjectInstructionChangeDao(em);
    service = new ProjectsService(
      em,
      projectDao,
      taskDao,
      labelDao,
      runDao,
      groupDao,
      changeDao,
      new ProjectEventBus(),
      new ProjectScopeService(em, taskDao, projectDao, sameFolderRoots),
    );
    cards = new ProjectResourceCards(
      service,
      groupDao,
      taskDao,
      labelDao,
      runDao,
    );
    [saveProject, deleteProject] = cards.adapters() as [
      ResourceCardAdapter,
      ResourceCardAdapter,
    ];
  });

  let saveProject: ResourceCardAdapter;
  let deleteProject: ResourceCardAdapter;

  it('shows a create card with its rows, and the write creates the project', async () => {
    const prepared = await saveProject.prepare(
      { name: 'Atlas', folder, agentId: 'rosa' },
      ctx,
    );

    expect(cardOf(prepared)).toMatchObject({
      resource: 'project',
      action: 'create',
      summary: 'Create project Atlas',
      primary: 'Create project',
    });
    expect(cardOf(prepared).rows).toEqual(
      expect.arrayContaining([
        { label: 'Name', value: 'Atlas' },
        { label: 'Works here by default', value: 'rosa' },
      ]),
    );
    const outcome = await saveProject.write(planOf(prepared), press);
    expect(outcome).toMatchObject({ status: 'saved' });
    expect(await service.list()).toMatchObject([
      { name: 'Atlas', agentId: 'rosa', teamSlug: null },
    ]);
  });

  it('lists every field a create card names, an unset one as its default', async () => {
    const prepared = await saveProject.prepare({ name: 'Atlas', folder }, ctx);

    expect(cardOf(prepared).rows).toEqual([
      { label: 'Name', value: 'Atlas' },
      { label: 'Default folder', value: expect.any(String), path: true },
      { label: 'Works here by default', value: '—' },
      { label: 'Group', value: '—' },
      { label: 'Autopilot', value: 'off' },
    ]);
  });

  it('refuses a folder another project holds, with no card', async () => {
    await service.create({ name: 'Board', folder });

    expect(
      await saveProject.prepare({ name: 'Second', folder }, ctx),
    ).toMatchObject({ ok: false, code: 'FOLDER_ALREADY_A_PROJECT' });
  });

  it('refuses a worker the libraries refuse once a check is installed, and two workers at once', async () => {
    expect(
      await saveProject.prepare(
        { name: 'Atlas', folder, teamSlug: 'ship-it' },
        ctx,
      ),
    ).toMatchObject({ ok: true });

    cards.useWorkerCheck(async () => 'no team named ship-it in the library');

    expect(
      await saveProject.prepare(
        { name: 'Atlas', folder, teamSlug: 'ship-it' },
        ctx,
      ),
    ).toMatchObject({
      ok: false,
      code: 'WORKER_NOT_FOUND',
      message: 'no team named ship-it in the library',
    });
    expect(
      await saveProject.prepare(
        { name: 'Atlas', folder, teamSlug: 'ship-it', agentId: 'rosa' },
        ctx,
      ),
    ).toMatchObject({ ok: false, code: 'ONE_WORKER' });
  });

  it('shows only the field that changed, and refuses a write once that field moved', async () => {
    const project = await service.create({
      name: 'Board',
      folder,
      teamSlug: 'ship-it',
    });
    const prepared = await saveProject.prepare(
      { projectId: project.id, name: 'Board', folder, teamSlug: 'dev' },
      ctx,
    );

    expect(cardOf(prepared)).toMatchObject({
      action: 'change',
      primary: 'Save changes',
      changes: [
        {
          label: 'Works here by default (team)',
          was: 'ship-it',
          becomes: 'dev',
          tag: 'changed',
        },
      ],
    });
    await service.update(project.id, { teamSlug: 'ops' });

    expect(await saveProject.write(planOf(prepared), press)).toEqual({
      status: 'not-saved',
      reason:
        'the project changed after this card was shown: teamSlug is now "ops"',
    });
    expect((await service.get(project.id)).teamSlug).toBe('ops');
  });

  it('refuses a change that names nothing different, and raises the autopilot notice when it is turned on', async () => {
    const project = await service.create({ name: 'Board', folder });

    expect(
      await saveProject.prepare(
        { projectId: project.id, name: 'Board', folder },
        ctx,
      ),
    ).toMatchObject({ ok: false, code: 'NOTHING_TO_CHANGE' });

    const armed = cardOf(
      await saveProject.prepare(
        {
          projectId: project.id,
          name: 'Board',
          folder,
          autopilotEnabled: true,
        },
        ctx,
      ),
    );
    expect(armed.notices).toEqual([
      'Autopilot starts agents on the cards in todo by itself, 1 at a time.',
    ]);
  });

  it('names the cards and label instructions a delete takes, and refuses a project already gone', async () => {
    const project = await service.create({ name: 'Board', folder });
    await taskDao.create({ projectId: project.id, title: 'first' });
    await taskDao.create({ projectId: project.id, title: 'second' });
    await labelDao.create({
      projectId: project.id,
      label: 'bug',
      instructions: 'fix it',
    });

    const prepared = await deleteProject.prepare(
      { projectId: project.id },
      ctx,
    );

    expect(cardOf(prepared)).toMatchObject({
      action: 'delete',
      primary: 'Delete project',
      consequences: [
        { kind: 'deleted', label: '2 cards on its board' },
        { kind: 'deleted', label: 'Label instructions of this project (1)' },
        {
          kind: 'kept',
          label: 'Folder',
          detail: expect.stringMatching(/ on disk — not touched$/),
          path: true,
        },
        {
          kind: 'kept',
          label: 'Knowledge and memory',
          detail: 'move to Global',
        },
        { kind: 'none', label: 'No chats' },
      ],
    });
    expect(await deleteProject.write(planOf(prepared), press)).toMatchObject({
      status: 'saved',
    });
    expect(await service.list()).toEqual([]);
    expect(
      await deleteProject.prepare({ projectId: project.id }, ctx),
    ).toMatchObject({ ok: false, code: 'PROJECT_NOT_FOUND' });
  });

  it('lists nothing as lost for a project with no cards, label instructions or chats, and names them on one quiet line', async () => {
    const project = await service.create({ name: 'Empty', folder });

    const consequences = cardOf(
      await deleteProject.prepare({ projectId: project.id }, ctx),
    ).consequences;

    expect(consequences?.filter((item) => item.kind === 'deleted')).toEqual([]);
    expect(consequences?.at(-1)).toEqual({
      kind: 'none',
      label: 'No board cards, label instructions or chats',
    });
  });

  it('answers not-saved when the project was removed between the card and its press', async () => {
    const project = await service.create({ name: 'Board', folder });
    const prepared = await deleteProject.prepare(
      { projectId: project.id },
      ctx,
    );
    await service.remove(project.id);

    expect(await deleteProject.write(planOf(prepared), press)).toEqual({
      status: 'not-saved',
      reason: 'the project is already gone',
    });
  });
});
