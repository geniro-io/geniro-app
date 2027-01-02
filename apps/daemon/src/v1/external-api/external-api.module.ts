import { Module } from '@nestjs/common';

import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { AgentsModule } from '../agents/agents.module';
import { MachinesModule } from '../machines/machines.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectsModule } from '../projects/projects.module';
import { TeamsModule } from '../teams/teams.module';
import { ExternalChatsController } from './controllers/external-chats.controller';
import { ExternalStartsController } from './controllers/external-starts.controller';
import { ExternalChatsService } from './services/external-chats.service';
import { ExternalEventsService } from './services/external-events.service';

/** Chats for programs with an access key: the console command, HTTP and the JavaScript package. */
@Module({
  imports: [
    AgentLibraryModule,
    AgentsModule,
    MachinesModule,
    NotificationsModule,
    ProjectsModule,
    TeamsModule,
  ],
  controllers: [ExternalChatsController, ExternalStartsController],
  providers: [ExternalChatsService, ExternalEventsService],
})
export class ExternalApiModule {}
