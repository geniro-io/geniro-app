import { Module, type OnModuleInit } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { AgentLibraryStore } from '../agent-library/services/agent-library-store.service';
import { AgentsModule } from '../agents/agents.module';
import { RunDao } from '../agents/dao/run.dao';
import { AccountSignIns } from '../agents/services/account-sign-ins.service';
import { ConfigDirPinService } from '../agents/services/config-dir-pin.service';
import { AppSettingsModule } from '../app-settings/app-settings.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { MachinesModule } from '../machines/machines.module';
import { MemoryModule } from '../memory/memory.module';
import { ProjectsModule } from '../projects/projects.module';
import { ProjectResourceCards } from '../projects/services/project-resource-cards';
import { AnswerImagesController } from './controllers/answer-images.controller';
import { CapabilitiesController } from './controllers/capabilities.controller';
import { HeldRunsController } from './controllers/held-runs.controller';
import { LibraryExchangeController } from './controllers/library-exchange.controller';
import { ProjectChatController } from './controllers/project-chat.controller';
import { ProjectInstructionSizesController } from './controllers/project-instruction-sizes.controller';
import { RecommendationsTextController } from './controllers/recommendations-text.controller';
import { SavedAgentRunsController } from './controllers/saved-agent-runs.controller';
import { TeamsController } from './controllers/teams.controller';
import { ThreadMessageDeliveryController } from './controllers/thread-message-delivery.controller';
import { TeamChangeLogDao } from './dao/team-change-log.dao';
import { AgentCallsService } from './services/agent-calls.service';
import { AgentStartsService } from './services/agent-starts.service';
import { AnalysisJudgeService } from './services/analysis-judge.service';
import { AnswerImagesService } from './services/answer-images.service';
import { AvatarStoreService } from './services/avatar-store.service';
import { CallBroker } from './services/call-broker.service';
import { CallableAgents } from './services/callable-agents.service';
import { CapabilitiesService } from './services/capabilities.service';
import { ChatTeamService } from './services/chat-team.service';
import { CliProfilesService } from './services/cli-profiles.service';
import { FreshSessionBaseService } from './services/fresh-session-base.service';
import { HostWakeGraphDelivery } from './services/host-wake-graph-delivery.service';
import { InstructionSizesService } from './services/instruction-sizes.service';
import { LibraryExchangeService } from './services/library-exchange.service';
import { MonitorGraphDelivery } from './services/monitor-graph-delivery.service';
import {
  daemonPoolCooldowns,
  PoolCooldowns,
} from './services/pool-cooldowns.store';
import { ProjectChatService } from './services/project-chat.service';
import { ProjectInstructionSizesService } from './services/project-instruction-sizes.service';
import { RestartContinuationService } from './services/restart-continuation.service';
import { RuleMoveCheckService } from './services/rule-move-check.service';
import { RunAgentRowsService } from './services/run-agent-rows.service';
import { RunMemberSettingsService } from './services/run-member-settings.service';
import { RunMessagesService } from './services/run-messages.service';
import { RunTeamService } from './services/run-team.service';
import { SaveAgentCard } from './services/saved-agent-card';
import { StageService } from './services/stage.service';
import { StageWakeService } from './services/stage-wake.service';
import { TaskBoardBroker } from './services/task-board.broker';
import { TeamActionsService } from './services/team-actions.service';
import { TeamAnalysisService } from './services/team-analysis.service';
import { TeamCardsService } from './services/team-cards.service';
import { TeamChangeService } from './services/team-change.service';
import { TeamChangeLogService } from './services/team-change-log.service';
import { TeamChatService } from './services/team-chat.service';
import { TeamExecutorService } from './services/team-executor.service';
import { TeamHealthService } from './services/team-health.service';
import { TeamInstructionReviewService } from './services/team-instruction-review.service';
import { TeamLibraryService } from './services/team-library.service';
import { TeamLibraryEventBus } from './services/team-library-events.bus';
import { TeamLibraryWatcher } from './services/team-library-watcher.service';
import { TeamLiveWorkSources } from './services/team-live-work.service';
import { TeamOverlayService } from './services/team-overlay.service';
import { TeamProposalService } from './services/team-proposal.service';
import {
  DeleteTeamCard,
  ExportTeamCard,
  ImportTeamCard,
} from './services/team-resource-cards';
import { TeamReviewService } from './services/team-review.service';
import { TeamStoreService } from './services/team-store.service';
import { ThreadDeliveryService } from './services/thread-delivery.service';

/**
 * Teams: the YAML team library, its validation in `utils/`, and the executor
 * that drives the agent adapters as a team. Team definitions live in
 * `*.team.yaml` files (source of truth); SQLite keeps runtime/history rows
 * only (`runs` / `items` / `node_state`). The store is provided via a factory
 * because its options bag is a test seam, not a DI token.
 *
 * No per-CLI probe is provided or read here: each CLI's probe belongs to its
 * own adapter, and this module reaches every adapter through the
 * `AgentAdapterRegistry` that {@link AgentsModule} exports.
 */
