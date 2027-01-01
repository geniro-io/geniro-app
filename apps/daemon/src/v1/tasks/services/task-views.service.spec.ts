import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { TaskViewDao } from '../dao/task-view.dao';
import { TaskView } from '../entity/task-view.entity';
import { TaskViewsService } from './task-views.service';

describe('TaskViewsService', () => {
  let orm: MikroORM;
  let em: EntityManager;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, TaskView],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
    em = orm.em.fork();
  });

  afterAll(() => orm.close(true));

  it('keeps what a view saved before "Comes from" narrows', async () => {
    const dao = new TaskViewDao(em);
    await dao.create({
      projectId: 'web',
      name: 'Bugs',
      filter: JSON.stringify({ types: ['bug'], labels: ['ui'], waiting: true }),
    });

    const [view] = await new TaskViewsService(
      em,
      dao,
      new ProjectDao(em),
      new ProjectEventBus(),
    ).list('web');

    expect(view?.filter).toEqual({
      types: ['bug'],
      labels: ['ui'],
      waiting: true,
      sources: [],
    });
  });

  it('makes one view of a Save pressed again after its answer was lost, and one again once that was deleted', async () => {
    const project = await new ProjectDao(em).create({
      name: 'Atlas',
      folder: '/atlas',
      taskKey: 'ATL',
    });
    const service = new TaskViewsService(
      em,
      new TaskViewDao(em),
      new ProjectDao(em),
      new ProjectEventBus(),
    );
    const press = () =>
      service.createOnce({
        id: '0b5c9a52-6f0e-4d0b-9c39-0f8f6b1f7a10',
        projectId: project.id,
        name: 'Bugs',
        filter: { types: ['bug'], labels: [], waiting: false, sources: [] },
      });

    const [first] = await Promise.all([press(), press()]);
    expect(await press()).toEqual(first);
    expect(await service.list(project.id)).toEqual([first]);

    await service.remove(first.id);
    const again = await press();
    expect(await service.list(project.id)).toEqual([again]);
  });
});
