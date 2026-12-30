import { Module } from '@nestjs/common';

import { McpRegistryModule } from '../mcp-registry/mcp-registry.module';
import { ProjectsModule } from '../projects/projects.module';
import { TasksModule } from '../tasks/tasks.module';
import { TaskTrackersController } from './controllers/task-trackers.controller';
import { TaskTrackersService } from './services/task-trackers.service';

/** Cards taken from an issue tracker: the reads behind Take tasks and Refresh. */
@Module({
  imports: [TasksModule, ProjectsModule, McpRegistryModule],
  controllers: [TaskTrackersController],
  providers: [TaskTrackersService],
})
export class TaskTrackersModule {}
