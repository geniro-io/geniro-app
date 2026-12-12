import type { EntityManager } from '@mikro-orm/sqlite';

import type { RunDao } from '../../agents/dao/run.dao';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { TaskDao } from '../dao/task.dao';
import type { Task } from '../entity/task.entity';

/**
 * The card a key (`GEN-53`) or an id names: null when none does, every match
 * when several projects share the key and `preferProjectId` settles nothing.
 */
export async function findTaskByRef(
  value: string,
  daos: { projectDao: ProjectDao; taskDao: TaskDao },
  em: EntityManager,
  preferProjectId?: string,
): Promise<Task | Task[] | null> {
  const byKey = /^([A-Za-z0-9]+)-(\d+)$/.exec(value);
  if (byKey === null) {
    return daos.taskDao.getById(value, em);
  }
  const key = byKey[1]!.toUpperCase();
  const projects = (await daos.projectDao.listAll(em)).filter(
    (project) => project.taskKey?.toUpperCase() === key,
  );
  const found = await daos.taskDao.findByNumber(
    projects.map((project) => project.id),
    Number(byKey[2]),
    em,
  );
  const preferred = found.filter((task) => task.projectId === preferProjectId);
  if (found.length === 1 || preferred.length === 1) {
    return (preferred[0] ?? found[0])!;
  }
  return found.length > 1 ? found : null;
}

/**
 * The card a run works: the one its `taskId` names, while that card's
 * `runId` names the run back. An older thread of a re-pointed card holds none.
 */
export async function heldCardOf(
  runId: string,
  daos: { runDao: RunDao; taskDao: TaskDao },
  em: EntityManager,
): Promise<Task | null> {
  const run = await daos.runDao.getById(runId, em);
  if (!run?.taskId) {
    return null;
  }
  const task = await daos.taskDao.getById(run.taskId, em);
  return task !== null && task.runId === runId ? task : null;
}
