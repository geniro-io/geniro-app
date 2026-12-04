import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module';
import { ProjectsModule } from '../projects/projects.module';
import { TasksModule } from '../tasks/tasks.module';
import { SchedulesController } from './controllers/schedules.controller';
import { ScheduleDao } from './dao/schedule.dao';
import { ScheduleFireDao } from './dao/schedule-fire.dao';
import { ScheduleEventBus } from './services/schedule-events.bus';
import { ScheduleFiresService } from './services/schedule-fires.service';
import { ScheduleProposalsService } from './services/schedule-proposals.service';
import { ScheduleRunsService } from './services/schedule-runs.service';
import { ScheduleSettleService } from './services/schedule-settle.service';
import { SchedulesService } from './services/schedules.service';

/**
 * Scheduled tasks: a project's prompt run at a set time as a new chat in its
 * own worktree. It sits above Agents, Tasks and Projects and imports them one
 * way; Electron main's `ScheduleConductor` claims and starts the fires.
 * `ScheduleEventBus` is exported for the notifications gateway and
 * `SchedulesService` and `ScheduleProposalsService` for the MCP tools.
 */
@Module({
  imports: [AgentsModule, TasksModule, ProjectsModule],
  controllers: [SchedulesController],
  providers: [
    ScheduleDao,
    ScheduleFireDao,
    ScheduleEventBus,
    SchedulesService,
    ScheduleRunsService,
    ScheduleFiresService,
    ScheduleSettleService,
    ScheduleProposalsService,
  ],
  exports: [ScheduleEventBus, SchedulesService, ScheduleProposalsService],
})
export class SchedulesModule {}
