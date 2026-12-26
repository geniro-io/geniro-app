import { Module } from '@nestjs/common';

import { AgentLibraryEventBus } from './services/agent-library-events.bus';
import { AgentLibraryStore } from './services/agent-library-store.service';

@Module({
  providers: [
    AgentLibraryEventBus,
    {
      provide: AgentLibraryStore,
      useFactory: (events: AgentLibraryEventBus) =>
        new AgentLibraryStore({}, events),
      inject: [AgentLibraryEventBus],
    },
  ],
  exports: [AgentLibraryEventBus, AgentLibraryStore],
})
export class AgentLibraryModule {}
