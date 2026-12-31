import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';

import { parseJsonColumn } from '../../agents/utils/json-util';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { TaskViewDao } from '../dao/task-view.dao';
import type { TaskView } from '../entity/task-view.entity';
import {
  TASK_VIEWS_MAX,
  type TaskViewFilter,
  TaskViewFilterSchema,
  type TaskViewWire,
} from '../tasks.types';

/** The filters of a project's board its user saved; every client of this Mac sees the same ones. */
@Injectable()
export class TaskViewsService {
  constructor(
    private readonly em: EntityManager,
    private readonly dao: TaskViewDao,
    private readonly projectDao: ProjectDao,
    private readonly projectEvents: ProjectEventBus,
  ) {}

  async list(projectId: string): Promise<TaskViewWire[]> {
    const rows = await this.dao.listForProject(projectId, this.em.fork());
    return rows.map(toWire);
  }

  async create(input: {
    projectId: string;
    name: string;
    filter: TaskViewFilter;
  }): Promise<TaskViewWire> {
    const em = this.em.fork();
    if ((await this.projectDao.getById(input.projectId, em)) === null) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `no project with id ${input.projectId}`,
      );
    }
    const held = await this.dao.listForProject(input.projectId, em);
    if (held.length >= TASK_VIEWS_MAX) {
      throw new BadRequestException(
        'TASK_VIEWS_FULL',
        `a project holds at most ${TASK_VIEWS_MAX} saved views: delete one first`,
      );
    }
    const view = await this.dao.create(
      {
        projectId: input.projectId,
        name: input.name,
        filter: JSON.stringify(input.filter),
      },
      em,
    );
    this.projectEvents.publish({ projectId: view.projectId });
    return toWire(view);
  }

  async rename(viewId: string, name: string): Promise<TaskViewWire> {
    const em = this.em.fork();
    const view = await this.require(viewId, em);
    view.name = name;
    await em.flush();
    this.projectEvents.publish({ projectId: view.projectId });
    return toWire(view);
  }

  async remove(viewId: string): Promise<{ deleted: boolean }> {
    const em = this.em.fork();
    const view = await this.require(viewId, em);
    await this.dao.deleteById(viewId, em);
    this.projectEvents.publish({ projectId: view.projectId });
    return { deleted: true };
  }

  private async require(viewId: string, em: EntityManager): Promise<TaskView> {
    const view = await this.dao.getById(viewId, em);
    if (view === null) {
      throw new NotFoundException('TASK_VIEW_NOT_FOUND', `no view ${viewId}`);
    }
    return view;
  }
}

function toWire(view: TaskView): TaskViewWire {
  const filter = TaskViewFilterSchema.safeParse(parseJsonColumn(view.filter));
  return {
    id: view.id,
    projectId: view.projectId,
    name: view.name,
    filter: filter.success
      ? filter.data
      : { types: [], labels: [], waiting: false, sources: [] },
  };
}
