import type { EntityManager } from '@mikro-orm/sqlite';

import type { RunDao } from '../../agents/dao/run.dao';
import type { Run } from '../../runs/entity/run.entity';
import type { TaskDao } from '../dao/task.dao';
import type { Task } from '../entity/task.entity';

/** The rows a queue spec writes, over whatever the spec has open by the time it writes them. */
export function queueRows(
  open: () => {
    em: EntityManager;
    taskDao: TaskDao;
    runDao: RunDao;
    projectId: string;
  },
) {
  return {
    async addTask(
      title: string,
      status: Task['status'],
      position: number,
      runId: string | null = null,
    ): Promise<Task> {
      const { em, taskDao, projectId } = open();
      const task = await taskDao.create({
        projectId,
        title,
        status,
        position,
        runId,
      });
      await em.flush();
      return task;
    },
    async addRun(
      status: Run['status'],
      agentKind: Run['agentKind'] = 'claude',
    ): Promise<Run> {
      const { em, runDao } = open();
      const run = await runDao.create({ status, agentKind });
      await em.flush();
      return run;
    },
  };
}
