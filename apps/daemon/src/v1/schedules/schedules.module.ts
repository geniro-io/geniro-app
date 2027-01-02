import { Module, type OnModuleInit } from '@nestjs/common';

import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { LibraryPlacesService } from '../agent-library/services/library-places.service';
import { AgentsModule } from '../agents/agents.module';
import { MachinesModule } from '../machines/machines.module';
import { ProjectsModule } from '../projects/projects.module';
import { TasksModule } from '../tasks/tasks.module';
import { TeamsModule } from '../teams/teams.module';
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
 * own worktree. It sits above Agents, Teams, Tasks and Projects and imports
 * them one way; Electron main's `ScheduleConductor` claims and starts the fires.
 * `ScheduleEventBus` is exported for the notifications gateway and
 * `SchedulesService` and `ScheduleProposalsService` for the MCP tools.
 */
@Module({
  imports: [
    MachinesModule,
    AgentLibraryModule,
    AgentsModule,
    TasksModule,
    TeamsModule,
    ProjectsModule,
  ],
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
export class SchedulesModule implements OnModuleInit {
  constructor(
    private readonly places: LibraryPlacesService,
    private readonly schedules: ScheduleDao,
  ) {}

  onModuleInit(): void {
    this.places.addSource(async ({ kind, id }) =>
      (await this.schedules.naming(kind, id)).map((schedule) => ({
        kind: 'schedule',
        id: schedule.id,
        name: schedule.name,
        projectId: schedule.projectId,
      })),
    );
  }
}
