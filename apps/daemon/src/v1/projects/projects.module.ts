import { Module } from '@nestjs/common';

import { ItemDao } from '../agents/dao/item.dao';
import { RunDao } from '../agents/dao/run.dao';
import { RunGroupDao } from '../agents/dao/run-group.dao';
import { LabelInstructionDao } from '../tasks/dao/label-instruction.dao';
import { TaskDao } from '../tasks/dao/task.dao';
import { ProjectsController } from './controllers/projects.controller';
import { ProjectDao } from './dao/project.dao';
import { ProjectInstructionChangeDao } from './dao/project-instruction-change.dao';
import { ProjectEventBus } from './services/project-events.bus';
import { ProjectQueueService } from './services/project-queue.service';
import { ProjectResourceCards } from './services/project-resource-cards';
import { ProjectRootsService } from './services/project-roots.service';
import { ProjectScopeService } from './services/project-scope.service';
import { ProjectsService } from './services/projects.service';

/**
 * Projects — the folder a board's work happens in.
 *
 * It provides {@link TaskDao} rather than importing `TasksModule`, and that is
 * the deliberate half of the wiring: `TasksModule` imports THIS module (a task
 * belongs to a project, so it validates against `ProjectDao`), so importing it
 * back would be a cycle needing `forwardRef` — the same trap
 * `RunGroupsService`'s doc block describes. A DAO is a stateless wrapper over
 * the shared `EntityManager`, so providing one here costs an object and keeps
 * the module graph acyclic.
 *
 * {@link RunDao} is here on the same terms and for the same reason: the queue
 * counts how many of a project's cards hold a run that is still LIVE, which
 * only the run rows can answer (and {@link ItemDao} dates each one's start), and importing `AgentsModule` for one stateless
 * DAO would pull the whole agent substrate in behind it. {@link RunGroupDao}
 * too: a project's `groupId` is refused when it names no sidebar group.
 * (`AgentsModule` provides {@link ProjectDao} the same way, for the group
 * delete that releases projects.)
 *
 * {@link LabelInstructionDao} joins them for `ProjectsService.remove`'s own
 * reason: a deleted project's label instructions go with its tasks, on the
 * same nothing-here-cascades rule, and pulling in `LabelInstructionsService`
 * (or `TasksModule`) for that one DAO would be the identical cycle.
 */
@Module({
  controllers: [ProjectsController],
  providers: [
    ProjectDao,
    ProjectInstructionChangeDao,
    ProjectEventBus,
    TaskDao,
    RunDao,
    ItemDao,
    RunGroupDao,
    LabelInstructionDao,
    ProjectsService,
    ProjectResourceCards,
    ProjectQueueService,
    ProjectRootsService,
    ProjectScopeService,
  ],
  exports: [
    ProjectDao,
    ProjectInstructionChangeDao,
    ProjectEventBus,
    ProjectQueueService,
    ProjectRootsService,
    ProjectScopeService,
    ProjectsService,
    ProjectResourceCards,
  ],
})
export class ProjectsModule {}
