import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectInstructionChange } from '../../projects/entity/project-instruction-change.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectScopeService } from '../../projects/services/project-scope.service';
import { ProjectsService } from '../../projects/services/projects.service';
import { Run } from '../../runs/entity/run.entity';
import { RunGroup } from '../../runs/entity/run-group.entity';
import { EpicCheckDao } from '../dao/epic-check.dao';
import { EpicPlanDao } from '../dao/epic-plan.dao';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { TaskDao } from '../dao/task.dao';
import { TaskViewDao } from '../dao/task-view.dao';
import { EpicCheck } from '../entity/epic-check.entity';
import { EpicPlan } from '../entity/epic-plan.entity';
import { LabelInstruction } from '../entity/label-instruction.entity';
import { Task } from '../entity/task.entity';
import { TaskView } from '../entity/task-view.entity';
import { BoardProjectRemovalService } from './board-project-removal.service';

describe('BoardProjectRemovalService', () => {
  let orm: MikroORM;

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [
          Project,
          ProjectInstructionChange,
          Task,
          TaskView,
          EpicPlan,
          EpicCheck,
          LabelInstruction,
          Run,
          RunGroup,
        ],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterEach(() => orm.close(true));

  it('takes a removed project’s views, plans and checks with it, and leaves another project’s', async () => {
    const { em } = orm;
    const taskDao = new TaskDao(em);
    const projectDao = new ProjectDao(em);
    const viewDao = new TaskViewDao(em);
    const planDao = new EpicPlanDao(em);
    const checkDao = new EpicCheckDao(em);
    const projects = new ProjectsService(
      em,
      projectDao,
      taskDao,
      new LabelInstructionDao(em),
      new RunDao(em),
      new RunGroupDao(em),
      new ProjectInstructionChangeDao(em),
      new ProjectEventBus(),
      {} as ProjectScopeService,
    );
    new BoardProjectRemovalService(
      projects,
      viewDao,
      planDao,
      checkDao,
    ).onModuleInit();
    for (const name of ['gone', 'kept']) {
      const tx = em.fork();
      const project = await projectDao.create(
        { id: name, name, folder: `/${name}` },
        tx,
      );
      const epic = await taskDao.create(
        {
          id: `epic-${name}`,
          projectId: project.id,
          type: 'epic',
          title: name,
          status: 'todo',
          position: 0,
        },
        tx,
      );
      await viewDao.create(
        { projectId: project.id, name: 'Bugs', filter: '{}' },
        tx,
      );
      await planDao.create(
        { epicId: epic.id, revision: 1, doneWhen: '[]', items: '[]' },
        tx,
      );
      await checkDao.create(
        { epicId: epic.id, planRevision: 1, criteria: '[]' },
        tx,
      );
    }

    await projects.remove('gone');

    const read = em.fork();
    expect(await projectDao.getById('gone', read)).toBeNull();
    expect((await taskDao.listAll(read)).map(({ id }) => id)).toEqual([
      'epic-kept',
    ]);
    expect(
      (await viewDao.getAll({}, {}, read)).map(({ projectId }) => projectId),
    ).toEqual(['kept']);
    expect(
      [
        ...(await planDao.getAll({}, {}, read)),
        ...(await checkDao.getAll({}, {}, read)),
      ].map(({ epicId }) => epicId),
    ).toEqual(['epic-kept', 'epic-kept']);
  });
});
