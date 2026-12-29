import { Module } from '@nestjs/common';

import { ProjectsModule } from '../projects/projects.module';
import { AgentLibraryController } from './controllers/agent-library.controller';
import { LibraryMigrationController } from './controllers/library-migration.controller';
import { AgentLibraryEventBus } from './services/agent-library-events.bus';
import { AgentLibraryStore } from './services/agent-library-store.service';
import { LibraryMigrationReportService } from './services/library-migration-report.service';
import { LibraryPlacesService } from './services/library-places.service';
import { SavedAgentsService } from './services/saved-agents.service';

@Module({
  imports: [ProjectsModule],
  controllers: [AgentLibraryController, LibraryMigrationController],
  providers: [
    AgentLibraryEventBus,
    {
      provide: AgentLibraryStore,
      useFactory: (events: AgentLibraryEventBus) =>
        new AgentLibraryStore({}, events),
      inject: [AgentLibraryEventBus],
    },
    LibraryMigrationReportService,
    LibraryPlacesService,
    SavedAgentsService,
  ],
  exports: [
    AgentLibraryEventBus,
    AgentLibraryStore,
    LibraryPlacesService,
    SavedAgentsService,
  ],
})
export class AgentLibraryModule {}
