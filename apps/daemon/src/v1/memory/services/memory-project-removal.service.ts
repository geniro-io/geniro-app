import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ProjectsService } from '../../projects/services/projects.service';
import { MemoryService } from './memory.service';

/**
 * Registers the shared memory with a project's removal, which runs inside a
 * transaction of `ProjectsService`: that module may not import this one.
 */
@Injectable()
export class MemoryProjectRemovalService implements OnModuleInit {
  constructor(
    private readonly projects: ProjectsService,
    private readonly memory: MemoryService,
  ) {}

  onModuleInit(): void {
    this.projects.useMemoryRemoval((projectId, fate, tx) =>
      this.memory.settleRemovedProject(projectId, fate, tx),
    );
  }
}
