import { Module } from '@nestjs/common';

import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { AgentsModule } from '../agents/agents.module';
import { AppSettingsModule } from '../app-settings/app-settings.module';
import { BackgroundJobsModule } from '../background-jobs/background-jobs.module';
import { BrowserModule } from '../browser/browser.module';
import { CommandCenterModule } from '../command-center/command-center.module';
import { DiagnosticsModule } from '../diagnostics/diagnostics.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { LessonsModule } from '../lessons/lessons.module';
import { MachineChatsModule } from '../machine-chats/machine-chats.module';
import { MachineSetupModule } from '../machine-setup/machine-setup.module';
import { MachineSyncModule } from '../machine-sync/machine-sync.module';
import { McpRegistryModule } from '../mcp-registry/mcp-registry.module';
import { MemoryModule } from '../memory/memory.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ProjectsModule } from '../projects/projects.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { SharesModule } from '../shares/shares.module';
import { StatsModule } from '../stats/stats.module';
import { SuggestedRepliesModule } from '../suggested-replies/suggested-replies.module';
import { SystemAnalysisModule } from '../system-analysis/system-analysis.module';
import { TasksModule } from '../tasks/tasks.module';
import { TeamsModule } from '../teams/teams.module';
import { TriggersModule } from '../triggers/triggers.module';
import { NotificationsGateway } from './gateways/notifications.gateway';
import { WsPresenceService } from './services/ws-presence.service';

/**
 * Owns the renderer ⇄ daemon Socket.IO channel. The gateway pulls the
 * per-launch token from the global {@link RuntimeModule} and subscribes to the
 * {@link AgentEventBus} (imported from {@link AgentsModule}) to fan run items
 * out to per-run rooms.
 */
@Module({
  // `DiagnosticsModule` for the debug stream this gateway fans out. The
  // direction matters: diagnostics observes the agent plane and this channel
  // observes diagnostics, so nothing under `v1/agents` or `v1/diagnostics`
  // depends on the gateway and there is no cycle.
  // `StatsModule` for the usage bus, and `TasksModule` for the task bus, on the
  // same terms: each module observes its own writes, this channel observes
  // each bus, and nothing under any of them depends on the gateway — so there
  // is still no cycle. `SharesModule` for the share bus, `MemoryModule` for the
  // memory bus and `KnowledgeModule` for the knowledge bus, likewise, and
  // `ProjectsModule` for the project bus. `BrowserModule` for the bridge to the
  // Mac's browser window, a leaf with no dependency on this channel.
  // `BackgroundJobsModule` for the background jobs registry, which imports nothing.
  // `SystemAnalysisModule` for its change bus; nothing it imports imports this.
  // `TeamsModule` for the team library bus, on the same terms, and
  // `AppSettingsModule` for the settings copy's moves. `SuggestedRepliesModule`
  // for its status, which imports nothing of this module.
  imports: [
    AgentLibraryModule,
    AgentsModule,
    AppSettingsModule,
    DiagnosticsModule,
    StatsModule,
    TasksModule,
    SharesModule,
    MemoryModule,
    KnowledgeModule,
    PluginsModule,
    McpRegistryModule,
    EmbeddingsModule,
    ProjectsModule,
    BrowserModule,
    LessonsModule,
    MachineChatsModule,
    MachineSetupModule,
    MachineSyncModule,
    BackgroundJobsModule,
    SystemAnalysisModule,
    CommandCenterModule,
    SchedulesModule,
    TriggersModule,
    TeamsModule,
    SuggestedRepliesModule,
  ],
  providers: [NotificationsGateway, WsPresenceService],
  // Exported for the idle shutdown: "is anyone connected?" is a fact only this
  // channel holds, and the decision to exit on it belongs elsewhere.
  exports: [WsPresenceService],
})
export class NotificationsModule {}
