import { Injectable } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import type { ResourceCardAdapter } from '../../agents/services/resource-card.service';
import { LabelInstructionDao } from '../../tasks/dao/label-instruction.dao';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { ProjectCardSeams } from '../projects.types';
import { DeleteProjectCardAdapter } from './delete-project-card.adapter';
import { ProjectsService } from './projects.service';
import { SaveProjectCardAdapter } from './save-project-card.adapter';

/**
 * The project cards' one provider: the adapters `save_project` and
 * `delete_project` prepare and write through. `ResourceCardService` registers
 * the adapters when it starts, and `TeamsModule` installs the check of a
 * worker against its libraries; until then none is refused.
 */
@Injectable()
export class ProjectResourceCards {
  private workerRefusal: ProjectCardSeams['workerRefusal'] = async () => null;
  private readonly save: SaveProjectCardAdapter;
  private readonly remove: DeleteProjectCardAdapter;

  constructor(
    projects: ProjectsService,
    groups: RunGroupDao,
    taskDao: TaskDao,
    labels: LabelInstructionDao,
    runs: RunDao,
  ) {
    const seams: ProjectCardSeams = {
      workerRefusal: (worker, projectId) =>
        this.workerRefusal(worker, projectId),
    };
    this.save = new SaveProjectCardAdapter(projects, groups, seams);
    this.remove = new DeleteProjectCardAdapter(projects, taskDao, labels, runs);
  }

  adapters(): ResourceCardAdapter[] {
    return [this.save, this.remove];
  }

  useWorkerCheck(check: ProjectCardSeams['workerRefusal']): void {
    this.workerRefusal = check;
  }
}
