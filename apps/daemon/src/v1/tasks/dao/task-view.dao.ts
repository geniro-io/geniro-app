import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { TaskView } from '../entity/task-view.entity';

@Injectable()
export class TaskViewDao extends BaseDao<TaskView> {
  constructor(em: EntityManager) {
    super(em, TaskView);
  }

  async listForProject(
    projectId: string,
    txEm?: EntityManager,
  ): Promise<TaskView[]> {
    return this.getAll(
      { projectId },
      { orderBy: { createdAt: 'asc', id: 'asc' } },
      txEm,
    );
  }
}
