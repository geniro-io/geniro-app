import type { ActionBroker } from '../../agents/services/action.broker';
import type { AnalysisBroker } from '../../agents/services/analysis.broker';
import type { ArtifactBroker } from '../../agents/services/artifact.broker';
import type { ArtifactPreviewService } from '../../agents/services/artifact-preview.service';
import type { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import type { BrowserBroker } from '../../agents/services/browser.broker';
import type { ChartBroker } from '../../agents/services/chart.broker';
import type { ChatArtifactsService } from '../../agents/services/chat-artifacts.service';
import type { CommandCenterBroker } from '../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../agents/services/command-center-ops.broker';
import type { ComparisonBroker } from '../../agents/services/comparison.broker';
import type { EpicToolsBroker } from '../../agents/services/epic-tools.broker';
import type { FlagBroker } from '../../agents/services/flag.broker';
import type { GalleryBroker } from '../../agents/services/gallery.broker';
import type { GalleryImageService } from '../../agents/services/gallery-image.service';
import type { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type { GlobalChatSearchService } from '../../agents/services/global-chat-search.service';
import type { GoalCheckService } from '../../agents/services/goal-check.service';
import type { GoalEvidenceService } from '../../agents/services/goal-evidence.service';
import type { GoalWritersBroker } from '../../agents/services/goal-writers.broker';
import type { GoalsService } from '../../agents/services/goals.service';
import type { KnowledgeItemsService } from '../../agents/services/knowledge-items.service';
import type { MetricsBroker } from '../../agents/services/metrics.broker';
import type { MilestoneBroker } from '../../agents/services/milestone.broker';
import type { MonitorBroker } from '../../agents/services/monitor.broker';
import type { NotifyBroker } from '../../agents/services/notify.broker';
import type { OutsideReplyBroker } from '../../agents/services/outside-reply.broker';
import type { PlanBroker } from '../../agents/services/plan.broker';
import type { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import type { ProjectChatBroker } from '../../agents/services/project-chat.broker';
import type { ProjectInstructionsBroker } from '../../agents/services/project-instructions.broker';
import type { ProjectInstructionsChangeService } from '../../agents/services/project-instructions-change.service';
import type { QuestionAttachmentsService } from '../../agents/services/question-attachments.service';
import type { ResourceCardBroker } from '../../agents/services/resource-card.broker';
import type { ResourceCardService } from '../../agents/services/resource-card.service';
import type { ReviewCommentsService } from '../../agents/services/review-comments.service';
import type { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import type { SurfaceBroker } from '../../agents/services/surface.broker';
import type { TaskLinkBroker } from '../../agents/services/task-link.broker';
import type { TeamBuilderBroker } from '../../agents/services/team-builder.broker';
import type { TeamNoteBroker } from '../../agents/services/team-note.broker';
import type { TeamProposalBroker } from '../../agents/services/team-proposal.broker';
import type { ThreadReaderService } from '../../agents/services/thread-reader.service';
import type { UserQuestionBroker } from '../../agents/services/user-question.broker';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { LessonCheckService } from '../../lessons/services/lesson-check.service';
import type { LessonFilingService } from '../../lessons/services/lesson-filing.service';
import type { McpAgentToolsService } from '../../mcp-registry/services/mcp-agent-tools.service';
import type { MemoryService } from '../../memory/services/memory.service';
import type { PluginItemsService } from '../../plugins/services/plugin-items.service';
import type { PluginProposalService } from '../../plugins/services/plugin-proposal.service';
import type { ScheduleProposalsService } from '../../schedules/services/schedule-proposals.service';
import type { ShareService } from '../../shares/services/share.service';
import type { TeamHistoryService } from '../../stats/services/team-history.service';
import type { SystemAnalysisHistoryService } from '../../system-analysis/services/system-analysis-history.service';
import type { AgentCallsService } from '../../teams/services/agent-calls.service';
import type { AgentStartsService } from '../../teams/services/agent-starts.service';
import type { CallBroker } from '../../teams/services/call-broker.service';
import type { ChatTeamService } from '../../teams/services/chat-team.service';
import type { StageService } from '../../teams/services/stage.service';
import type { TaskBoardBroker } from '../../teams/services/task-board.broker';
import type { TeamChangeService } from '../../teams/services/team-change.service';
import type { TeamInstructionReviewService } from '../../teams/services/team-instruction-review.service';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { TeamProposalService } from '../../teams/services/team-proposal.service';
import type { TeamStoreService } from '../../teams/services/team-store.service';
import type { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import type { CodeModeService } from '../code-mode/code-mode.service';
import type { GoalCommandPolicy } from '../code-mode/goal-command-policy';
import type { McpTool } from '../mcp.types';
import { AddTodoTool } from './add-todo/add-todo.tool';
import { AnswerAgentTool } from './answer-agent/answer-agent.tool';
import { AnswerQuestionTool } from './answer-question/answer-question.tool';
import { AnswerReviewCommentTool } from './answer-review-comment/answer-review-comment.tool';
import { ArchiveThreadsTool } from './archive-threads/archive-threads.tool';
import { ArtifactAnswersTool } from './artifact-answers/artifact-answers.tool';
import { AskUserQuestionTool } from './ask-user-question/ask-user-question.tool';
import { AttachTaskTool } from './attach-task/attach-task.tool';
import { AwaitAgentTool } from './await-agent/await-agent.tool';
import { BoardTools } from './board/board.tools';
import { createBrowserTools } from './browser-shared/browser-tools';
import { CallAgentTool } from './call-agent/call-agent.tool';
import { CancelAgentTool } from './cancel-agent/cancel-agent.tool';
import { CheckLessonsTool } from './check-lessons/check-lessons.tool';
import { CheckMcpServerTool } from './check-mcp-server/check-mcp-server.tool';
import { CloseTodoTool } from './close-todo/close-todo.tool';
import { DeleteGroupTool } from './delete-group/delete-group.tool';
import { DeleteLabelInstructionsTool } from './delete-label-instructions/delete-label-instructions.tool';
import { DeleteMcpServerTool } from './delete-mcp-server/delete-mcp-server.tool';
import { DeletePluginTool } from './delete-plugin/delete-plugin.tool';
import { DeleteProjectTool } from './delete-project/delete-project.tool';
import { DeleteTeamTool } from './delete-team/delete-team.tool';
import { DetachTaskTool } from './detach-task/detach-task.tool';
import { ExecuteTool } from './execute/execute.tool';
import { ExportTeamTool } from './export-team/export-team.tool';
import { FlagIssueTool } from './flag-issue/flag-issue.tool';
import { GoalsTool } from './goals/goals.tool';
import { gatedForHiddenLessons } from './hidden-lessons-gate';
import { askedAtHome, type AsksHome } from './home-gate';
import { ImportTeamTool } from './import-team/import-team.tool';
import { KnowledgeManageTool } from './knowledge-manage/knowledge-manage.tool';
import { KnowledgeReadTool } from './knowledge-read/knowledge-read.tool';
import { KnowledgeSaveTool } from './knowledge-save/knowledge-save.tool';
import { KnowledgeSearchTool } from './knowledge-search/knowledge-search.tool';
import { ListAgentThreadsTool } from './list-agent-threads/list-agent-threads.tool';
import { ListAgentsTool } from './list-agents/list-agents.tool';
import { ListMonitorsTool } from './list-monitors/list-monitors.tool';
import { ListSchedulesTool } from './list-schedules/list-schedules.tool';
import { ListThreadsTool } from './list-threads/list-threads.tool';
import { MarkRecommendationsTool } from './mark-recommendations/mark-recommendations.tool';
import { MemoryFeedbackTool } from './memory-feedback/memory-feedback.tool';
import { MemoryForgetTool } from './memory-forget/memory-forget.tool';
import { MemoryReadTool } from './memory-read/memory-read.tool';
import { MemorySaveTool } from './memory-save/memory-save.tool';
import { MemorySearchTool } from './memory-search/memory-search.tool';
import { MessageAgentTool } from './message-agent/message-agent.tool';
import { MessageThreadTool } from './message-thread/message-thread.tool';
import { MilestoneTool } from './milestone/milestone.tool';
import { MonitorTool } from './monitor/monitor.tool';
import { MoveMcpServersTool } from './move-mcp-servers/move-mcp-servers.tool';
import { MoveStageTool } from './move-stage/move-stage.tool';
import { NoteThreadTool } from './note-thread/note-thread.tool';
import { NotifyUserTool } from './notify-user/notify-user.tool';
import { PlanEpicTool } from './plan-epic/plan-epic.tool';
import { PluginItemTool } from './plugin-item/plugin-item.tool';
import { PostReplyTool } from './post-reply/post-reply.tool';
import { ProposeLessonsTool } from './propose-lessons/propose-lessons.tool';
import { ProposePlanTool } from './propose-plan/propose-plan.tool';
import { ProposeScheduleTool } from './propose-schedule/propose-schedule.tool';
import { ProposeTeamTool } from './propose-team/propose-team.tool';
import { PublishActionTool } from './publish-action/publish-action.tool';
import { ReadAnalyzedThreadTool } from './read-analyzed-thread/read-analyzed-thread.tool';
import { ReadChatContextTool } from './read-chat-context/read-chat-context.tool';
import { ReadCommandCenterTool } from './read-command-center/read-command-center.tool';
import { ReadMcpServersTool } from './read-mcp-servers/read-mcp-servers.tool';
import { ReadPluginTool } from './read-plugin/read-plugin.tool';
import { ReadSettingsTool } from './read-settings/read-settings.tool';
import { ReadTeamsTool } from './read-teams/read-teams.tool';
import { RecordOutcomeTool } from './record-outcome/record-outcome.tool';
import { RemoveActionTool } from './remove-action/remove-action.tool';
import { ReportEpicCheckTool } from './report-epic-check/report-epic-check.tool';
import { ReportRecommendationsTool } from './report-recommendations/report-recommendations.tool';
import { RestoreThreadsTool } from './restore-threads/restore-threads.tool';
import { RunTeamTool } from './run-team/run-team.tool';
import { SaveAgentTool } from './save-agent/save-agent.tool';
import { SaveGroupTool } from './save-group/save-group.tool';
import { SaveLabelInstructionsTool } from './save-label-instructions/save-label-instructions.tool';
import { SaveMcpServerTool } from './save-mcp-server/save-mcp-server.tool';
import { SavePluginTool } from './save-plugin/save-plugin.tool';
import { SaveProjectTool } from './save-project/save-project.tool';
import { SaveProjectInstructionsTool } from './save-project-instructions/save-project-instructions.tool';
import { SaveSettingsTool } from './save-settings/save-settings.tool';
import { SaveTeamChangeTool } from './save-team-change/save-team-change.tool';
import { SearchChatsTool } from './search-chats/search-chats.tool';
import { ShowArtifactTool } from './show-artifact/show-artifact.tool';
import { ShowChartTool } from './show-chart/show-chart.tool';
import { ShowComparisonTool } from './show-comparison/show-comparison.tool';
import { ShowGalleryTool } from './show-gallery/show-gallery.tool';
import { ShowMetricsTool } from './show-metrics/show-metrics.tool';
import { ShowUiTool } from './show-ui/show-ui.tool';
import { StartThreadTool } from './start-thread/start-thread.tool';
import { StopMonitorTool } from './stop-monitor/stop-monitor.tool';
import { SwitchMcpServerTool } from './switch-mcp-server/switch-mcp-server.tool';
import { TeamNoteTool } from './team-note/team-note.tool';
import { TeamNotesTool } from './team-notes/team-notes.tool';
import { TellThreadsTool } from './tell-threads/tell-threads.tool';
import { gatedForToolsMode } from './tools-mode-gate';

/** The DI token the ordered tool list is provided under. */
export const MCP_TOOLS = Symbol('MCP_TOOLS');

/** What the tools answer through — the brokers they sit in front of. */
export interface McpToolDeps {
  calls: CallBroker;
  agentCalls: AgentCallsService;
  agentStarts: AgentStartsService;
  questions: UserQuestionBroker;
  charts: ChartBroker;
  metrics: MetricsBroker;
  comparisons: ComparisonBroker;
  galleries: GalleryBroker;
  galleryImages: GalleryImageService;
  surfaces: SurfaceBroker;
  artifacts: ArtifactBroker;
  artifactAnswers: ChatArtifactsService;
  artifactPreviews: ArtifactPreviewService;
  browser: BrowserBroker;
  attachments: AttachmentStoreService;
  actions: ActionBroker;
  monitors: MonitorBroker;
  teamNotes: TeamNoteBroker;
  runOutcomes: RunOutcomeBroker;
  flags: FlagBroker;
  milestones: MilestoneBroker;
  goals: GoalsService;
  /** The commands that prove goals. Absent in specs of goals with none. */
  goalChecks?: GoalCheckService;
  goalCommands?: GoalCommandPolicy;
  goalEvidence?: GoalEvidenceService;
  goalWriters: GoalWritersBroker;
  reviewComments: ReviewCommentsService;
  stages: StageService;
  plans: PlanBroker;
  notices: NotifyBroker;
  board: TaskBoardBroker;
  taskLinks: TaskLinkBroker;
  /** Optional for the positional specs. */
  epics?: EpicToolsBroker;
  /** Optional for the positional specs. */
  outsideReplies?: OutsideReplyBroker;
  history: GlobalChatSearchService;
  memory: MemoryService;
  knowledge: KnowledgeService;
  knowledgeItems: KnowledgeItemsService;
  analysis: AnalysisBroker;
  lessons: LessonFilingService;
  lessonChecks: LessonCheckService;
  threads: ThreadReaderService;
  teamChanges: TeamChangeService;
  teamText: TeamInstructionReviewService;
  projectInstructions: ProjectInstructionsChangeService;
  projectInstructionCards: ProjectInstructionsBroker;
  pluginCards: PluginProposalBroker;
  pluginProposals: PluginProposalService;
  pluginItems: PluginItemsService;
  teamHistory: TeamHistoryService;
  systemHistory: SystemAnalysisHistoryService;
  teamGate: TeamProposalBroker;
  teamBuilders: TeamBuilderBroker;
  projectChats: ProjectChatBroker;
  teamStore: TeamStoreService;
  teamOverlays: TeamOverlayService;
  teamProposals: TeamProposalService;
  scheduleProposals: ScheduleProposalsService;
  chatTeams: ChatTeamService;
  /** Checks `ask_user_question`'s `artifacts`; optional for the positional specs. */
  questionPages?: QuestionAttachmentsService;
  shares: ShareService;
  threadDelivery: ThreadDeliveryService;
  commandCenters: CommandCenterBroker;
  commandCenterOps: CommandCenterOpsBroker;
  /** The resource tools' card sink and the adapters behind their cards; optional for the positional specs. */
  resourceCards?: ResourceCardBroker;
  resources?: ResourceCardService;
  /** The settings copy the window pushed, for `read_settings`; optional for the positional specs. */
  appSettings?: AppSettingsSnapshotService;
  /** Geniro's MCP registry as agents reach it; optional for the positional specs. */
  mcpServers?: McpAgentToolsService;
  /**
   * Code mode: the user's pick and the script runner behind `execute`. Without
   * them every tool is listed by name, as the positional specs expect.
   */
  codeMode?: { mode: GeniroToolsModeService; scripts: CodeModeService };
  /** The Geniro a chat was started from, when that is another one; optional for the positional specs. */
  home?: AsksHome;
}

/**
 * Every tool geniro's MCP endpoint serves, in the order `tools/list` names
 * them.
 *
 * The order is part of what a model reads — the descriptions are audited as a
 * SET (`mcp-server.service.spec.ts`) — so it is written once, here: the call
 * surface, the team notes, the run outcome and goals, then the question, the render family, the in-app browser, the action buttons, the
 * monitors, the board, the chat history, the team library, the analysis tools, and the
 * agent's own notification last.
 */
export function createMcpTools(deps: McpToolDeps): McpTool[] {
  const { home } = deps;
  const tools = allMcpTools(deps).map((tool) =>
    gatedForHiddenLessons(
      home === undefined ? tool : askedAtHome(tool, home),
      deps.analysis,
    ),
  );
  const codeMode = deps.codeMode;
  if (codeMode === undefined) {
    return tools;
  }
  return [
    new ExecuteTool(codeMode.scripts, codeMode.mode, () => tools),
    ...tools.map((tool) => gatedForToolsMode(tool, codeMode.mode)),
  ];
}

function allMcpTools(deps: McpToolDeps): McpTool[] {
  return [
    new CallAgentTool(deps.calls, deps.agentCalls),
    new AwaitAgentTool(deps.calls, deps.agentCalls),
    new AnswerAgentTool(deps.calls, deps.agentCalls),
    new CancelAgentTool(deps.calls, deps.agentCalls),
    new MessageAgentTool(deps.calls, deps.agentCalls),
    new ListAgentThreadsTool(deps.calls, deps.agentCalls),
    new ListAgentsTool(deps.agentCalls, deps.commandCenters),
    new TeamNoteTool(deps.teamNotes),
    new TeamNotesTool(deps.teamNotes),
    new RecordOutcomeTool(deps.runOutcomes),
    new MoveStageTool(deps.stages, deps.calls),
    new MilestoneTool(deps.milestones),
    new GoalsTool(
      deps.goals,
      deps.goalWriters,
      deps.goalChecks,
      deps.goalCommands,
      deps.goalEvidence,
    ),
    new AnswerReviewCommentTool(deps.reviewComments),
    new FlagIssueTool(deps.flags),
    new AskUserQuestionTool(deps.questions, deps.questionPages),
    ...(deps.outsideReplies === undefined
      ? []
      : [new PostReplyTool(deps.outsideReplies)]),
    new ShowChartTool(deps.charts),
    new ShowMetricsTool(deps.metrics),
    new ShowComparisonTool(deps.comparisons),
    new ShowGalleryTool(deps.galleries, deps.galleryImages),
    new ShowUiTool(deps.surfaces),
    new ShowArtifactTool(
      deps.artifacts,
      deps.shares,
      deps.artifactPreviews,
      deps.attachments,
      deps.home,
    ),
    new ArtifactAnswersTool(deps.artifacts, deps.artifactAnswers),
    ...createBrowserTools(deps.browser, deps.attachments),
    new ProposePlanTool(deps.plans),
    new PublishActionTool(deps.actions),
    new RemoveActionTool(deps.actions),
    new MonitorTool(deps.monitors),
    new StopMonitorTool(deps.monitors),
    new ListMonitorsTool(deps.monitors),
    new BoardTools(deps.board),
    new AttachTaskTool(deps.taskLinks),
    new DetachTaskTool(deps.taskLinks),
    ...(deps.epics === undefined
      ? []
      : [new PlanEpicTool(deps.epics), new ReportEpicCheckTool(deps.epics)]),
    new SearchChatsTool(deps.history),
    new ReadChatContextTool(deps.history),
    new ListThreadsTool(deps.threadDelivery, deps, deps.home),
    new MessageThreadTool(deps.threadDelivery, deps),
    new TellThreadsTool(deps.commandCenters, deps.commandCenterOps),
    new NoteThreadTool(deps.commandCenters, deps.commandCenterOps),
    new StartThreadTool(deps.commandCenters, deps.commandCenterOps),
    new ArchiveThreadsTool(deps.commandCenters, deps.commandCenterOps),
    new RestoreThreadsTool(deps.commandCenters, deps.commandCenterOps),
    new ReadCommandCenterTool(deps.commandCenters, deps.commandCenterOps),
    new AddTodoTool(deps.commandCenters, deps.commandCenterOps),
    new CloseTodoTool(deps.commandCenters, deps.commandCenterOps),
    new AnswerQuestionTool(deps.commandCenters, deps.commandCenterOps),
    new PluginItemTool(deps.commandCenters, deps.pluginItems),
    new MemorySearchTool(deps.memory),
    new MemoryReadTool(deps.memory),
    new MemorySaveTool(deps.memory),
    new MemoryForgetTool(deps.memory),
    new MemoryFeedbackTool(deps.memory),
    new KnowledgeSearchTool(deps.knowledge, deps),
    new KnowledgeReadTool(deps.knowledge, deps),
    new KnowledgeSaveTool(deps.knowledge, deps, deps.knowledgeItems),
    ...(deps.resourceCards === undefined || deps.resources === undefined
      ? []
      : [
          new KnowledgeManageTool(
            deps.resourceCards,
            deps.resources,
            deps.knowledge,
            deps,
          ),
        ]),
    new ReadTeamsTool(
      deps.teamGate,
      deps.teamStore,
      deps.teamOverlays,
      deps.teamProposals,
    ),
    new ProposeTeamTool(
      deps.teamGate,
      deps.teamBuilders,
      deps.projectChats,
      deps.analysis,
      deps.teamProposals,
    ),
    new RunTeamTool(
      deps.teamGate,
      deps.teamProposals,
      deps.chatTeams,
      deps.agentStarts,
    ),
    new ListSchedulesTool(deps.teamGate, deps.scheduleProposals),
    new ProposeScheduleTool(deps.teamGate, deps.scheduleProposals),
    new ReadAnalyzedThreadTool(
      deps.analysis,
      deps.threads,
      deps.teamChanges,
      deps.teamHistory,
      deps.systemHistory,
      deps.teamText,
    ),
    new ReportRecommendationsTool(
      deps.analysis,
      deps.memory,
      deps.teamHistory,
      deps.knowledge,
      deps.teamText,
    ),
    new MarkRecommendationsTool(deps.analysis),
    new ProposeLessonsTool(deps.analysis, deps.lessons),
    new CheckLessonsTool(deps.analysis, deps.lessonChecks),
    new SaveTeamChangeTool(
      deps.analysis,
      deps.teamBuilders,
      deps.threads,
      deps.teamChanges,
    ),
    new SaveProjectInstructionsTool(
      deps.analysis,
      deps.projectChats,
      deps.projectInstructions,
      deps.projectInstructionCards,
    ),
    new SavePluginTool(deps.pluginCards, deps.pluginProposals),
    new ReadPluginTool(deps.pluginCards, deps.pluginProposals),
    ...resourceTools(deps),
    ...mcpServerTools(deps),
    new NotifyUserTool(deps.notices),
  ];
}

/**
 * Geniro's MCP server tools: the read and the check for every member, the
 * four writes behind their cards where a card can be raised.
 */
function mcpServerTools(deps: McpToolDeps): McpTool[] {
  const { mcpServers, resourceCards: cards, resources } = deps;
  if (mcpServers === undefined) {
    return [];
  }
  return [
    new ReadMcpServersTool(mcpServers),
    new CheckMcpServerTool(mcpServers),
    ...(cards === undefined || resources === undefined
      ? []
      : [
          new SaveMcpServerTool(cards, resources),
          new SwitchMcpServerTool(cards, resources),
          new DeleteMcpServerTool(cards, resources),
          new MoveMcpServersTool(cards, resources),
        ]),
  ];
}

/** The resource tools, each behind its card; none without their broker and adapters. */
function resourceTools(deps: McpToolDeps): McpTool[] {
  const { resourceCards: cards, resources } = deps;
  if (cards === undefined || resources === undefined) {
    return [];
  }
  return [
    new SaveProjectTool(cards, resources),
    new DeleteProjectTool(cards, resources),
    new SaveLabelInstructionsTool(cards, resources),
    new DeleteLabelInstructionsTool(cards, resources),
    new SaveGroupTool(cards, resources),
    new DeleteGroupTool(cards, resources),
    new SaveAgentTool(cards, resources),
    new DeleteTeamTool(cards, resources),
    new ImportTeamTool(cards, resources),
    new ExportTeamTool(cards, resources),
    new DeletePluginTool(cards, resources),
    ...(deps.appSettings === undefined
      ? []
      : [new ReadSettingsTool(cards, deps.appSettings)]),
    new SaveSettingsTool(cards, resources),
  ];
}
