import { Module, type OnModuleInit } from '@nestjs/common';

import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { LibraryPlacesService } from '../agent-library/services/library-places.service';
import { AgentsModule } from '../agents/agents.module';
import { ProjectsModule } from '../projects/projects.module';
import { TasksModule } from '../tasks/tasks.module';
import { TeamsModule } from '../teams/teams.module';
import { TriggersController } from './controllers/triggers.controller';
import { MessageTriggerDao } from './dao/message-trigger.dao';
import { TriggerOwnerDao } from './dao/trigger-owner.dao';
import { TriggerThreadDao } from './dao/trigger-thread.dao';
import { TriggerChatsService } from './services/trigger-chats.service';
import { TriggerEventBus } from './services/trigger-events.bus';
import { TriggerGate } from './services/trigger-gate';
import { TriggerPorts } from './services/trigger-ports.registry';
import { TriggerRepliesService } from './services/trigger-replies.service';
import { TriggerSendersService } from './services/trigger-senders.service';
import { TriggersService, triggerTargetOf } from './services/triggers.service';

/**
 * Messages from outside that start work: which place starts which project's
 * agent, who may write there, and the chat each conversation has. It knows no
 * source: a source's own module (`SlackModule`) opens a port in
 * `TriggerPorts` and hands its messages to `TriggerChatsService`.
 */
@Module({
  imports: [
    AgentLibraryModule,
    AgentsModule,
    TasksModule,
    TeamsModule,
    ProjectsModule,
  ],
  controllers: [TriggersController],
  providers: [
    MessageTriggerDao,
    TriggerOwnerDao,
    TriggerThreadDao,
    TriggerEventBus,
    TriggerPorts,
    TriggerGate,
    TriggerSendersService,
    TriggersService,
    TriggerRepliesService,
    TriggerChatsService,
  ],
  exports: [
    TriggerEventBus,
    TriggerPorts,
    TriggerSendersService,
    TriggerChatsService,
  ],
})
export class TriggersModule implements OnModuleInit {
  constructor(
    private readonly places: LibraryPlacesService,
    private readonly triggers: MessageTriggerDao,
  ) {}

  onModuleInit(): void {
    this.places.addSource(async ({ kind, id }) =>
      (await this.triggers.list())
        .filter((row) => {
          const target = triggerTargetOf(row);
          return (kind === 'team' ? target.teamSlug : target.agentId) === id;
        })
        .map((row) => ({
          kind: 'trigger',
          id: row.id,
          name: row.placeName,
          projectId: row.projectId,
        })),
    );
  }
}
