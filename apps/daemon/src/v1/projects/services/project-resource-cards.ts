import { Injectable } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import type { ResourceCardAdapter } from '../../agents/services/resource-card.service';
import { LabelInstructionDao } from '../../tasks/dao/label-instruction.dao';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { ProjectCardSeams } from '../projects.types';
import { folderNameOf } from '../utils/project-card';
import { DeleteProjectCardAdapter } from './delete-project-card.adapter';
import { ProjectsService } from './projects.service';
import { SaveProjectCardAdapter } from './save-project-card.adapter';

type ProfileSeams = Pick<ProjectCardSeams, 'profileName' | 'profileDirs'>;

/**
 * The project cards' one provider: the adapters `save_project` and
 * `delete_project` prepare and write through, and the seams they read the
 * user's CLI profiles and the team library through. `ResourceCardService`
 * registers the adapters when it starts, and `TeamsModule` installs the team
 * check; until then a profile is named by its folder and no team slug is refused.
 */
@Injectable()
export class ProjectResourceCards {
  private profiles: ProfileSeams = {
    profileName: folderNameOf,
    profileDirs: () => [],
  };
  private teamCheck: (slug: string) => Promise<boolean> = async () => true;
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
      profileName: (configDir) => this.profiles.profileName(configDir),
      profileDirs: () => this.profiles.profileDirs(),
      teamExists: (slug) => this.teamCheck(slug),
    };
    this.save = new SaveProjectCardAdapter(projects, groups, seams);
    this.remove = new DeleteProjectCardAdapter(projects, taskDao, labels, runs);
  }

  adapters(): ResourceCardAdapter[] {
    return [this.save, this.remove];
  }

  useProfiles(profiles: ProfileSeams): void {
    this.profiles = profiles;
  }

  useTeamCheck(check: (slug: string) => Promise<boolean>): void {
    this.teamCheck = check;
  }
}
