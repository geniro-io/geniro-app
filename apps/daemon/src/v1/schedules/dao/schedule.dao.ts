import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { Schedule } from '../entity/schedule.entity';

/** `schedules` — each project's scheduled prompts. */
@Injectable()
export class ScheduleDao extends BaseDao<Schedule> {
  constructor(em: EntityManager) {
    super(em, Schedule);
  }

  read(
    id: string,
    em: EntityManager = this.em.fork(),
  ): Promise<Schedule | null> {
    return this.getRepo(em).findOne({ id }, { disableIdentityMap: true });
  }

  /** A schedule tracked by `em`, for a caller that changes it and flushes. */
  load(id: string, em: EntityManager): Promise<Schedule | null> {
    return this.getRepo(em).findOne({ id });
  }

  list(
    projectId: string | undefined,
    em: EntityManager = this.em.fork(),
  ): Promise<Schedule[]> {
    return this.getRepo(em).find(projectId === undefined ? {} : { projectId }, {
      orderBy: { projectId: 'asc', name: 'asc' },
      disableIdentityMap: true,
    });
  }

  naming(kind: 'team' | 'agent', id: string): Promise<Schedule[]> {
    return this.getRepo(this.em.fork()).find(
      kind === 'team' ? { teamSlug: id } : { agentId: id },
      { disableIdentityMap: true },
    );
  }

  /** Schedules a clock can fire: switched on and not Manual. */
  listTimed(em: EntityManager): Promise<Schedule[]> {
    return this.getRepo(em).find({
      enabled: true,
      repeatKind: { $ne: 'manual' },
    });
  }

  listForProjects(
    projectIds: readonly string[],
    em: EntityManager = this.em.fork(),
  ): Promise<Schedule[]> {
    return this.getRepo(em).find(
      { projectId: { $in: [...projectIds] } },
      { disableIdentityMap: true },
    );
  }

  async deleteForProject(projectId: string): Promise<string[]> {
    const em = this.em.fork();
    const doomed = await this.getRepo(em).find({ projectId });
    if (doomed.length > 0) {
      await this.getRepo(em).nativeDelete({ projectId });
    }
    return doomed.map((row) => row.id);
  }

  /** Delete a schedule, in one statement with the check that its columns are still `standing`. */
  async remove(id: string, standing: Partial<Schedule> = {}): Promise<boolean> {
    return (
      (await this.getRepo(this.em.fork()).nativeDelete({ ...standing, id })) ===
      1
    );
  }
}
