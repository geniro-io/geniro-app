import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module';
import { ActionBroker } from '../agents/services/action.broker';
import { AnalysisBroker } from '../agents/services/analysis.broker';
import { ArtifactBroker } from '../agents/services/artifact.broker';
import { ArtifactPreviewService } from '../agents/services/artifact-preview.service';
import { AttachmentStoreService } from '../agents/services/attachment-store.service';
import { BrowserBroker } from '../agents/services/browser.broker';
import { ChartBroker } from '../agents/services/chart.broker';
import { ChatArtifactsService } from '../agents/services/chat-artifacts.service';
import { CommandCenterBroker } from '../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../agents/services/command-center-ops.broker';
import { ComparisonBroker } from '../agents/services/comparison.broker';
import { EpicToolsBroker } from '../agents/services/epic-tools.broker';
import { FlagBroker } from '../agents/services/flag.broker';
import { GalleryBroker } from '../agents/services/gallery.broker';
import { GalleryImageService } from '../agents/services/gallery-image.service';
import { GeniroToolsModeService } from '../agents/services/geniro-tools-mode.service';
import { GlobalChatSearchService } from '../agents/services/global-chat-search.service';
import { GoalCheckService } from '../agents/services/goal-check.service';
import { GoalEvidenceService } from '../agents/services/goal-evidence.service';
import { GoalWritersBroker } from '../agents/services/goal-writers.broker';
import { GoalsService } from '../agents/services/goals.service';
import { KnowledgeItemsService } from '../agents/services/knowledge-items.service';
import { MetricsBroker } from '../agents/services/metrics.broker';
import { MilestoneBroker } from '../agents/services/milestone.broker';
import { MonitorBroker } from '../agents/services/monitor.broker';
import { NotifyBroker } from '../agents/services/notify.broker';
import { OutsideReplyBroker } from '../agents/services/outside-reply.broker';
import { PlanBroker } from '../agents/services/plan.broker';
import { PluginProposalBroker } from '../agents/services/plugin-proposal.broker';
import { ProjectChatBroker } from '../agents/services/project-chat.broker';
import { ProjectInstructionsBroker } from '../agents/services/project-instructions.broker';
import { ProjectInstructionsChangeService } from '../agents/services/project-instructions-change.service';
import { QuestionAttachmentsService } from '../agents/services/question-attachments.service';
import { ResourceCardBroker } from '../agents/services/resource-card.broker';
import { ResourceCardService } from '../agents/services/resource-card.service';
import { ReviewCommentsService } from '../agents/services/review-comments.service';
import { RunOutcomeBroker } from '../agents/services/run-outcome.broker';
import { SurfaceBroker } from '../agents/services/surface.broker';
import { TaskLinkBroker } from '../agents/services/task-link.broker';
import { TeamBuilderBroker } from '../agents/services/team-builder.broker';
import { TeamNoteBroker } from '../agents/services/team-note.broker';
import { TeamProposalBroker } from '../agents/services/team-proposal.broker';
import { ThreadReaderService } from '../agents/services/thread-reader.service';
import { UserQuestionBroker } from '../agents/services/user-question.broker';
import { AppSettingsModule } from '../app-settings/app-settings.module';
import { AppSettingsSnapshotService } from '../app-settings/services/app-settings-snapshot.service';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { KnowledgeService } from '../knowledge/services/knowledge.service';
import { LessonsModule } from '../lessons/lessons.module';
import { LessonCheckService } from '../lessons/services/lesson-check.service';
import { LessonFilingService } from '../lessons/services/lesson-filing.service';
import { MachinesModule } from '../machines/machines.module';
import { HomeAsks } from '../machines/services/home-asks.service';
import { KeptReports } from '../machines/services/kept-reports.service';
import { McpRegistryModule } from '../mcp-registry/mcp-registry.module';
import { McpAgentToolsService } from '../mcp-registry/services/mcp-agent-tools.service';
import { MemoryModule } from '../memory/memory.module';
import { MemoryService } from '../memory/services/memory.service';
import { PluginsModule } from '../plugins/plugins.module';
import { PluginItemsService } from '../plugins/services/plugin-items.service';
import { PluginProposalService } from '../plugins/services/plugin-proposal.service';
import { SchedulesModule } from '../schedules/schedules.module';
import { ScheduleProposalsService } from '../schedules/services/schedule-proposals.service';
import { ShareService } from '../shares/services/share.service';
import { SharesModule } from '../shares/shares.module';
import { TeamHistoryService } from '../stats/services/team-history.service';
import { StatsModule } from '../stats/stats.module';
import { SystemAnalysisHistoryService } from '../system-analysis/services/system-analysis-history.service';
import { SystemAnalysisModule } from '../system-analysis/system-analysis.module';
import { AgentCallsService } from '../teams/services/agent-calls.service';
import { AgentStartsService } from '../teams/services/agent-starts.service';
import { CallBroker } from '../teams/services/call-broker.service';
import { ChatTeamService } from '../teams/services/chat-team.service';
import { StageService } from '../teams/services/stage.service';
import { TaskBoardBroker } from '../teams/services/task-board.broker';
import { TeamChangeService } from '../teams/services/team-change.service';
import { TeamInstructionReviewService } from '../teams/services/team-instruction-review.service';
import { TeamOverlayService } from '../teams/services/team-overlay.service';
import { TeamProposalService } from '../teams/services/team-proposal.service';
import { TeamStoreService } from '../teams/services/team-store.service';
import { ThreadDeliveryService } from '../teams/services/thread-delivery.service';
import { TeamsModule } from '../teams/teams.module';
import { CodeModeService } from './code-mode/code-mode.service';
import { FilesCapability } from './code-mode/files/files.capability';
import { GoalCommandPolicy } from './code-mode/goal-command-policy';
import { McpCapability } from './code-mode/mcp/mcp.capability';
import { ScriptSandbox } from './code-mode/script-sandbox';
import { ShellCapability } from './code-mode/shell/shell.capability';
import { McpController } from './controllers/mcp.controller';
import { HomeToolsService } from './services/home-tools.service';
import { McpGatewayEndpointService } from './services/mcp-gateway-endpoint.service';
import { McpServerService } from './services/mcp-server.service';
import { ToolFailureFlagsService } from './services/tool-failure-flags.service';
import { createMcpTools, MCP_TOOLS } from './tools/mcp-tools';

