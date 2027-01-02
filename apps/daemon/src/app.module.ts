import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { type RuntimeInfo } from './auth/runtime';
import { RuntimeModule } from './auth/runtime.module';
import { LoopbackTokenGuard } from './auth/token.guard';
import { environment } from './environments';
import { IdleShutdownLifecycle } from './utils/idle-shutdown.lifecycle';
import { InstanceLockLifecycle } from './utils/instance-lock.lifecycle';
import { PidfileLifecycle } from './utils/pidfile.lifecycle';
import { AgentsModule } from './v1/agents/agents.module';
import { AgentSessionRegistry } from './v1/agents/services/agent-session.registry';
import { ProcessRegistry } from './v1/agents/services/process-registry';
import { AppSettingsModule } from './v1/app-settings/app-settings.module';
import { AuthModule } from './v1/auth/auth.module';
import { BackgroundJobsModule } from './v1/background-jobs/background-jobs.module';
import { CodeAccountsModule } from './v1/code-accounts/code-accounts.module';
import { CommandCenterModule } from './v1/command-center/command-center.module';
import { DiagnosticsModule } from './v1/diagnostics/diagnostics.module';
import { EmbeddingsModule } from './v1/embeddings/embeddings.module';
import { ExternalApiModule } from './v1/external-api/external-api.module';
import { HandoffModule } from './v1/handoff/handoff.module';
import { KnowledgeModule } from './v1/knowledge/knowledge.module';
import { LessonsModule } from './v1/lessons/lessons.module';
import { MachineChatsModule } from './v1/machine-chats/machine-chats.module';
import { MachineKeysModule } from './v1/machine-keys/machine-keys.module';
import { MachineSetupModule } from './v1/machine-setup/machine-setup.module';
import { McpModule } from './v1/mcp/mcp.module';
import { McpRegistryModule } from './v1/mcp-registry/mcp-registry.module';
import { MemoryModule } from './v1/memory/memory.module';
import { MigrationsModule } from './v1/migrations/migrations.module';
import { NotificationsModule } from './v1/notifications/notifications.module';
import { WsPresenceService } from './v1/notifications/services/ws-presence.service';
import { PluginsModule } from './v1/plugins/plugins.module';
import { ProjectsModule } from './v1/projects/projects.module';
import { PullRequestsModule } from './v1/pull-requests/pull-requests.module';
import { RunsModule } from './v1/runs/runs.module';
import { SchedulesModule } from './v1/schedules/schedules.module';
import { SharesModule } from './v1/shares/shares.module';
import { SlackModule } from './v1/slack/slack.module';
import { SpeechModule } from './v1/speech/speech.module';
import { StatsModule } from './v1/stats/stats.module';
import { StorageModule } from './v1/storage/storage.module';
import { SuggestedRepliesModule } from './v1/suggested-replies/suggested-replies.module';
import { SystemAnalysisModule } from './v1/system-analysis/system-analysis.module';
import { TaskTrackersModule } from './v1/task-trackers/task-trackers.module';
import { TasksModule } from './v1/tasks/tasks.module';
import { TeamsModule } from './v1/teams/teams.module';
import { TriggersModule } from './v1/triggers/triggers.module';

export interface AppModuleOptions {
  runtime: RuntimeInfo;
  mainToken: string;
}

/**
 * The daemon's domain module. Infra (HTTP server, mikro-orm, metrics, logger)
 * is wired via bootstrapper extensions in main.ts — mirroring how Geniro's
 * apps/api keeps AppModule free of infra imports. The per-launch runtime is
 * exposed app-wide via the global RuntimeModule (so the HTTP token guard and
 * the notifications gateway both read it).
 */
@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        RuntimeModule.forRoot(options.runtime, options.mainToken),
        RunsModule,
        AgentsModule,
        AppSettingsModule,
        TeamsModule,
        McpModule,
        DiagnosticsModule,
        NotificationsModule,
        HandoffModule,
        AuthModule,
        CodeAccountsModule,
        StatsModule,
        ProjectsModule,
        TasksModule,
        TaskTrackersModule,
        CommandCenterModule,
        PullRequestsModule,
        SchedulesModule,
        TriggersModule,
        SlackModule,
        SharesModule,
        SpeechModule,
        MemoryModule,
        LessonsModule,
        BackgroundJobsModule,
        KnowledgeModule,
        EmbeddingsModule,
        StorageModule,
        PluginsModule,
        McpRegistryModule,
        MigrationsModule,
        SystemAnalysisModule,
        SuggestedRepliesModule,
        ExternalApiModule,
        MachineChatsModule,
        MachineSetupModule,
        MachineKeysModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: LoopbackTokenGuard },
        PidfileLifecycle,
        InstanceLockLifecycle,
        {
          // Factory because the window is config and the trailing options bag
          // is a test seam. Lives here rather than in either module it reads:
          // "is anyone connected" belongs to notifications and "is anything
          // running" to agents, and the decision to exit belongs to neither.
          provide: IdleShutdownLifecycle,
          useFactory: (
            presence: WsPresenceService,
            processes: ProcessRegistry,
            sessions: AgentSessionRegistry,
          ) =>
            new IdleShutdownLifecycle(
              environment.idleExitMs,
              presence,
              processes,
              sessions,
            ),
          inject: [WsPresenceService, ProcessRegistry, AgentSessionRegistry],
        },
      ],
    };
  }
}