@Module({
  imports: [
    AgentLibraryModule,
    AgentsModule,
    MemoryModule,
    KnowledgeModule,
    MachinesModule,
    ProjectsModule,
    AppSettingsModule,
  ],
  controllers: [
    SavedAgentRunsController,
    LibraryExchangeController,
    TeamsController,
    CapabilitiesController,
    ProjectInstructionSizesController,
    ProjectChatController,
    ThreadMessageDeliveryController,
    AnswerImagesController,
    HeldRunsController,
    RecommendationsTextController,
  ],
  providers: [
    DesktopOnlyGuard,
    DeleteTeamCard,
    ImportTeamCard,
    ExportTeamCard,
    SaveAgentCard,
    LibraryExchangeService,
    {
      provide: AvatarStoreService,
      useFactory: (runs: RunDao) => new AvatarStoreService(runs),
      inject: [RunDao],
    },
    TeamLibraryEventBus,
    {
      provide: TeamStoreService,
      useFactory: (
        avatars: AvatarStoreService,
        events: TeamLibraryEventBus,
        agents: AgentLibraryStore,
      ) => new TeamStoreService({}, avatars, events, agents),
      inject: [AvatarStoreService, TeamLibraryEventBus, AgentLibraryStore],
    },
    {
      provide: TeamLibraryWatcher,
      useFactory: (store: TeamStoreService) => new TeamLibraryWatcher(store),
      inject: [TeamStoreService],
    },
    TeamOverlayService,
    TeamLibraryService,
    CapabilitiesService,
    InstructionSizesService,
    FreshSessionBaseService,
    ProjectInstructionSizesService,
    MonitorGraphDelivery,
    HostWakeGraphDelivery,
    ThreadDeliveryService,
    RunMessagesService,
    AnswerImagesService,
    TeamLiveWorkSources,
    {
      // One record for the daemon: a limit belongs to an account, whichever
      // run met it.
      provide: PoolCooldowns,
      useFactory: daemonPoolCooldowns,
      inject: [ConfigDirPinService, AccountSignIns],
    },
    TeamExecutorService,
    RestartContinuationService,
    CallBroker,
    TaskBoardBroker,
    RunTeamService,
    RunMemberSettingsService,
    StageService,
    StageWakeService,
    TeamChatService,
    ProjectChatService,
    TeamAnalysisService,
    AnalysisJudgeService,
    TeamChangeService,
    TeamInstructionReviewService,
    TeamChangeLogDao,
    TeamChangeLogService,
    RuleMoveCheckService,
    TeamActionsService,
    TeamReviewService,
    TeamProposalService,
    TeamCardsService,
    ChatTeamService,
    CallableAgents,
    AgentCallsService,
    AgentStartsService,
    RunAgentRowsService,
    TeamHealthService,
    CliProfilesService,
  ],
  // `TeamExecutorService` is exported for `TasksModule`, whose cards may name
  // a team instead of an agent — the team twin of the `ChatService` export
  // that module already borrows, and running the same way: tasks import teams,
  // teams never import tasks. `TaskBoardBroker` crosses the same way: the
  // tasks module installs the board behind it, and the MCP host in `McpModule`
  // serves it. `CallBroker` is exported for that host too: the call tools are
  // the MCP face of the call runtime, which stays here.
  // `RunTeamService` is exported for every reader of an EXISTING run's
  // team outside this module (the handoff): a run's team is its snapshot,
  // and reading the library there is how an edit would reach a run it must not.
  // `TeamProposalService` is exported for the MCP host's `propose_team`
  // and for `main.ts`'s boot rehydration of standing proposal cards;
  // `TeamCardsService` for the same rehydration of a team lead's project card.
  // `TeamChangeLogService` is exported for the stats module's version
  // restore, which writes the library too, and for its team history read.
  // `RestartContinuationService` for `main.ts`, which starts it on listen.
  exports: [
    AgentLibraryModule,
    AgentCallsService,
    AgentStartsService,
    AnswerImagesService,
    TeamLibraryEventBus,
    RestartContinuationService,
    RunMessagesService,
    ThreadDeliveryService,
    TeamStoreService,
    TeamOverlayService,
    TeamExecutorService,
    CallBroker,
    TaskBoardBroker,
    RunTeamService,
    StageService,
    TeamChangeService,
    TeamInstructionReviewService,
    TeamChangeLogService,
    TeamProposalService,
    TeamCardsService,
    ChatTeamService,
    CliProfilesService,
  ],
})
export class TeamsModule implements OnModuleInit {
  constructor(
    private readonly projectCards: ProjectResourceCards,
    private readonly overlays: TeamOverlayService,
  ) {}

  onModuleInit(): void {
    this.projectCards.useWorkerCheck((worker, projectId) =>
      this.overlays.workerRefusal(worker, projectId),
    );
  }
}