/**
 * geniro's own MCP surface: the per-run endpoint (`/v1/mcp/<runId>/<nodeId>`)
 * and every tool it serves.
 *
 * Its own module because it sits ABOVE the two it serves: the render family's
 * brokers live in {@link AgentsModule}, the call runtime and the board's
 * rendezvous in {@link TeamsModule}, and the host needs both — and the
 * team history an analysis reads in {@link StatsModule}, which sits above
 * those two. Nothing imports this module back.
 *
 * The tools are plain classes, one directory each under `tools/`, built by ONE
 * factory so their listing order is written in one place
 * ({@link createMcpTools}).
 */
@Module({
  imports: [
    AgentsModule,
    AppSettingsModule,
    TeamsModule,
    SharesModule,
    MemoryModule,
    KnowledgeModule,
    StatsModule,
    LessonsModule,
    SystemAnalysisModule,
    PluginsModule,
    SchedulesModule,
    McpRegistryModule,
    MachinesModule,
  ],
  controllers: [McpController],
  providers: [
    {
      provide: MCP_TOOLS,
      useFactory: (
        calls: CallBroker,
        agentCalls: AgentCallsService,
        agentStarts: AgentStartsService,
        questions: UserQuestionBroker,
        charts: ChartBroker,
        metrics: MetricsBroker,
        comparisons: ComparisonBroker,
        galleries: GalleryBroker,
        galleryImages: GalleryImageService,
        artifacts: ArtifactBroker,
        browser: BrowserBroker,
        attachments: AttachmentStoreService,
        actions: ActionBroker,
        monitors: MonitorBroker,
        teamNotes: TeamNoteBroker,
        runOutcomes: RunOutcomeBroker,
        flags: FlagBroker,
        milestones: MilestoneBroker,
        goals: GoalsService,
        goalWriters: GoalWritersBroker,
        goalChecks: GoalCheckService,
        goalCommands: GoalCommandPolicy,
        goalEvidence: GoalEvidenceService,
        stages: StageService,
        plans: PlanBroker,
        notices: NotifyBroker,
        board: TaskBoardBroker,
        history: GlobalChatSearchService,
        memory: MemoryService,
        knowledge: KnowledgeService,
        analysis: AnalysisBroker,
        threads: ThreadReaderService,
        teamChanges: TeamChangeService,
        teamText: TeamInstructionReviewService,
        projectInstructions: ProjectInstructionsChangeService,
        projectInstructionCards: ProjectInstructionsBroker,
        teamHistory: TeamHistoryService,
        systemHistory: SystemAnalysisHistoryService,
        teamGate: TeamProposalBroker,
        teamBuilders: TeamBuilderBroker,
        projectChats: ProjectChatBroker,
        teamStore: TeamStoreService,
        teamOverlays: TeamOverlayService,
        teamProposals: TeamProposalService,
        scheduleProposals: ScheduleProposalsService,
        shares: ShareService,
        threadDelivery: ThreadDeliveryService,
        knowledgeItems: KnowledgeItemsService,
        lessons: LessonFilingService,
        lessonChecks: LessonCheckService,
        artifactAnswers: ChatArtifactsService,
        commandCenters: CommandCenterBroker,
        commandCenterOps: CommandCenterOpsBroker,
        surfaces: SurfaceBroker,
        reviewComments: ReviewCommentsService,
        pluginCards: PluginProposalBroker,
        pluginProposals: PluginProposalService,
        pluginItems: PluginItemsService,
        chatTeams: ChatTeamService,
        questionPages: QuestionAttachmentsService,
        resourceCards: ResourceCardBroker,
        resources: ResourceCardService,
        appSettings: AppSettingsSnapshotService,
        mcpServers: McpAgentToolsService,
        geniroTools: GeniroToolsModeService,
        scripts: CodeModeService,
        taskLinks: TaskLinkBroker,
        artifactPreviews: ArtifactPreviewService,
        epics: EpicToolsBroker,
        homeAsks: HomeAsks,
        reports: KeptReports,
        outsideReplies: OutsideReplyBroker,
      ) =>
        createMcpTools({
          calls,
          agentCalls,
          agentStarts,
          questions,
          charts,
          metrics,
          comparisons,
          galleries,
          galleryImages,
          artifacts,
          artifactAnswers,
          browser,
          attachments,
          actions,
          monitors,
          teamNotes,
          runOutcomes,
          flags,
          milestones,
          goals,
          goalWriters,
          goalChecks,
          goalCommands,
          goalEvidence,
          stages,
          plans,
          notices,
          board,
          history,
          memory,
          knowledge,
          analysis,
          threads,
          teamChanges,
          teamText,
          projectInstructions,
          projectInstructionCards,
          teamHistory,
          systemHistory,
          teamGate,
          teamBuilders,
          projectChats,
          teamStore,
          teamOverlays,
          teamProposals,
          scheduleProposals,
          shares,
          threadDelivery,
          knowledgeItems,
          lessons,
          lessonChecks,
          commandCenters,
          commandCenterOps,
          surfaces,
          reviewComments,
          pluginCards,
          pluginProposals,
          pluginItems,
          chatTeams,
          questionPages,
          resourceCards,
          resources,
          appSettings,
          mcpServers,
          codeMode: { mode: geniroTools, scripts },
          taskLinks,
          artifactPreviews,
          epics,
          home: {
            isAway: (runId) => homeAsks.isAway(runId),
            ask: (runId, ask) => homeAsks.ask(runId, ask),
            report: (runId, ask) => reports.send(runId, ask),
          },
          outsideReplies,
        }),
      inject: [
        CallBroker,
        AgentCallsService,
        AgentStartsService,
        UserQuestionBroker,
        ChartBroker,
        MetricsBroker,
        ComparisonBroker,
        GalleryBroker,
        GalleryImageService,
        ArtifactBroker,
        BrowserBroker,
        AttachmentStoreService,
        ActionBroker,
        MonitorBroker,
        TeamNoteBroker,
        RunOutcomeBroker,
        FlagBroker,
        MilestoneBroker,
        GoalsService,
        GoalWritersBroker,
        GoalCheckService,
        GoalCommandPolicy,
        GoalEvidenceService,
        StageService,
        PlanBroker,
        NotifyBroker,
        TaskBoardBroker,
        GlobalChatSearchService,
        MemoryService,
        KnowledgeService,
        AnalysisBroker,
        ThreadReaderService,
        TeamChangeService,
        TeamInstructionReviewService,
        ProjectInstructionsChangeService,
        ProjectInstructionsBroker,
        TeamHistoryService,
        SystemAnalysisHistoryService,
        TeamProposalBroker,
        TeamBuilderBroker,
        ProjectChatBroker,
        TeamStoreService,
        TeamOverlayService,
        TeamProposalService,
        ScheduleProposalsService,
        ShareService,
        ThreadDeliveryService,
        KnowledgeItemsService,
        LessonFilingService,
        LessonCheckService,
        ChatArtifactsService,
        CommandCenterBroker,
        CommandCenterOpsBroker,
        SurfaceBroker,
        ReviewCommentsService,
        PluginProposalBroker,
        PluginProposalService,
        PluginItemsService,
        ChatTeamService,
        QuestionAttachmentsService,
        ResourceCardBroker,
        ResourceCardService,
        AppSettingsSnapshotService,
        McpAgentToolsService,
        GeniroToolsModeService,
        CodeModeService,
        TaskLinkBroker,
        ArtifactPreviewService,
        EpicToolsBroker,
        HomeAsks,
        KeptReports,
        OutsideReplyBroker,
      ],
    },
    HomeToolsService,
    McpServerService,
    McpGatewayEndpointService,
    ToolFailureFlagsService,
    ScriptSandbox,
    FilesCapability,
    McpCapability,
    ShellCapability,
    CodeModeService,
    GoalCommandPolicy,
  ],
})
export class McpModule {}
