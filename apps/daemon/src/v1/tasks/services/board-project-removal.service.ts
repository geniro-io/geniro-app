import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ProjectsService } from '../../projects/services/projects.service';
import { EpicCheckDao } from '../dao/epic-check.dao';
import { EpicPlanDao } from '../dao/epic-plan.dao';
import { TaskViewDao } from '../dao/task-view.dao';

/** Takes a removed project's saved views and its epics' plans and checks with it. */
@Injectable()
export class BoardProjectRemovalService implements OnModuleInit {
  constructor(
    private readonly projects: ProjectsService,
    private readonly viewDao: TaskViewDao,
    private readonly planDao: EpicPlanDao,
    private readonly checkDao: EpicCheckDao,
  ) {}

  onModuleInit(): void {
    this.projects.useBoardRemoval(async ({ projectId, taskIds }, tx) => {
      await this.viewDao.delete({ projectId }, tx);
      const ofEpics = { epicId: { $in: [...taskIds] } };
      await this.planDao.delete(ofEpics, tx);
      await this.checkDao.delete(ofEpics, tx);
    });
  }
}
