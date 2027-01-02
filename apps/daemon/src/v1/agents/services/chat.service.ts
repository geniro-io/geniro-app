import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { CallTokenRegistry } from '../../../auth/call-token.registry';
import { RUNTIME_TOKEN, type RuntimeInfo } from '../../../auth/runtime';
import {
  continuesUnattended,
  type InterruptCause,
  interruptCauseClause,
} from '../../../utils/stop-cause';
import { untilAborted, WaitAbortedError } from '../../../utils/until-aborted';
import type { BrowserOp } from '../../browser/browser.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { MemoryService } from '../../memory/services/memory.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { placedFacts } from '../../projects/utils/placed-facts';
import { Run } from '../../runs/entity/run.entity';
import {
  type AgentKind,
  type AnalysisPurpose,
  isTerminalRunStatus,
  type ItemKind,
  type RunStatus,
  type TaskRunPlace,
} from '../../runs/runs.types';
import { isUnattendedApproval } from '../../teams/utils/unattended';
import {
  type AgentEvent,
  type AgentMcpServer,
  type AgentModelParameter,
  type AgentSession,
  type AgentUsage,
  type ApprovalOption,
  NO_LIVE_STREAM,
  type SessionCloseCause,
  type TurnAutoCompact,
} from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import {
  type AgentStartHold,
  type AnalysedRun,
  type AnalysedTeam,
  type AnalysisTurn,
  ARCHIVED_CARD_NOT_CLOSED,
  type AttachmentDataWire,
  type BrowserHostCardInput,
  BUILDER_CHAT_ANALYSED_RUNS,
  CARD_VERDICT_ROW,
  type CardClose,
  type CardCloser,
  type ChangeChatSummary,
  CHAT_DEFAULT_APPROVAL,
  type ChatApprovalMode,
  type ChatListScope,
  type CommandCenterSource,
  type CommandCenterTurn,
  type DeferredCard,
  type DeferredCardResponder,
  type FollowUpBackgroundWork,
  type HistoryWindow,
  HOST_BROWSER_HOST_CARD,
  HOST_PLAN_TOOL,
  HOST_PLUGIN_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_PROPOSE_SCHEDULE_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_QUESTION_TOOL,
  type HostArtifact,
  type HostArtifactOutcome,
  type HostChart,
  type HostChartOutcome,
  type HostComparison,
  type HostComparisonOutcome,
  type HostGallery,
  type HostGalleryOutcome,
  type HostMetrics,
  type HostMetricsOutcome,
  type HostPlan,
  type HostPlanOutcome,
  type HostPluginOutcome,
  type HostPluginProposal,
  type HostProjectInstructions,
  type HostProjectInstructionsOutcome,
  type HostQuestion,
  type HostQuestionOutcome,
  type HostResourceCard,
  type HostResourceOutcome,
  type HostRowWire,
  type ItemWire,
  type McpTurnLoadout,
  type PressTrace,
  type ProjectChatSource,
  type PromotionBlocker,
  type RecommendationApply,
  type RestartContinuationCommand,
  type ReviewPayload,
  type RowOrigin,
  type RunAwaiting,
  type RunGroupColor,
  type RunHoldUnit,
  type RunListPage,
  type RunNotesWire,
  type RunPreview,
  type RunReadWire,
  type RunSeenWire,
  type RunWire,
  SEND_WITHDRAWN,
  type SendExtras,
  type SendMessageImage,
  SINGLE_AGENT_NODE,
  type SystemRecommendationApply,
  type TeamProposalOutcome,
  type TeamRunFacts,
  type TerminalWait,
  type UnanswerableWire,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import { WallTurnDao } from '../dao/wall-turn.dao';
import {
  type AgentOptionsSnapshot,
  readAgentOptions,
  writeAgentOptions,
} from '../utils/agent-options';
import {
  analysisTurnOf,
  isAnalysisRun,
  isHiddenLessonsPurpose,
  runsReadOnly,
  teamAnalysisTurn,
  writeAnalysedRuns,
} from '../utils/analysed-runs';
import {
  deliverApprovalAnswer,
  isUserQuestion,
} from '../utils/approval-answer';
import { archivedCutoff } from '../utils/archived-cutoff';
import { askedBackFields, type AsksAgainWith } from '../utils/asked-back';
import {
  AUTO_COMPACT_COMMAND,
  autoCompactDue,
  autoCompactNotice,
} from '../utils/auto-compact';
import { BackgroundWorkCounts } from '../utils/background-work-counts';
import {
  CALL_RECORDS,
  callConversation,
  readCallSeed,
} from '../utils/call-seed';
import {
  abandonedCompactionNotice,
  CarriedCompactionRows,
  withCompactionTurnMark,
} from '../utils/carried-compaction-rows';
import { withCarriedContext } from '../utils/carried-context';
import { readAgentStarts } from '../utils/chat-team';
import { codeAccountEnv } from '../utils/code-account-env';
import { quotedCommand } from '../utils/command-text';
import { CompactionRows } from '../utils/compaction-rows';
import { mapInSlices } from '../utils/event-loop-slices';
import {
  COMPACTING_ACTIVITY,
  endsOffTurnStretch,
  mapEventToItem,
  offTurnActivity,
  restatesRunAsWorking,
  terminalStatus,
} from '../utils/event-to-item';
import {
  assertNothingWithheld,
  type FailedTurn,
  failedTurn,
  withheldMark,
} from '../utils/failed-turn';
import { firstTurnWindow } from '../utils/first-turn-window';
import { refusedFolderAt } from '../utils/folder-trust';
import { subagentsWouldBeCancelled } from '../utils/follow-up-background-work';
import { joinsRunningTurn } from '../utils/follow-up-joins';
import { isHostActionCall } from '../utils/host-action';
import { isHostAboutCallsCall } from '../utils/host-agent-calls';
import {
  isHostAnalysisReadCall,
  isHostLessonsCall,
  isHostRecommendationsCall,
} from '../utils/host-analysis';
import {
  isHostArtifactAnswersCall,
  isHostArtifactCall,
} from '../utils/host-artifact';
import { isHostBoardCall } from '../utils/host-board';
import { isHostBrowserCall } from '../utils/host-browser';
import { isHostChartCall } from '../utils/host-chart';
import {
  isCommandCenterChat,
  isHostCommandCenterCall,
  speaksForUser,
  startGroupsOf,
} from '../utils/host-command-center';
import { isHostComparisonCall } from '../utils/host-comparison';
import { hostEndpointPath } from '../utils/host-endpoint';
import { isHostEpicCall } from '../utils/host-epic';
import { isHostExecuteCall } from '../utils/host-execute';
import { isHostFlagIssueCall } from '../utils/host-flag-issue';
import { hostGalleryDownloads, isHostGalleryCall } from '../utils/host-gallery';
import { isHostKnowledgeCall } from '../utils/host-knowledge';
import { isHostMcpServersCall } from '../utils/host-mcp-servers';
import { isHostMemoryCall } from '../utils/host-memory';
import { isHostMetricsCall } from '../utils/host-metrics';
import { isHostMilestoneCall } from '../utils/host-milestone';
import { isHostNotifyCall } from '../utils/host-notify';
import { hostPlanResultText, isHostPlanCall } from '../utils/host-plan';
import {
  hostPluginResultText,
  isHostPluginCall,
  pluginCardInput,
  pluginCardKey,
  pluginVerdict,
} from '../utils/host-plugin';
import {
  hostProjectInstructionsResultText,
  isHostProjectInstructionsCall,
  projectInstructionsCardInput,
  projectInstructionsCardKey,
  projectInstructionsVerdict,
} from '../utils/host-project-instructions';
import {
  deferredAnswerMessage,
  HOST_MCP_SERVER_NAME,
  hostCardQuestions,
  hostQuestionCardInput,
  isHostQuestionCall,
  repeatedQuestionRow,
} from '../utils/host-question';
import {
  hostResourceResultText,
  isHostResourceCall,
  resourceCardKey,
  resourceVerdict,
} from '../utils/host-resource-card';
import { isHostAnswerReviewCommentCall } from '../utils/host-review-comments';
import { isHostRunRecordCall } from '../utils/host-run-records';
import { isHostScheduleCall } from '../utils/host-schedules';
import { isHostTaskLinkCall } from '../utils/host-task-link';
import {
  isHostBuilderTeamCall,
  isHostLibraryReadCall,
  isHostTeamProposalCall,
  standingProposalCardId,
} from '../utils/host-teams';
import { threadCardFields } from '../utils/host-thread-message';
import { hostUiDownloads, isHostUiCall } from '../utils/host-ui';
import { interruptedSpendPayload } from '../utils/interrupted-spend';
import { itemToWire } from '../utils/item-wire';
import {
  literalAnswer,
  literalMark,
  type SentWords,
} from '../utils/literal-answer';
import { endsReasoningStretch, isLiveWordsEvent } from '../utils/live-words';
import {
  mcpAllowListOf,
  unreachableConnectorsNotice,
} from '../utils/mcp-allow-list';
import {
  gatewayNotesRow,
  gatewaySameServerPrompt,
  gatewayTurnServers,
} from '../utils/mcp-gateway';
import { resendContent } from '../utils/message-to-resend';
import {
  readModelParameters,
  sanitizeModelParameters,
  writeModelParameters,
} from '../utils/model-parameters';
import { offersMonitorTools } from '../utils/monitor-offer';
import { wakesOnMonitorProgress } from '../utils/monitor-text';
import {
  delegateCloseEvent,
  openDelegateIds,
  ownerFields,
  processEndedCloseEvent,
  strandedDelegates,
} from '../utils/open-delegates';
import { OpenExecuteCalls } from '../utils/open-execute-calls';
import {
  isShutdownClose,
  launchingCallOf,
  shellCloseEvent,
  shellCommandOf,
  type ShellRow,
  shellsStoppedByShutdown,
  type StrandedShell,
  strandedShells,
} from '../utils/open-shells';
import {
  pendingCardRequestIds,
  type PendingCardSnapshot,
  type PendingQuestionSnapshot,
  QUESTION_ALREADY_STANDING,
  readPendingCards,
  serializePendingCards,
} from '../utils/pending-question';
import { persistItemAndEmit, runToWire } from '../utils/persist-item';
import { isProjectChat } from '../utils/project-chat';
import { showsPromptTaken } from '../utils/prompt-taken';
import { reopenableSession } from '../utils/reopenable-session';
import { resolveValidConfigDir } from '../utils/resolve-config-dir';
import { resolveValidCwd } from '../utils/resolve-cwd';
import { originFields } from '../utils/row-origin';
import {
  followedAgentCopy,
  readRunAgentCopy,
  type RunAgentCopy,
  writeRunAgentCopy,
} from '../utils/run-agent-copy';
import { messagesArrived } from '../utils/run-arrivals';
import {
  awaitsAnswer,
  commandNeedsIdle,
  runBusy,
  waitsForTerminal,
} from '../utils/run-busy';
import { assertChatRun } from '../utils/run-kind';
import {
  mergeRestartContinuations,
  readRestartContinuation,
  restartContinuationColumn,
} from '../utils/run-restart-continuation';
import { teamRunSnapshots } from '../utils/run-snapshots';
import { type RunStatusAnnounce, writeRunStatus } from '../utils/run-status';
import { callSessionKey, nodeSessionKey } from '../utils/session-keys';
import {
  isSlashCommand,
  shutdownStoppedNote,
} from '../utils/session-replacement-notes';
import { createSessionIdSaver } from '../utils/session-saver';
import {
  type AskedQuestions,
  askThroughStanding,
  hostQuestionOutcomeOf,
  sameQuestions,
  StandingQuestions,
  TURN_ENDED_UNANSWERED,
} from '../utils/standing-questions';
import { DATED_BY_STOP, lastSignOfWork } from '../utils/stop-dated-row';
import { withoutBreakdown } from '../utils/stored-reading';
import { memberQuestionIds } from '../utils/team-member-questions';
import {
  teamProjectCardId,
  teamProjectCardTool,
} from '../utils/team-project-card';
import { readTerminalWaits } from '../utils/terminal-waits';
import {
  threadMessageReturnedRow,
  threadMessagesPrompt,
  threadMessagesRow,
} from '../utils/thread-message-text';
import { toolActivityLabel } from '../utils/tool-activity-label';
import { isGeniroWritten, newestTyped, retypedAt } from '../utils/typed-words';
import {
  ANSWERABILITY_KINDS,
  unanswerablePayload,
  unansweredRequests,
} from '../utils/unanswerable';
import {
  messageGivenAgain,
  type UntakenMessage,
  untakenMessage,
} from '../utils/untaken-message';
import { cliTurnDurationMs, endsCliTimedTurn } from '../utils/wall-worked';
import { refuseWithheldCommand } from '../utils/withheld-commands';
import { AccountSignIns, awaitsSignIn } from './account-sign-ins.service';
import { ActionBroker } from './action.broker';
import { ActionPublishService } from './action-publish.service';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import { AgentMcpService } from './agent-mcp.service';
import { AgentOptionsService } from './agent-options.service';
import { AgentSessionRegistry } from './agent-session.registry';
import { AnalysisBroker } from './analysis.broker';
import { AnalysisReportsService } from './analysis-reports.service';
import { AnswerOutbox } from './answer-outbox.service';
import { ApprovalRegistry, type PendingApproval } from './approval-registry';
import { ArtifactBroker } from './artifact.broker';
import {
  ArtifactStoreService,
  hostArtifactRowOf,
  publishedOutcomeOf,
} from './artifact-store.service';
import { AttachmentStoreService } from './attachment-store.service';
import {
  BROWSER_SESSION_OPTION,
  BROWSER_SESSION_VERDICT_OPTION,
  BrowserBroker,
  type BrowserSink,
} from './browser.broker';
import { ChartBroker } from './chart.broker';
import { ChatGrants } from './chat-grants';
import { CliSessionsService } from './cli-sessions.service';
import { CodeAccountService } from './code-account.service';
import {
  CodeModeBroker,
  type CodeModeCallerPolicy,
  type CodeModeSink,
} from './code-mode.broker';
import { CommandCenterBroker } from './command-center.broker';
import {
  chatWakeOwner,
  CommandEndWakeService,
  memberWakeOwner,
} from './command-end-wake.service';
import { ComparisonBroker } from './comparison.broker';
import { ConfigDirPinService } from './config-dir-pin.service';
import { EffortsService } from './efforts.service';
import { FlagBroker } from './flag.broker';
import { GalleryBroker } from './gallery.broker';
import { GeniroToolsModeService } from './geniro-tools-mode.service';
import { GoalCardsService } from './goal-cards.service';
import { GoalCheckService } from './goal-check.service';
import { GoalsService } from './goals.service';
import { HeldWorkService } from './held-work.service';
import { HostCallWaits } from './host-call-waits';
import { failedInside, type HostSinkUnavailable } from './host-sink.broker';
import { HostWakeBus, lateResultRow, lateResultWake } from './host-wake.bus';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';
import { McpGatewayDirectory } from './mcp-gateway-directory';
import { McpHarvestStore } from './mcp-harvest.store';
import { MessageSendService } from './message-send.service';
import { MetricsBroker } from './metrics.broker';
import { MilestoneBroker } from './milestone.broker';
import { ModelParametersService } from './model-parameters.service';
import { MonitorBroker, type MonitorSink } from './monitor.broker';
import { MonitorRegistry } from './monitor.registry';
import { MonitorStopNotes } from './monitor-stop-notes.service';
import { NotifyBroker } from './notify.broker';
import { PartialStreamService } from './partial-stream.service';
import { PlanBroker } from './plan.broker';
import { PluginProposalBroker } from './plugin-proposal.broker';
import { ProcessRegistry } from './process-registry';
import { ProfileIdentityService } from './profile-identity.service';
import { ProjectChatBroker } from './project-chat.broker';
import { ProjectInstructionsBroker } from './project-instructions.broker';
import { ProjectInstructionsChangeService } from './project-instructions-change.service';
import { PullRequestCaptureService } from './pull-request-capture.service';
import { PullRequestNewsService } from './pull-request-news.service';
import { QuestionAttachmentsService } from './question-attachments.service';
import { ResourceCardBroker } from './resource-card.broker';
import { ResourceCardService } from './resource-card.service';
import { RunContextRegistry } from './run-context.registry';
import { RunGroupsService } from './run-groups.service';
import { RunHoldRegistry } from './run-hold.registry';
import { RunOutcomeBroker } from './run-outcome.broker';
import { RunTeardownService } from './run-teardown.service';
import { RunWriteQueue } from './run-write.queue';
import { ScriptWaits } from './script-waits.registry';
import { SkillHarvestStore } from './skill-harvest.store';
import { SurfaceBroker, type SurfaceDrawer } from './surface.broker';
import { SurfaceService } from './surface.service';
import { TeamBuilderBroker } from './team-builder.broker';
import { TeamProposalBroker } from './team-proposal.broker';
import {
  TerminalConversations,
  WAITS_FOR_TERMINAL,
} from './terminal-conversations.service';
import { ThreadAnswerService } from './thread-answer.service';
import { ThreadInboxService } from './thread-inbox.service';
import { TurnFolderService } from './turn-folder.service';
import {
  ASKED_AFTER_STOP,
  type HostQuestionAsker,
  UserQuestionBroker,
} from './user-question.broker';
import { WallWorkService } from './wall-work.service';
import { WriteFailureNotices } from './write-failure.notices';

function changeChatSummaryOf(run: Run): ChangeChatSummary {
  return {
    runId: run.id,
    title: run.title,
    status: run.status,
    createdAt: run.createdAt.toISOString(),
    archivedAt: run.archivedAt?.toISOString() ?? null,
    agentKind: run.agentKind,
    model: run.model,
  };
}

/**
 * Of the chats about one team or project, the one its page follows: the one at
 * work, else the last used, since an earlier chat can be continued.
 */
function followedOf(runs: readonly Run[]): Run | undefined {
  const working = runs.filter((run) => run.status === 'running');
  return (working.length > 0 ? working : runs).reduce<Run | undefined>(
    (last, run) =>
      last === undefined || run.updatedAt > last.updatedAt ? run : last,
    undefined,
  );
}

/** A deferred card another module raised — one that stands across turns. */
/** The sentence under the badge while a turn is held for `count` units. */
/** Notes as the row holds them: null for blank ones. */
function storedNotesOf(text: string): string | null {
  return text.trim() === '' ? null : text;
}

function heldActivity(count: number, unit?: 'command'): string | null {
  if (count === 0) {
    return null;
  }
  const noun = unit === 'command' ? 'background command' : 'sub-agent';
  return `waiting on ${count} ${noun}${count === 1 ? '' : 's'}`;
}

function isStandingCard(entry: PendingApproval): boolean {
  return entry.standing === true;
}

function noSessionToCarryOn(): ConflictException {
  return new ConflictException(
    'RUN_NOT_RESUMABLE',
    'this chat has no agent session to carry on from — send a message to start one',
  );
}

function parsePayload(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * How long one row from a DELEGATE keeps a settled run reading `running` — see
 * {@link ChatService.leaseOnDelegateRow}.
 *
 * A lease and not a latch, because a delegate has no terminal event of its own
 * to take the badge down with: its launching `Task` call returned long ago, and
 * a delegate that simply stops has nothing left to say. So the claim expires
 * unless the delegate renews it by producing another row.
 *
 * The window is a bet in BOTH directions and the length is where the two costs
 * balance. Too short and a delegate parked in one slow tool call (a test suite,
 * a long grep) drops the badge back to `completed` while it is demonstrably
 * mid-work — the defect this exists to remove. Too long and a delegate that has
 * genuinely finished leaves `still working` on screen for the rest of the
 * window, which is the same complaint arriving from the other side ("the
 * agent seems to have finished working, but its status didn't change"). Five
 * minutes bridges every delegate tool call observed here while bounding the
 * wrong-direction claim to something a user can outwait; it is deliberately
 * far short of the 30-minute silence deadline `spawn-cli` gives a turn,
 * because that deadline decides whether to ABANDON work and this one only
 * decides a word.
 *
 * The happy path never reaches it: a delegate that reports back makes the CLI
 * open a continuation turn of its own, and that turn's own `result` settles the
 * run through {@link ChatService.restatusAfterOffTurnEvent}.
 */
const DELEGATE_ROW_LEASE_MS = 5 * 60 * 1000;
/** The newest host turn prompts kept, so Retry can send a failed one again. */
const HELD_HOST_PROMPTS = 64;
const STOPPED_BEFORE_LAUNCH = 'the chat was stopped before the agent started';

/** What a turn that waits for a terminal has to give after a restart, or null for one that sends nothing or hides a value. */
function terminalWaitOf(
  opening: ItemWire,
  text: string,
  options: {
    resumeOnly?: boolean;
    hostRow?: HostRowWire;
    storedText?: string;
    terminalWait?: TerminalWait;
  },
): TerminalWait | null {
  const { seq } = opening;
  if (options.terminalWait !== undefined) {
    return { ...options.terminalWait, openerSeq: seq };
  }
  if (options.resumeOnly === true) {
    return null;
  }
  if (options.hostRow === undefined) {
    return { openerSeq: seq, prompt: null, messageSeqs: [seq] };
  }
  return options.storedText === undefined
    ? { openerSeq: seq, prompt: text, messageSeqs: [] }
    : null;
}

/** The user's own message such a turn opens with, by its row's id; null for Geniro's word. */
function waitingMessageOf(
  opening: ItemWire,
  {
    resumeOnly,
    hostRow,
    terminalWait,
    messageId,
  }: {
    resumeOnly?: boolean;
    hostRow?: HostRowWire;
    terminalWait?: TerminalWait;
    messageId?: string;
  },
): string | null {
  if (terminalWait !== undefined) {
    return messageId ?? null;
  }
  return resumeOnly === true || hostRow !== undefined ? null : opening.id;
}

/** What `ChatService.toRunWire` reads for one run beyond its row. */
interface RunWireRead {
  preview: RunPreview | null;
  /** The chat's wall-measured worked time (`WallTurnDao.chatSums`). */
  wallMs: number | null;
  /** The name of the run's project while it exists. */
  projectName: string | null;
  /** Whether the chat holds a CLI session its next turn resumes. */
  sessionStarted: boolean;
}

/** What a card's press tells the agent as the run's next message. */
interface CardReply {
  text: string;
  /** The cards it answers; none for an owned card's verdict. */
  answers: readonly string[];
  /** The owned cards whose verdicts it tells. */
  verdicts?: readonly string[];
  /** Several replies in one message, which no single card shows. */
  joined?: true;
  /** When the user typed it on the card: a note that goes out as their own message. */
  typedAt?: string;
  /** Called once the agent has it, or nothing will send it any more. */
  settled?: () => void;
}

function joinReplies(replies: readonly CardReply[]): CardReply {
  const [only] = replies;
  if (only !== undefined && replies.length === 1) {
    return only;
  }
  const typedAt = replies.find((reply) => reply.typedAt !== undefined)?.typedAt;
  return {
    text: replies.map((reply) => reply.text).join('\n\n'),
    answers: replies.flatMap((reply) => reply.answers),
    verdicts: replies.flatMap((reply) => reply.verdicts ?? []),
    joined: true,
    ...(typedAt === undefined ? {} : { typedAt }),
    settled: () => {
      for (const reply of replies) {
        reply.settled?.();
      }
    },
  };
}

/** What identifies a deferred plan, so an identical re-ask adopts the card. */
function deferredPlanKey(plan: HostPlan): string {
  return `plan:${JSON.stringify({ title: plan.title, steps: plan.steps })}`;
}

/** The registry input, spelled the way the card row is. */
function deferredCardInput(snapshot: PendingCardSnapshot): unknown {
  switch (snapshot.kind) {
    case 'question':
      return hostQuestionCardInput(snapshot.title, snapshot.questions);
    case 'plan':
      return { title: snapshot.title, steps: snapshot.steps };
    case 'project':
      return projectInstructionsCardInput(snapshot.change);
    case 'plugin':
      return pluginCardInput(snapshot.proposal);
    case 'resource':
      return snapshot.card.input;
  }
}

/** The host tool that raised a deferred card. */
function deferredCardTool(snapshot: PendingCardSnapshot): string {
  switch (snapshot.kind) {
    case 'question':
      return HOST_QUESTION_TOOL;
    case 'plan':
      return HOST_PLAN_TOOL;
    case 'project':
      return HOST_PROJECT_INSTRUCTIONS_TOOL;
    case 'plugin':
      return HOST_PLUGIN_TOOL;
    case 'resource':
      return snapshot.card.toolName;
  }
}

/** Whether a standing card puts this very question to the user. */
function asksTheSame(
  standing: PendingCardSnapshot,
  asked: AskedQuestions,
): boolean {
  return standing.kind === 'question' && sameQuestions(standing, asked);
}

/** Whether `key` is the plan, project, plugin or resource card already standing. */
function adoptsStanding(standing: PendingCardSnapshot, key: string): boolean {
  switch (standing.kind) {
    case 'question':
      return false;
    case 'plan':
      return (
        deferredPlanKey({ title: standing.title, steps: standing.steps }) ===
        key
      );
    case 'project':
      return projectInstructionsCardKey(standing.change) === key;
    case 'plugin':
      return pluginCardKey(standing.proposal) === key;
    case 'resource':
      return resourceCardKey(standing.card) === key;
  }
}

/**
 * Whether a between-turn event starts new late work: a tool call of the main
 * thread, whose stretch the adapter ends with a `late_work_ended` of its own.
 * A delegate's call takes a lease instead.
 */
function startsLateWork(event: AgentEvent): boolean {
  return event.type === 'tool_call' && event.parentToolUseId === undefined;
}

/** What a chat's monitor tools know: whose a monitor is, and where it runs. */
function monitorSinkOf(runId: string, cwd: string): MonitorSink {
  return {
    ownerOf: (caller) => ({
      owner: {
        runId,
        memberId: SINGLE_AGENT_NODE,
        caller,
        conversationId: null,
        callId: null,
        target: 'chat',
      },
      cwd,
    }),
  };
}

/**
 * Orchestrates a single-agent chat: validates the run's cwd, drives the chosen
 * adapter, and applies **persist-then-emit** — every item is written (allocating
 * its monotonic seq) BEFORE it is published on the bus, so the durable
 * transcript is the source of truth and a reconnecting client can replay it. The
 * CLI session id is captured into `node_state` for `--resume`.
 */
@Injectable()
export class ChatService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(ChatService.name);

  /**
   * Set once the daemon has begun shutting down — and, which is the point,
   * BEFORE anything reaps a turn.
   *
   * Nest runs every `beforeApplicationShutdown` hook ahead of every
   * `onApplicationShutdown`, and the reaping happens in the second:
   * `ProcessRegistry` cancels each in-flight turn and `AgentSessionRegistry`
   * closes each kept process. Both reach the turn through the flag a Stop
   * sets, so it settles `turn_cancelled` exactly as though the user had
   * pressed Stop — and the database closes last, so that `cancelled` landed.
   * The task board then read quitting the app as the user stopping the card:
   * back to To do, and listed by the autopilot as "you stopped its last run",
   * so it was never picked up again.
   *
   * So a cancel landing after this is set, on a turn the user did not stop
   * (see {@link stopsRequested}), is an INTERRUPTION: nothing is written and
   * the run is left `running`, for the next boot's
   * {@link reconcileOrphanedRuns} to close as one — the same `interrupted`
   * row a SIGKILL has always left.
   */
  private shuttingDown = false;

  /**
   * Runs whose in-flight turn the USER asked to stop, until that turn's
   * terminal event is handled.
   *
   * The one fact that tells a Stop from the shutdown reap once
   * {@link shuttingDown} is set: both settle the turn `turn_cancelled`, and
   * neither the event nor its timing says who asked. Stopping an agent and
   * then quitting is an ordinary sequence, and the turn can take a few seconds
   * to settle after the press — that Stop is still the user's, and the
   * autopilot leaving the card alone is what it is for.
   */
  private readonly stopsRequested = new Set<string>();
  /** Fired by a Stop that finds its chat's turn still being prepared. */
  private readonly startStops = new Map<string, AbortController>();
  /** Chats whose running turn a card's answer started: the queue waits for its end. */
  private readonly answerTurns = new Set<string>();
  /** Prompts of turns geniro started, by `runId:openingSeq`; in memory only. */
  private readonly hostPrompts = new Map<string, string>();

  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
  }

  /**
   * Subscribe to the one signal that says no further event is coming from a
   * run's process — see {@link settleAfterSessionClosed}.
   *
   * In a lifecycle hook rather than the constructor so nothing is registered
   * against a half-built service, and so a spec that builds one by hand gets
   * the wiring by calling this rather than by reaching into a constructor
   * side effect.
   */
  onModuleInit(): void {
    this.sessions.onClosed((runId, interrupted, exited, cause) => {
      void this.settleAfterSessionClosed(runId, interrupted, exited, cause);
    });
    this.turnFolders?.onMoved((runId) => {
      void this.announceMovedRun(runId);
    });
  }

  /** Every client's copy of a run that moved to another folder. */
  private async announceMovedRun(runId: string): Promise<void> {
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      if (run === null) {
        return;
      }
      const previews = await this.wireReads([run], em);
      this.announceRefiled(this.toRunWire(run, previews.of(runId)));
    } catch (err) {
      this.logger.warn(
        `could not announce run ${runId}'s new folder: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Each in-flight turn's FINALIZER, keyed by run — not its handle.
   *
   * A turn's writes do not stop when its child exits: `handle.done` resolves,
   * and the finalizer chained onto it then drains the persist queue, sweeps
   * pending approvals and records the terminal item. Awaiting `handle.done`
   * would NOT wait for any of that — the finalizer is a continuation on the
   * same promise, so it merely runs first and suspends at its own first await,
   * letting the awaiting caller resume underneath it. `delete` therefore waits
   * on this, or the rows it destroys get rewritten a moment later.
   */
  private readonly finalizing = new Map<string, Promise<void>>();
  /** Until the ending of a run's latest turn stands on its row, which is well before {@link finalizing} is over. */
  private readonly endings = new Map<string, Promise<void>>();

  /**
   * Runs whose current turn is a geniro command (`/compact`), each mapped to a
   * token owned by that turn. A follow-up is refused rather than delivered into
   * one — see {@link sendMessage}. Cleared only by the turn that set it: the
   * registry frees the run before a finalizer finishes, so the next compaction
   * can claim the run while the previous one is still tidying up.
   */
  private readonly compactingRuns = new Map<string, symbol>();

  /**
   * The context each chat held when it was first measured after its last
   * compaction ('pending' until then). The auto-compact rule compacts again
   * only once the conversation has regrown past it — see `autoCompactDue`.
   *
   * Taken from the first READING that lands, in {@link rememberContext}, and
   * whether or not a threshold is set. It used to be taken at the next settle
   * the auto-compact check ran on, which measured what a whole turn had GROWN
   * to rather than what the compaction left, and never ran while the chat had
   * no threshold: REPORTED as auto-compact at 80% doing nothing on a thread at
   * 82%, where a manual `/compact` hours earlier had left the baseline pending
   * until the threshold was switched on, at 805k — so nothing fired below 905k.
   * In memory: after a restart the worst case is one extra compaction, which
   * re-establishes the baseline.
   */
  private readonly compactionBaselines = new Map<string, number | 'pending'>();

  /**
   * Runs whose delete is in progress.
   *
   * `finalizing` only covers a turn that reached `adapter.start()`. Between
   * `tryClaim` and `register` a turn is CLAIMED but has no finalizer yet, and
   * that window contains real awaits (the approval-mode probe, the
   * live-stream `--version` check). A delete landing there would wait for
   * nothing, destroy the rows, and let the turn register and finalize
   * afterwards — writing exactly the orphans the wait exists to prevent. So a
   * turn crossing that window checks here instead and gives up.
   */
  private readonly deleting = new Set<string>();

  /**
   * Runs whose ARCHIVE is in flight — the twin of {@link deleting}, and it
   * exists for the same window rather than for tidiness.
   *
   * Between `tryClaim` and `register` a turn is live and has no handle to
   * cancel, and that stretch contains real awaits. `archive()` promises the
   * user it stopped the turn first; without this, a turn crossing that window
   * registers behind the archive and runs on — with full tool access, on a run
   * the desk no longer shows.
   */
  private readonly archiving = new Set<string>();

  /**
   * What a card tells the agent, pressed while a turn ran, per run, sent when
   * it ends. An owned card's verdict is in memory only: its row and its write
   * are already durable. An answer is in {@link answerOutbox} as well.
   */
  private readonly heldReplies = new Map<string, CardReply[]>();
  /** Replies on their way into a turn, each with its run: a queued message waits behind them. */
  private readonly leavingReplies = new Map<CardReply, string>();
  /** Work an owned card's verdict waits to do until the chat's turn ends ({@link whenTurnEnds}). */
  private readonly heldActions = new Map<string, (() => Promise<void>)[]>();
  /** Told each time a chat's turn has ended — how held host turns are released. */
  private readonly turnSettledListeners = new Set<(runId: string) => void>();
  /** Told when the user stops a chat — how held host turns are dropped. */
  private readonly stopListeners = new Set<(runId: string) => void>();

  /**
   * The deferred question each run is putting on screen RIGHT NOW, with the
   * key it asks under and the outcome the agent will be told — the per-run
   * claim {@link askUserDeferred} takes before its first await. The durable
   * half (`Run.pendingQuestion`) cannot be the claim: it is written only after
   * the card, several awaits later.
   */
  private readonly deferredAsks = new Map<
    string,
    {
      key: string;
      outcome: Promise<
        | HostQuestionOutcome
        | HostPlanOutcome
        | HostProjectInstructionsOutcome
        | HostPluginOutcome
        | HostResourceOutcome
      >;
      stopped?: () => boolean;
    }
  >();

  /**
   * How a mid-turn approval change reaches the turn in flight, keyed by run.
   *
   * Set when a turn registers, dropped when it settles. Returns whether the
   * change was DELIVERED — an entry existing only means a turn is running, not
   * that it can be re-moded (a claude turn spawned under
   * `--dangerously-skip-permissions` has no permission dialogue to be told
   * through, and answers false).
   *
   * A function rather than the handle itself because two things must move
   * together: the CLI's own mode, and the `approvalMode` the turn's closure
   * reads at its auto-approve seam. Handing callers the handle would let them
   * move one without the other.
   */
  private readonly liveApproval = new Map<
    string,
    (mode: ChatApprovalMode) => boolean
  >();
  /**
   * The approval posture each run's KEPT PROCESS should be judged by right
   * now, including while no turn is running.
   *
   * Separate from the per-turn `approvalMode` because the two have genuinely
   * different lifetimes: a turn's copy dies with the turn, while the CLI
   * process lives on and can raise a permission request at any point in
   * between. Reading a turn-scoped copy there answered with whatever the LAST
   * turn was started under — so a user who ended a turn and then moved the chip
   * to `ask` still had the next between-turn tool call approved in their name,
   * with no card. `liveApproval` cannot cover that window by construction: it
   * is registered per turn and only consulted while one is in flight.
   *
   * Written on every turn start and by `updateSettings` whichever path it
   * takes; dropped when the run's session is torn down.
   */
  private readonly runPosture = new Map<string, ChatApprovalMode | undefined>();
  /** Per run: the `execute` calls its turn has open, oldest first — what a code-mode script's rows are filed under. */
  private readonly openExecuteCalls = new OpenExecuteCalls();
  /** Per run: the late script results that joined a running turn, by delivery id — each woken for again when its turn drops it. */
  private readonly joinedLateResults = new Map<
    string,
    Map<string, () => void>
  >();

  /**
   * Runs whose `running` badge was put there by an OFF-TURN row rather than by
   * a turn of ours — see {@link restatusAfterOffTurnEvent}.
   *
   * A set and not a boolean on the run row: this is a fact about who last wrote
   * the status in THIS process, which the row cannot carry (a restart has no
   * off-turn continuation to finish, and would read a stale flag as one).
   * Cleared when the continuation settles and whenever a real turn takes the
   * run over.
   */
  private readonly offTurnRuns = new Map<string, RunStatus>();
  /**
   * Each run's between-turn handlers still in flight. They run concurrently,
   * and `late_work_ended` carries no row, so it would otherwise settle the run
   * before the late result just ahead of it has written its row and restated
   * the badge; it waits for these instead.
   */
  private readonly offTurnInFlight = new Map<string, Set<Promise<void>>>();
  /**
   * How many between-turn calls that start late work each run has received,
   * counted on arrival. A `late_work_ended` waiting on {@link offTurnInFlight}
   * is dropped once one arrives after it: that call ends with an end of its
   * own, and settling then would put it under `completed`.
   */
  private readonly offTurnLateCalls = new Map<string, number>();
  /** Keep overlapping status writes in order, including Stop behind an off-turn write. */
  private readonly statusWrites = new Map<string, Promise<void>>();
  /**
   * A compaction the CLI finished BETWEEN turns, per run, until its row is
   * written — the off-turn twin of the in-turn `compactions`. Dropped again
   * the moment nothing is held, so a run leaves no entry behind.
   */
  private readonly offTurnCompactions = new Map<string, CompactionRows>();

  /**
   * Runs whose off-turn `running` is a LEASE on a delegate that is still
   * producing rows — see {@link leaseOnDelegateRow}.
   *
   * A subset of {@link offTurnRuns} rather than a parallel plane: the badge
   * belongs to the same off-turn continuation either way, so the CLI's own
   * continuation turn settles it exactly as it settles a main-thread one. What
   * this map adds is the only thing that one cannot carry — the expiry.
   *
   * The status to hand back lives on {@link offTurnRuns} for BOTH kinds, and
   * deliberately not here: an off-turn latch needs restoring on exactly the
   * same terms a lease does (see {@link settleAfterSessionClosed}), and a
   * second copy of that fact is how the two came to be restored differently.
   */
  private readonly delegateLeases = new Map<
    string,
    { timer: NodeJS.Timeout }
  >();

  /**
   * Runs whose lease is being TAKEN right now — claimed synchronously, before
   * the read that decides whether to take it.
   *
   * The map alone cannot express this. Off-turn events are dispatched
   * fire-and-forget, so two delegate rows parsed from one stdout chunk run
   * {@link leaseOnDelegateRow} concurrently: both find the map empty, both
   * `await` the run, and the second `set` overwrites the first entry —
   * orphaning a timer nothing can refresh or clear, which then hands the badge
   * back mid-work five minutes later however many rows kept arriving. Claiming
   * the key before the first `await` is what makes the second caller see the
   * lease that is on its way, the same single-flight discipline
   * `EffortsService`/`SkillsService` use for their reads.
   *
   * {@link clearDelegateLease} drops a claim as well as a lease, so a real turn
   * taking the badge over cancels one that has not landed yet — otherwise the
   * in-flight caller would install a lease over the top of it.
   *
   * A TOKEN per acquisition rather than a bare run id, because presence alone
   * cannot answer "is this still MY claim". A takeover between one caller's
   * read and its install drops that claim, and a later row may have claimed the
   * key again in the meantime — so the resuming caller has to compare identity,
   * or it reads the newcomer's claim as its own, installs over the turn that
   * just took the badge, and leaves `offTurnRuns` latched on a run a real turn
   * owns.
   */
  private readonly leaseClaims = new Map<string, symbol>();

  /**
   * The cards raised between turns, by run and card id, each with whether the
   * process that asked is still the run's: no turn sweeps them, so they end
   * with that process ({@link closeOrphanedCards}).
   */
  private readonly betweenTurnCards = new Map<
    string,
    Map<string, () => boolean>
  >();

  /**
   * Runs whose off-turn `running` flip is in flight — the same claim, for
   * {@link restatusAfterOffTurnSignal}.
   *
   * Separate from {@link leaseClaims} because the two decide different things:
   * a delegate's row takes a lease with an expiry, a main-thread delta takes
   * the latch that a terminal event ends. Sharing one set would let a delta in
   * flight swallow a delegate row's lease, leaving the latch on with nothing to
   * take it down.
   */
  private readonly offTurnSignalClaims = new Map<string, symbol>();

  /**
   * Runs whose off-turn ROW restate is in flight — the same token claim, for
   * {@link restatusAfterOffTurnEvent}. A later row takes the claim over, so of
   * two rows read close together only the last writes `running`; a terminal
   * event drops it, so a row read before the run settled writes nothing.
   */
  private readonly offTurnEventClaims = new Map<string, symbol>();

  /**
   * Per run, the delegates the CLI has told us are FINISHED — by launching
   * tool-call id, the same key their block is drawn under.
   *
   * The one fact that separates a delegate's trailing rows from a delegate that
   * is still working, and neither the row itself nor its timing can supply it:
   * both are `parentToolUseId` rows arriving after the turn settled. A delegate
   * the CLI brackets (`task_started` → `task_updated`) reports its own end, and
   * `spawn-cli` relays that as the `backgroundOpen: false` announcement that
   * closes the block; one it never brackets reports nothing, which is exactly
   * the case whose steps go on arriving under a `completed` badge. So a row
   * from a delegate named here restates nothing, and a row from one that is not
   * takes a lease — see {@link leaseOnDelegateRow}.
   */
  private readonly closedDelegates = new Map<string, Set<string>>();

  /**
   * Runs whose turn is HELD for background work, and by how many units.
   *
   * In memory and per run, exactly like the approval registry the `awaiting`
   * reading comes from, and on the run's WIRE row for exactly the same reason:
   * the hold begins with one broadcast and then lasts as long as the delegates
   * do. A window opened — or a chat revisited — after that broadcast has
   * nothing else to read it off, and would put the user's next message into a
   * queue that will not drain for minutes.
   */
  private readonly heldRuns = new Map<
    string,
    { open: number; unit: RunHoldUnit }
  >();
  /** Main-thread tool calls of the stretch the CLI is running by itself. */
  private readonly offTurnToolCalls = new Map<string, number>();

  /**
   * Runs holding DETACHED commands that have not reported back, by work id.
   *
   * The twin of {@link heldRuns} for the other thing that can outlive a turn,
   * and deliberately NOT folded into it: a shell does not HOLD the turn open —
   * that is the defect shells were carved out of `openWork` to fix (a thread
   * reading `working · waiting on 1 background task` over an agent that had
   * finished and was waiting for its user). This asserts nothing about the
   * turn; it is a DISPLAY fact, and the badge is the only thing that reads it.
   *
   * On the wire for the reason `heldRuns` is, and the reason it had to exist at
   * all: the renderer used to derive this from the OPEN thread's transcript,
   * which is knowable for one run and for no other — so a settled chat with a
   * `sleep` still out read `⌛ working` while it was selected and `✓ completed`
   * the instant it was not. REPORTED as "when i select thread - it bacame
   * working status, but when unselect - successs. So it's blinking". A fact
   * every row can read is the only thing that fixes that, and the daemon is
   * the only place that HAS it for every run at once.
   *
   * A SET of work ids rather than a counter: a CLI is free to report one unit's
   * end on both of its terminal channels (claude does — measured 7ms apart),
   * and a counter would go negative or latch on the double.
   */
  private readonly backgroundWork = new BackgroundWorkCounts((runId, patch) =>
    this.bus.publishRunStatus({ runId, status: null, ...patch }),
  );

  /**
   * Each chat's host tools that hold nothing of the turn, kept past it.
   *
   * The CLI outlives a turn and opens a continuation BY ITSELF when a background
   * command reports, with no turn of ours in flight. A tool that died with the
   * turn refused exactly there, where an agent reports what the command found
   * or starts the next wait. These write a row or a broadcast and park nothing,
   * as a team member's do between passes; a card that parks on the user still
   * dies with its turn, which is what sweeps it. The next turn's registration
   * replaces them, and a deleted run drops them.
   */
  private readonly keptHostTools = new Map<string, (() => void)[]>();

  private teamBrief:
    | ((slug: string, cwd: string, projectId: string | null) => Promise<string>)
    | null = null;

  private teamRunFacts: ((runId: string) => TeamRunFacts) | null = null;
  private cardCloser: CardCloser | null = null;
  private projectChatSource: ProjectChatSource | null = null;
  private commandCenterSource: CommandCenterSource | null = null;
  /** The account connectors each chat was last told its turns go without. */
  private readonly connectorWarnings = new Map<string, string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly messageSends: MessageSendService,
    private readonly nodeStateDao: NodeStateDao,
    /**
     * Which pull requests each listed run opened — read off its own transcript
     * and kept on the row (`PullRequestCaptureService`).
     *
     * On the LIST rather than on a route of its own, because the sidebar, the
     * panel and the composer shelf all draw from the run rows they already
     * hold: a separate route would be a second fetch per thread for a value the
     * list is about to send anyway.
     */
    private readonly pullRequests: PullRequestCaptureService,
    private readonly bus: AgentEventBus,
    /**
     * The newest context reading per run — what every status broadcast is
     * stamped from, so a client that is not in this run's room still learns it.
     */
    private readonly contexts: RunContextRegistry,
    private readonly registry: ProcessRegistry,
    private readonly sessions: AgentSessionRegistry,
    private readonly approvals: ApprovalRegistry,
    private readonly adapters: AgentAdapterRegistry,
    private readonly skillHarvest: SkillHarvestStore,
    private readonly mcpHarvest: McpHarvestStore,
    private readonly attachments: AttachmentStoreService,
    private readonly partials: PartialStreamService,
    private readonly teardown: RunTeardownService,
    private readonly efforts: EffortsService,
    private readonly seqs: ItemSeqAllocator,
    private readonly groups: RunGroupsService,
    private readonly cliSessions: CliSessionsService,
    private readonly configDirPins: ConfigDirPinService,
    private readonly userQuestions: UserQuestionBroker,
    private readonly charts: ChartBroker,
    private readonly plans: PlanBroker,
    private readonly metrics: MetricsBroker,
    private readonly comparisons: ComparisonBroker,
    private readonly galleries: GalleryBroker,
    private readonly artifacts: ArtifactBroker,
    private readonly actionSinks: ActionBroker,
    private readonly actionPublisher: ActionPublishService,
    private readonly teamProposals: TeamProposalBroker,
    private readonly artifactStore: ArtifactStoreService,
    private readonly notices: NotifyBroker,
    private readonly callTokens: CallTokenRegistry,
    private readonly calls: ItemCallIndexService,
    private readonly wallWork: WallWorkService,
    private readonly wallTurns: WallTurnDao,
    private readonly analyses: AnalysisBroker,
    private readonly analysisReports: AnalysisReportsService,
    private readonly teamBuilders: TeamBuilderBroker,
    private readonly runWrites: RunWriteQueue,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
    private readonly projectScope: ProjectScopeService,
    private readonly holds: RunHoldRegistry,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
    @Optional() private readonly agentMcp?: AgentMcpService,
    /** The `monitor` tool's commands, stopped with the thread. Optional for the positional specs. */
    @Optional() private readonly monitors?: MonitorRegistry,
    @Optional() private readonly monitorSinks?: MonitorBroker,
    /** `record_outcome`'s sink, installed per turn. Optional for the positional specs. */
    @Optional() private readonly runOutcomes?: RunOutcomeBroker,
    /** `save_project_instructions`' card and its Apply. Optional for the positional specs. */
    @Optional()
    private readonly projectInstructionCards?: ProjectInstructionsBroker,
    @Optional()
    private readonly projectInstructionWrites?: ProjectInstructionsChangeService,
    /** A project chat's standing to change its project, installed per turn. Optional for the positional specs. */
    @Optional() private readonly projectChats?: ProjectChatBroker,
    /** Messages from other threads, drained at a turn's start. Optional for the positional specs. */
    @Optional() private readonly threadInbox?: ThreadInboxService,
    /** The in-app browser's tools, installed per turn. Optional for the positional specs. */
    @Optional() private readonly browser?: BrowserBroker,
    /** Wakes for commands that end between turns. Optional for the positional specs. */
    @Optional() private readonly commandEndWakes?: CommandEndWakeService,
    /** The command center's manager turns, installed per turn. Optional for the positional specs. */
    @Optional() private readonly commandCenters?: CommandCenterBroker,
    /** Tells the thread when its events were not saved. Optional for the positional specs. */
    @Optional() private readonly writeFailures?: WriteFailureNotices,
    /** Where a turn starts once the run's folder is gone. Optional for the positional specs. */
    @Optional() private readonly turnFolders?: TurnFolderService,
    /** `flag_issue`'s sink, kept with the chat. Optional for the positional specs. */
    @Optional() private readonly flags?: FlagBroker,
    /** `milestone`'s sink, kept with `record_outcome`'s. Optional for the positional specs. */
    @Optional() private readonly milestones?: MilestoneBroker,
    /** Which model settings a CLI session fixes, for `updateSettings`. Optional for the positional specs. */
    @Optional()
    private readonly modelParameterListings?: ModelParametersService,
    /** `show_ui`'s sink, kept with the other render tools. Optional for the positional specs. */
    @Optional() private readonly surfaceSinks?: SurfaceBroker,
    @Optional() private readonly surfaces?: SurfaceService,
    /** `save_plugin`'s sink and the writer behind its Approve. Optional for the positional specs. */
    @Optional() private readonly pluginCards?: PluginProposalBroker,
    /** The pages a question card is about. Optional for the positional specs. */
    @Optional()
    private readonly questionAttachments?: QuestionAttachmentsService,
    @Optional() private readonly heldWork?: HeldWorkService,
    // Optional for the positional specs.
    @Optional() private readonly agentOptionsLive?: AgentOptionsService,
    /** The resource tools' sink and the writes behind their cards. Optional for the positional specs. */
    @Optional() private readonly resourceCards?: ResourceCardBroker,
    @Optional() private readonly resourceWrites?: ResourceCardService,
    /** `execute`'s sink. Optional for the positional specs. */
    @Optional() private readonly codeModeSinks?: CodeModeBroker,
    /** Code mode or the classic tools; absent (the positional specs) reads classic. */
    @Optional() private readonly geniroToolsMode?: GeniroToolsModeService,
    /** The registry servers a turn gets. Optional for the positional specs. */
    @Optional() private readonly mcpGateway?: McpGatewayDirectory,
    /** "Allow in this chat" for gateway calls. Optional for the positional specs. */
    @Optional() private readonly mcpGrants?: ChatGrants,
    /** Where a late script result wakes the agent. Optional for the positional specs. */
    @Optional() private readonly hostWakes?: HostWakeBus,
    /** Which runs are this profile's own; absent (the positional specs) owns every run. */
    @Optional() private readonly profiles?: ProfileIdentityService,
    /** Which accounts are known signed out. Optional for the positional specs. */
    @Optional() private readonly signIns?: AccountSignIns,
    /** What the chat answered, for its settle's words and whether it was news. */
    @Optional() private readonly threadAnswers?: ThreadAnswerService,
    /** Stopped monitors its agent was not told about. Optional for the positional specs. */
    @Optional() private readonly monitorStops?: MonitorStopNotes,
    /** Its handed-back script calls still running. Optional for the positional specs. */
    @Optional() private readonly scriptWaits?: ScriptWaits,
    /** The turn a call to geniro's tools keeps waiting. Optional for the positional specs. */
    @Optional() private readonly hostCallWaits?: HostCallWaits,
    /** The answers no agent has been handed yet. Optional for the positional specs. */
    @Optional() private readonly answerOutbox?: AnswerOutbox,
    /** The checks of the chat's goals and their cards. Optional for the positional specs. */
    @Optional() private readonly goalChecks?: GoalCheckService,
    @Optional() private readonly goalCards?: GoalCardsService,
    @Optional() private readonly goals?: GoalsService,
    /** News of the thread's pull requests, drained at a turn's start. Optional for the positional specs. */
    @Optional() private readonly pullRequestNews?: PullRequestNewsService,
    /** The GitHub account its project acts as. Optional for the positional specs. */
    @Optional() private readonly codeAccounts?: CodeAccountService,
    /** Whether the user has its conversation open in a terminal. Optional for the positional specs. */
    @Optional() private readonly terminals?: TerminalConversations,
  ) {
    // Here, not in `onModuleInit`: `main.ts` puts a last launch's cards up before the hooks run.
    this.goalCards?.useHost('chat', this);
  }

  /**
   * One attachment's bytes for the renderer, base64 in JSON — an `<img src>`
   * cannot carry the bearer token every daemon route demands, so the transcript
   * fetches through the generated client and builds a data URL.
   */
  readAttachment(runId: string, attachmentId: string): AttachmentDataWire {
    const { mediaType, bytes } = this.attachments.read(runId, attachmentId);
    return { id: attachmentId, mediaType, data: bytes.toString('base64') };
  }

  /**
   * Reconcile chat runs left `running` by a crash / SIGKILL / daemon restart
   * mid-turn. The in-process finalizer and the graceful-SIGTERM shutdown hook are
   * the only paths that flip a turn to a terminal status, and the UI's SIGKILL
   * escalation bypasses both — so a killed daemon leaves the run permanently
   * `running` with a dangling non-terminal transcript. On boot, any `running`
   * chat run with no live registry handle is closed: a synthetic terminal `error`
   * item so the transcript doesn't dangle, and the run is marked `failed`.
   *
   * Called from `main.ts` AFTER the schema sync and before listen, so no turn can
   * start on a run this is about to close.
   *
   * `cause` is why the previous daemon stopped, as the UI recorded it; the row
   * carries it so the task board can tell a stop it may continue from a crash it
   * must not (`TaskSettleService`).
   */
  async reconcileOrphanedRuns(
    cause: InterruptCause,
    detail: string | null = null,
    /** False on a stand: no chat continues by itself after any stop. */
    unattended = true,
    /** When the stopped daemon was last seen running (`PreviousStop.lastSeenAt`). */
    lastSeenAt: number | null = null,
  ): Promise<void> {
    try {
      const em = this.em.fork();
      const listed = await this.runDao.listRunningChats(em);
      // A run copied from another profile is left as it was copied.
      const stale = this.profiles
        ? await this.profiles.ownedOf(listed)
        : listed;
      const lastActivity = await this.itemDao.latestItemAtPerRun(
        stale.map((run) => run.id),
        em,
      );
      let reconciled = 0;
      for (const run of stale) {
        if (this.registry.has(run.id)) {
          continue; // an in-flight turn legitimately owns this run
        }
        const owed = readRestartContinuation(run.restartContinuation ?? null);
        // It had reached no agent: it goes on waiting ({@link giveTerminalWaits}).
        const waited = readTerminalWaits(run.terminalWaits ?? null).get(run.id);
        const waits =
          waited !== undefined && unattended && run.archivedAt === null;
        if (waited !== undefined && !waits) {
          await this.forgetTerminalWait(run.id, waited, em);
        }
        // A standing question card waits for the user's answer, which is what
        // continues that turn.
        const continues =
          unattended &&
          continuesUnattended(cause) &&
          run.archivedAt === null &&
          readPendingCards(run.pendingQuestion ?? null).length === 0;
        if (!waits && (!continues || owed === null)) {
          await this.persist(
            em,
            run.id,
            await this.seqs.reserve(run.id),
            'error',
            null,
            {
              message: `run interrupted — ${interruptCauseClause(cause, detail)} while this turn was running${continues ? ' — work continues' : ''}`,
              interrupted: true,
              interruptCause: cause,
              ...(detail !== null ? { interruptDetail: detail } : {}),
              ...(continues ? { continues: true } : {}),
              ...DATED_BY_STOP,
            },
            null,
            lastSignOfWork(lastActivity.get(run.id), lastSeenAt),
          );
          await this.catchUpWallWork(run.id);
        }
        // The kill took the in-memory registry with it, so no settle path ever
        // swept these — without this the cards come back looking answerable.
        // Not a card that outlives its turn by design — the standing question,
        // plan or project card, and the standing team proposal: each is put back
        // at boot from its column, and closing it here would leave a card
        // drawn expired that the registry still holds open.
        const standing = new Set(
          [
            ...readPendingCards(run.pendingQuestion ?? null).map(
              ({ requestId }) => requestId,
            ),
            standingProposalCardId(run.pendingTeamProposal ?? null),
            ...((await this.goals?.standingCardIds(run.id)) ?? []),
            ...(speaksForUser(run)
              ? ((await this.commandCenterSource?.standingCardIds(run.id)) ??
                [])
              : []),
          ].filter((id): id is string => typeof id === 'string'),
        );
        for (const request of unansweredRequests(
          await this.itemDao.rowsOfKinds(
            run.id,
            ANSWERABILITY_KINDS,
            undefined,
            em,
          ),
        ).filter((request) => !standing.has(request.payload.id))) {
          await this.persist(
            em,
            run.id,
            await this.seqs.reserve(run.id),
            'unanswerable',
            null,
            request.payload,
          );
        }
        if (waits) {
          continue;
        }
        if (continues) {
          await this.runDao.setRestartContinuation(
            run.id,
            restartContinuationColumn(
              mergeRestartContinuations(owed, {
                cause,
                held: false,
                turns: [{ memberId: SINGLE_AGENT_NODE }],
                calls: [],
                failedCalls: [],
                monitors: [],
                commands: [],
              }),
            ),
            em,
          );
          continue;
        }
        if (owed !== null) {
          await this.runDao.setRestartContinuation(run.id, null, em);
        }
        await this.setRunStatus(em, run.id, 'failed');
        reconciled += 1;
      }
      if (reconciled > 0) {
        this.logger.warn(
          `reconciled ${reconciled} orphaned running chat run(s) to failed on boot`,
        );
      }
    } catch (err) {
      // Best-effort cleanup — never block daemon boot (e.g. a fresh DB whose
      // schema sync hasn't created the tables yet has nothing to reconcile).
      this.logger.error(
        `boot reconcile of orphaned running runs failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Start again, once the daemon listens, every turn that waited for the user
   * to close a terminal as the daemon stopped, whatever stopped it: no agent
   * had read it, so it waits on as before. Resolves once each has its chat, so
   * nothing Geniro wakes a chat with goes ahead of it.
   */
  async giveTerminalWaits(): Promise<void> {
    try {
      const listed = await this.runDao.listChatsWithTerminalWait(
        this.em.fork(),
      );
      const own = this.profiles ? await this.profiles.ownedOf(listed) : listed;
      await Promise.all(own.map((run) => this.giveTerminalWait(run)));
    } catch (err) {
      this.logger.error(
        `could not start the turns that waited for a terminal: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async giveTerminalWait(run: Run): Promise<void> {
    const em = this.em.fork();
    const wait = readTerminalWaits(run.terminalWaits ?? null).get(run.id);
    const messageSeq = wait?.messageSeqs[0];
    const row =
      messageSeq === undefined
        ? null
        : await this.itemDao.rowAtSeq(run.id, messageSeq, em);
    const message =
      row === null ? null : messageGivenAgain(this.attachments, run.id, row);
    const text = [wait?.prompt, message?.text]
      .filter((part) => part !== undefined && part !== null)
      .join('\n\n');
    const images = message?.images ?? [];
    if (wait === undefined || (text === '' && images.length === 0)) {
      await this.runDao.setTerminalWaits(run.id, null, em);
      return;
    }
    const startGroups =
      wait.openerSeq === null
        ? []
        : startGroupsOf(
            await this.itemDao.rowAtSeq(run.id, wait.openerSeq, em),
          );
    const opened = Promise.withResolvers<void>();
    const sent = this.sendMessage(run.id, text, images, {
      ownTurn: true,
      terminalWait: wait,
      ...(message === null ? {} : { messageId: message.id }),
      hostRow: {
        severity: 'info',
        message: 'Geniro was started again — continuing this chat.',
        woke: true,
        ...(startGroups.length === 0 ? {} : { startGroups }),
      },
      onHostRowWritten: opened.resolve,
    }).catch(async (err: unknown) => {
      await this.forgetTerminalWait(run.id, wait, em);
      if (this.registry.has(run.id)) {
        this.sessions.oweKeyNote(
          run.id,
          `[geniro] This was still waiting for you when geniro stopped; you have not seen it yet.${images.length === 0 ? '' : ' Its pictures cannot be shown here: ask the user for them if you need them.'}\n\n${text}`,
        );
        return;
      }
      await this.noteHeldTurnFailed(run.id, err);
    });
    await Promise.race([opened.promise, sent]);
  }

  /** Nothing starts that turn by itself any more: Retry has what Geniro wrote. */
  private async forgetTerminalWait(
    runId: string,
    { openerSeq, prompt }: TerminalWait,
    em: EntityManager,
  ): Promise<void> {
    if (openerSeq !== null && prompt !== null) {
      this.holdHostPrompt(runId, openerSeq, prompt);
    }
    await this.runDao.setTerminalWaits(runId, null, em);
  }

  /** The user's message a stop cut off before this chat's agent read it ({@link untakenMessage}). */
  async untakenMessage(runId: string): Promise<UntakenMessage | null> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null || !run.agentKind) {
      return null;
    }
    const node = await this.nodeStateDao.getByRunNode(
      runId,
      SINGLE_AGENT_NODE,
      em,
    );
    return untakenMessage(
      {
        itemDao: this.itemDao,
        attachments: this.attachments,
        adapter: this.adapterFor(run.agentKind),
      },
      { runId, memberId: null },
      {
        sessionId: node?.agentSessionId ?? null,
        configDir: run.configDir ?? null,
        cwd: run.cwd,
      },
      em,
    );
  }

  /**
   * A chat whose continuation after a restart could not be started, ended as
   * a stop nobody continues ends it: the red interrupted row and `failed`.
   * Nothing when a turn owns the run again.
   */
  async abandonRestartContinuation(
    runId: string,
    cause: InterruptCause,
  ): Promise<void> {
    if (this.registry.has(runId)) {
      return;
    }
    const em = this.em.fork();
    await this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'error',
      null,
      {
        message: `run interrupted — ${interruptCauseClause(cause)} while this turn was running, and it could not be continued`,
        interrupted: true,
        interruptCause: cause,
      },
    );
    await this.setRunStatus(em, runId, 'failed');
  }

  /**
   * Write a run's status AND announce it.
   *
   * One helper rather than a `runDao.updateById` at each of the seven places a
   * status is written: the announcement is what keeps a background run's badge
   * honest, and a write that forgot to announce would go stale invisibly —
   * exactly the failure this replaces. Announce-after-write, so no client can
   * observe a status the database does not yet have.
   */
  private async setRunStatus(
    em: EntityManager,
    runId: string,
    status: RunStatus,
    announce: RunStatusAnnounce = {},
    /** Run in the write's own place in the queue, so a turn started meanwhile writes its status after this one. */
    beforeWrite?: () => Promise<void>,
  ): Promise<void> {
    // A settle ends the open turn, and with it its holds; an off-turn stretch
    // writing `running` is dated by its own start (`off_turn_started`).
    if (isTerminalRunStatus(status)) {
      this.holds.forget(runId);
    } else if (announce.hold === undefined) {
      // A `running` carries the hold it is written under, so a client never
      // reads the status itself as the hold's end.
      announce = { ...announce, hold: this.heldTurnOf(runId) };
    }
    const previous = this.statusWrites.get(runId) ?? Promise.resolve();
    // A failed earlier write must not prevent a later Stop from settling the run.
    const write = previous
      .catch(() => undefined)
      .then(beforeWrite)
      .then(() =>
        writeRunStatus(
          {
            runDao: this.runDao,
            bus: this.bus,
            wallTurns: this.wallTurns,
            // Read when the write runs, not when it was queued: a turn claimed
            // in between decides whether a standing card counts.
            awaitingOf: (id) => this.awaitingOf(id),
          },
          em,
          runId,
          status,
          announce,
        ),
      );
    this.statusWrites.set(runId, write);
    try {
      await write;
    } finally {
      if (this.statusWrites.get(runId) === write) {
        this.statusWrites.delete(runId);
      }
    }
  }

  private announceActivity(runId: string, activity: string | null): void {
    this.bus.publishRunStatus({ runId, status: null, activity });
  }

  /**
   * Announce that the turn is now (or is no longer) merely HELD for background
   * work the agent started.
   *
   * The count rides as a FACT beside the phrase, not only inside it. The
   * composer has to act on this — while a run is held the agent is idle and a
   * message must go straight out rather than into the queue — and reading that
   * decision off the wording of an English sentence is how a UI comes to break
   * when someone improves the copy.
   */
  private announceRunHold(
    runId: string,
    open: number,
    activity: string | null,
    unit?: 'command',
  ): void {
    if (open > 0) {
      this.heldRuns.set(runId, { open, unit: unit ?? 'subagent' });
    } else {
      this.heldRuns.delete(runId);
    }
    this.holds.hold(runId, open);
    const hold = this.heldTurnOf(runId);
    this.bus.publishRunStatus({
      runId,
      status: null,
      activity,
      holdingFor: hold.open,
      holdingUnit: hold.unit,
    });
  }

  /** The hold the run's turn stands in right now, for the wire. */
  private heldTurnOf(runId: string): {
    open: number;
    unit: RunHoldUnit | null;
  } {
    return this.heldRuns.get(runId) ?? { open: 0, unit: null };
  }

  /**
   * Announce that a run has become parked on the user — or stopped being.
   *
   * Separate from {@link announceActivity} because the two say different
   * things and only one of them belongs on a tool call. The activity phrase is
   * the sentence under the badge; this is the badge, and the badge must not
   * read "running" while nothing can move without the user.
   *
   * Always read back OUT of the registry rather than passed in as the kind that
   * just changed: a turn can hold several cards at once, so "this one closed"
   * is not "nothing is open". Answering from the map is what keeps a second
   * open question from being cleared by the first one's verdict.
   *
   * It carries no activity PHRASE, deliberately — the kind is the whole fact,
   * and the sentence under the badge is worded by the renderer from it. The
   * daemon used to send "waiting for your answer" here as an activity string,
   * which read fine live and then vanished on a reload: the activity plane is
   * events-only, so a reconnecting window had the badge (which rides the run
   * row) with nothing under it. One authority for the fact, one place that
   * words it, and both surfaces agree whenever they are drawn.
   *
   * Clearing the activity is also correct rather than incidental: whatever the
   * run was last said to be DOING, it is not doing it while it waits.
   *
   * What is NOT correct is leaving it cleared once the wait ENDS, which is what
   * {@link resumedActivity} is for. The approved tool then runs with nothing
   * naming it — the phrase is only ever written by a `tool_call`, and the call
   * the user just approved had already announced itself BEFORE the card went
   * up. Measured on a real `ask` turn: a 30s command approved by hand ran under
   * "Working… 11s" from the moment Approve was pressed. That is the reported
   * "the line does not match the work" again, on the commonest path there is.
   * Used only when nothing is still awaiting — a second open card means the run
   * is still parked and the phrase must stay down.
   */
  private announceAwaiting(
    runId: string,
    resumedActivity: string | null = null,
  ): void {
    const awaiting = this.awaitingOf(runId);
    this.bus.publishRunStatus({
      runId,
      status: null,
      activity: awaiting === null ? resumedActivity : null,
      awaiting,
    });
  }

  /**
   * What the run is parked on, for the badge. A standing card another module
   * owns (a team proposal) is not counted while a turn runs: the card
   * stands across turns by design, and the agent working on the user's typed
   * reply is working, not waiting. It counts again once the turn is over.
   */
  private awaitingOf(runId: string): RunAwaiting | null {
    const turning = this.registry.has(runId);
    return this.approvals.awaitingFor(
      runId,
      (entry) => turning && isStandingCard(entry),
    );
  }

  /** Whether the run has a {@link awaitingOf} card whose count moves with its turns. */
  private hasStandingCard(runId: string): boolean {
    return this.approvals.listByRun(runId).some(isStandingCard);
  }

  /**
   * Say again that a deferred card is still waiting, after a status write.
   *
   * The write reads the open cards through {@link awaitingOf}, which leaves a
   * standing card uncounted while a turn is still registered; read again once
   * it is gone, the card that outlived the turn keeps its badge and banner.
   */
  private restoreDeferredAwaiting(runId: string): void {
    // `awaitingOf`, not the bare registry: a turn claimed in between leaves a
    // standing card uncounted, and announcing that would blank its phrase.
    if (this.awaitingOf(runId) !== null) {
      this.announceAwaiting(runId);
    }
  }

  // ── Deferred cards ──────────────────────────────────────────────────────
  //
  // A card the agent is NOT blocked on, for a CLI whose MCP client refuses to
  // hold a `tools/call` open for a person (`AdapterConfig.hostQuestionDeferredReason`).
  // The tool answers `posted` at once and the agent is told to stop; the card
  // stands until the user answers it, and the answer reaches the agent as the
  // run's NEXT message. A question, a plan and a project card share the column and
  // the one-card rule. So a card may be left open for an hour, which is the
  // whole point — what it costs is that these methods have to hold everything
  // the parked promise used to hold for free.

  /**
   * Put one deferred card in the registry, with a responder that starts a turn
   * rather than resolving a parked call.
   *
   * It closes over NOTHING of the turn that raised it — no `em`, no seq
   * allocator, no enqueue chain — because by the time it runs that turn has
   * ended and, routinely, so has the whole daemon process. That is also what
   * lets the boot rehydration call it with a row read off disk.
   */
  private trackDeferredCard(
    runId: string,
    snapshot: PendingCardSnapshot,
  ): void {
    const question = snapshot.kind === 'question';
    this.approvals.track({
      runId,
      memberId: SINGLE_AGENT_NODE,
      requestId: snapshot.requestId,
      toolName: deferredCardTool(snapshot),
      input: deferredCardInput(snapshot),
      question,
      deferred: true,
      // Accepted at once: the verdict channel is a synchronous WS ack, while
      // delivering this answer is a database write and a new turn. What the ack
      // means here is "accepted", which is the honest reading — the alternative
      // is making the user wait on a CLI spawn to learn their click registered.
      respond: (allow, answer) =>
        this.deliverDeferredAnswer(runId, snapshot, allow, answer),
    });
  }

  /**
   * What the verdict row records and what the agent is told.
   *
   * A question sends the user's words, as it always has. A plan sends the
   * verdict sentence, note included. A project card runs its write first and
   * sends what that write did.
   */
  private async deferredDelivery(
    runId: string,
    snapshot: PendingCardSnapshot,
    allow: boolean,
    answer: string | undefined,
  ): Promise<{ message: string; answer?: string; outcome?: string }> {
    switch (snapshot.kind) {
      case 'question':
        return {
          message: deferredAnswerMessage(allow, answer),
          ...(allow && answer !== undefined ? { answer } : {}),
        };
      case 'plan': {
        const note =
          answer !== undefined && answer.trim().length > 0
            ? answer.trim()
            : undefined;
        const outcome: HostPlanOutcome = {
          status: allow ? 'approved' : 'declined',
          ...(note === undefined ? {} : { note }),
        };
        return {
          message: hostPlanResultText(outcome),
          ...(note === undefined ? {} : { answer: note }),
        };
      }
      case 'project': {
        const outcome: HostProjectInstructionsOutcome = allow
          ? await this.writeProjectInstructions(runId, snapshot.change)
          : { status: 'declined' };
        return {
          message: hostProjectInstructionsResultText(
            outcome,
            snapshot.change.cardSeq === null,
          ),
          ...projectInstructionsVerdict(outcome),
        };
      }
      case 'plugin': {
        const outcome: HostPluginOutcome = allow
          ? await this.writePlugin(snapshot.proposal)
          : { status: 'declined' };
        return {
          message: hostPluginResultText(outcome),
          ...pluginVerdict(outcome),
        };
      }
      case 'resource': {
        const outcome: HostResourceOutcome = allow
          ? await this.writeResource(runId, snapshot.card, {
              requestId: snapshot.requestId,
              ...(answer === undefined ? {} : { answer }),
            })
          : { status: 'declined' };
        return {
          message: hostResourceResultText(outcome, snapshot.card),
          ...resourceVerdict(outcome),
        };
      }
    }
  }

  /** A project-instructions card's Apply, written as the analysis or project chat that raised it. */
  private writeProjectInstructions(
    runId: string,
    change: HostProjectInstructions,
  ): Promise<HostProjectInstructionsOutcome> {
    return (
      this.projectInstructionWrites?.write(runId, change) ??
      Promise.resolve({
        status: 'stale',
        reason: 'this daemon cannot write project instructions',
      })
    );
  }

  /** A resource card's press, through the adapter its owning module registered. */
  private writeResource(
    runId: string,
    card: HostResourceCard,
    press: { requestId: string; answer?: string },
  ): Promise<HostResourceOutcome> {
    return (
      this.resourceWrites?.write(card, { runId, ...press }) ??
      Promise.resolve({
        status: 'not-saved',
        reason: 'this daemon cannot write it',
      })
    );
  }

  /** A plugin card's Approve, through the writer `v1/plugins` installs. */
  private writePlugin(
    proposal: HostPluginProposal,
  ): Promise<HostPluginOutcome> {
    return (
      this.pluginCards?.write(proposal) ??
      Promise.resolve({
        status: 'stale',
        reason: 'this daemon cannot write plugins',
      })
    );
  }

  /**
   * The user answered a deferred card: record the verdict, forget the standing
   * card, and hand the answer to the agent as the run's next message.
   *
   * ORDER is load-bearing. The column is cleared and the verdict written BEFORE
   * the message goes out, because `sendMessage` retires whatever card is still
   * standing on the run (`retireDeferredQuestions`) — with the clear after it,
   * the answer's own turn would write this card off as superseded and the
   * transcript would carry both a verdict and an `unanswerable` for one id.
   */
  private async deliverDeferredAnswer(
    runId: string,
    snapshot: PendingCardSnapshot,
    allow: boolean,
    answer?: string,
  ): Promise<void> {
    const em = this.em.fork();
    const delivery = await this.deferredDelivery(
      runId,
      snapshot,
      allow,
      answer,
    );
    if (snapshot.kind !== 'question' || allow) {
      await this.answerOutbox?.accept(
        runId,
        snapshot.requestId,
        delivery.message,
      );
    }
    try {
      await this.clearOwnPendingCard(runId, snapshot.requestId, em);
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'approval_verdict',
        null,
        {
          id: snapshot.requestId,
          allow,
          ...(delivery.answer === undefined ? {} : { answer: delivery.answer }),
          ...(delivery.outcome === undefined
            ? {}
            : { outcome: delivery.outcome }),
        },
      );
      this.announceAwaiting(runId);
    } catch (err) {
      // The verdict row is the record of what the user chose, so a failure here
      // is worth a log — but it must not stop the answer reaching the agent,
      // which is the thing they actually pressed for.
      this.logger.error(
        `run ${runId} deferred verdict write failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    await new Promise<void>((settled) => {
      this.replyToAgent(runId, {
        text: delivery.message,
        answers: [snapshot.requestId],
        settled,
      });
    });
  }

  /** Send a card's answer now, behind any that already wait for the turn to end. */
  private replyToAgent(runId: string, reply: CardReply): void {
    if (this.heldReplies.has(runId)) {
      this.holdReply(runId, reply);
      this.releaseHeldReplies(runId);
      return;
    }
    void this.sendCardReply(runId, reply);
  }

  /** Take `requestId` off the cards this run is parked on; the others keep their place. */
  private clearOwnPendingCard(
    runId: string,
    requestId: string,
    em: EntityManager,
  ): Promise<void> {
    return this.changePendingCards(
      runId,
      (cards) => cards.filter((card) => card.requestId !== requestId),
      em,
    );
  }

  /**
   * Rewrite the cards this run is parked on. Read on a fresh fork, and read
   * again when another card was put up or answered before the write.
   */
  private async changePendingCards(
    runId: string,
    change: (cards: PendingCardSnapshot[]) => PendingCardSnapshot[],
    em: EntityManager,
  ): Promise<void> {
    for (;;) {
      const run = await this.runDao.getById(runId, this.em.fork());
      if (run === null) {
        return;
      }
      const column = run.pendingQuestion ?? null;
      const next = serializePendingCards(change(readPendingCards(column)));
      if (
        next === column ||
        (await this.runDao.replacePendingQuestionIf(runId, column, next, em))
      ) {
        return;
      }
    }
  }

  /**
   * Retire the deferred card a run is standing on, because a NEW turn has
   * superseded it — the user typed something else instead of answering. Never
   * a standing card another module owns (a team proposal): only its owner
   * retires that one.
   *
   * Written as `unanswerable` on `ApprovalRegistry.sweepDeferred`'s own
   * obligation: the card is on screen with live buttons, and dropping the entry
   * silently only makes the next press fail quietly.
   *
   * The column is cleared even when the registry holds nothing, which is the
   * case after a restart this process has not rehydrated (or one where the
   * rehydration refused a malformed row): the durable half must not outlive the
   * card it points at.
   */
  private async retireDeferredQuestions(runId: string): Promise<void> {
    const swept = this.approvals.sweepDeferred(
      runId,
      (entry) => !isStandingCard(entry),
    );
    const em = this.em.fork();
    try {
      await this.runDao.setPendingQuestion(runId, null, em);
      for (const approval of swept) {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          'unanswerable',
          null,
          unanswerablePayload(approval),
        );
      }
      if (swept.length > 0) {
        this.announceAwaiting(runId);
      }
    } catch (err) {
      this.logger.error(
        `run ${runId} could not retire a standing question: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Put every standing deferred card back in the registry at boot.
   *
   * Called from `main.ts` beside the other launch passes. Without it the
   * feature does not survive its own commonest case: a deferred card leaves the
   * daemon with no turn in flight, so `IdleShutdownLifecycle` exits the process
   * ten minutes after the last window closes — and a user who comes back to
   * answer an hour later would find a card whose buttons do nothing.
   *
   * A row it cannot read is CLEARED rather than left: the column is a pointer
   * into the transcript, and one nothing can be tracked from is a run reporting
   * that it is waiting on a question nobody can answer. The card it pointed at
   * is closed as `unanswerable` first, or its buttons stay live and do nothing.
   */
  async rehydrateDeferredQuestions(): Promise<void> {
    try {
      const em = this.em.fork();
      const listed = await this.runDao.listRunsWithPendingQuestion(em);
      // A copied run's card is not put back: nothing could answer it.
      const runs = this.profiles ? await this.profiles.ownedOf(listed) : listed;
      let restored = 0;
      for (const run of runs) {
        const cards = readPendingCards(run.pendingQuestion);
        for (const requestId of pendingCardRequestIds(run.pendingQuestion)) {
          if (!cards.some((card) => card.requestId === requestId)) {
            await this.closeUnreadableCard(run.id, requestId, em);
          }
        }
        await this.runDao.setPendingQuestion(
          run.id,
          serializePendingCards(cards),
          em,
        );
        for (const card of cards) {
          this.trackDeferredCard(run.id, card);
        }
        restored += cards.length;
      }
      if (restored > 0) {
        this.logger.log(`restored ${restored} standing card(s)`);
      }
    } catch (err) {
      this.logger.error(
        `standing question rehydration failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async closeUnreadableCard(
    runId: string,
    requestId: string,
    em: EntityManager,
  ): Promise<void> {
    const rows = await this.itemDao.rowsByPayloadId(
      runId,
      ['approval_request', 'approval_verdict', 'unanswerable'],
      [requestId],
      undefined,
      em,
    );
    const request = rows.find((row) => row.kind === 'approval_request');
    if (request === undefined || rows.some((row) => row !== request)) {
      return;
    }
    let toolName = '';
    try {
      const payload: unknown = JSON.parse(request.payload);
      if (payload !== null && typeof payload === 'object') {
        const named = (payload as { toolName?: unknown }).toolName;
        toolName = typeof named === 'string' ? named : '';
      }
    } catch {
      toolName = '';
    }
    await this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'unanswerable',
      null,
      { id: requestId, toolName } satisfies UnanswerableWire,
    );
  }

  /**
   * Write an informational system row the host authored — a scheduled run's
   * opening line naming its schedule, time and branch.
   */
  async noteInfo(runId: string, message: string): Promise<void> {
    const em = this.em.fork();
    await this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'system',
      null,
      { message, severity: 'info' },
    );
  }

  // ── Deferred cards another module owns ──────────────────────────────────
  //
  // The same outliving card, raised for a module this one may not import (the
  // team proposal, whose write lives in `v1/teams`). The owner supplies
  // the responder and keeps the durable half; this service writes the rows and
  // delivers the verdict, because only it can start the run's next turn.

  /**
   * Put a deferred card on screen and in the registry, under the id its owner
   * minted. Throws when the row cannot be written, and then tracks nothing.
   */
  async raiseOwnedCard(
    runId: string,
    requestId: string,
    card: DeferredCard,
    respond: DeferredCardResponder,
    origin?: RowOrigin,
  ): Promise<void> {
    const em = this.em.fork();
    // An archived chat never takes the verdict's message, and its card would
    // stand with nobody able to act on it — refused, so the owner says so.
    if (
      this.archiving.has(runId) ||
      ((await this.runDao.getById(runId, em))?.archivedAt ?? null) !== null
    ) {
      throw new ConflictException('RUN_ARCHIVED', 'this chat is archived');
    }
    await this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'approval_request',
      null,
      {
        id: requestId,
        toolName: card.toolName,
        input: card.input,
        ...originFields(origin),
      },
    );
    this.trackOwnedCard(runId, requestId, card, respond);
    // Not into a running turn: the card does not count while one runs, and
    // the announce would only blank the turn's own activity phrase.
    if (!this.registry.has(runId)) {
      this.announceAwaiting(runId);
    }
  }

  /**
   * Track a deferred card whose row already stands — the owner's boot
   * rehydration. Its responder runs at most once, the registry dropping the
   * entry before it calls it.
   */
  trackOwnedCard(
    runId: string,
    requestId: string,
    card: DeferredCard,
    respond: DeferredCardResponder,
  ): void {
    this.approvals.track({
      runId,
      memberId: SINGLE_AGENT_NODE,
      requestId,
      toolName: card.toolName,
      input: card.input,
      question: card.question ?? false,
      deferred: true,
      standing: true,
      respond: (allow, answer, optionId) => {
        // `true` at once, for the reason `trackDeferredCard` gives. Arity
        // preserved, as `ApprovalRegistry.resolve` is: only a verdict naming
        // an option carries a third argument.
        if (optionId === undefined) {
          respond(allow, answer);
        } else {
          respond(allow, answer, optionId);
        }
        return true;
      },
    });
  }

  /**
   * Record the user's verdict on an owned card, then hand `message` to the
   * agent as the run's next message. The note the user typed stays on the row
   * whichever button they pressed.
   *
   * A press while a turn runs is HELD until that turn ends rather than sent
   * into it: the card stands across turns, so this is the ordinary case, and
   * a message delivered mid-turn interrupts an ACP agent's work (or is refused
   * `RUN_BUSY`, losing the verdict after its file was written). It is held too
   * while a deferred question, plan or project card stands: the turn the verdict
   * starts would write that card off before the user answered it.
   *
   * `outcome` is what the owner did with an approval, kept on the row so the
   * card can say it before the agent hears it.
   */
  async deliverOwnedCardVerdict(
    runId: string,
    requestId: string,
    allow: boolean,
    message: string,
    answer?: string,
    outcome?: TeamProposalOutcome,
  ): Promise<void> {
    await this.recordOwnedCardVerdict(runId, requestId, allow, {
      ...(answer === undefined ? {} : { answer }),
      ...(outcome === undefined ? {} : { outcome }),
    });
    await this.replyWhenFree(runId, {
      text: message,
      answers: [],
      verdicts: [requestId],
    });
  }

  /**
   * Record the user's verdict on an owned card, then send the note they typed
   * on it as a message of theirs: nothing of Geniro's stands beside it, and it
   * proves what they said as any message does.
   */
  async deliverOwnedCardNote(
    runId: string,
    requestId: string,
    allow: boolean,
    note: string,
  ): Promise<void> {
    await this.recordOwnedCardVerdict(runId, requestId, allow, {
      answer: note,
    });
    await this.replyWhenFree(runId, {
      text: note,
      answers: [],
      typedAt: new Date().toISOString(),
    });
  }

  private async replyWhenFree(runId: string, reply: CardReply): Promise<void> {
    if (this.mustHoldVerdict(runId)) {
      this.holdReply(runId, reply);
      return;
    }
    await this.sendCardReply(runId, reply);
  }

  /** Whether a turn of this chat runs now. */
  hasTurn(runId: string): boolean {
    return this.registry.has(runId);
  }

  /**
   * Write the `approval_verdict` row of an owned card. A failure is logged and
   * swallowed: the row is the record of what the user chose, but it must not
   * stop the answer reaching the agent, which is what they pressed for. It
   * starts no turn: a card whose answer goes elsewhere records it with this
   * alone.
   */
  async recordOwnedCardVerdict(
    runId: string,
    requestId: string,
    allow: boolean,
    fields: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.persist(
        this.em.fork(),
        runId,
        await this.seqs.reserve(runId),
        'approval_verdict',
        null,
        { id: requestId, allow, ...fields },
      );
      if (!this.registry.has(runId)) {
        this.announceAwaiting(runId);
      }
    } catch (err) {
      this.logger.error(
        `run ${runId} owned-card verdict write failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * The chat's browser tools: the name its card shows, whether the run lets
   * every host through unasked (the approval mode read live, since it can move
   * mid-turn and between turns), and the new-host card.
   */
  private browserSinkOf(
    broker: BrowserBroker,
    runId: string,
    agentName: string,
    toolCallDeadlineMs: number,
  ): BrowserSink {
    return {
      memberName: agentName,
      approvesEveryHost: () => isUnattendedApproval(this.runPosture.get(runId)),
      toolCallDeadlineMs: () => toolCallDeadlineMs,
      askHost: async (ask) => {
        const standing = this.approvals
          .listByRun(runId)
          .some(
            (entry) =>
              entry.toolName === HOST_BROWSER_HOST_CARD &&
              (entry.input as BrowserHostCardInput).host === ask.host,
          );
        if (standing) {
          return { status: 'standing' };
        }
        const requestId = this.approvals.mintCardId('browser-host');
        const input: BrowserHostCardInput = {
          host: ask.host,
          url: ask.url,
          memberName: agentName,
        };
        try {
          await this.raiseOwnedCard(
            runId,
            requestId,
            { toolName: HOST_BROWSER_HOST_CARD, input },
            (allow, _answer, optionId) => {
              void this.settleBrowserHostCard(broker, runId, requestId, {
                allow,
                optionId,
                host: ask.host,
                memberName: agentName,
                op: ask.op,
              });
            },
            ask.origin,
          );
        } catch (err) {
          if (
            err instanceof ConflictException &&
            err.errorCode === 'RUN_ARCHIVED'
          ) {
            return {
              status: 'unavailable',
              reason: 'this chat is archived, so the user cannot be asked',
            };
          }
          throw err;
        }
        return { status: 'asked' };
      },
    };
  }

  /**
   * The user answered a new-host card: the verdict row first, then the broker
   * approves, opens the page and wakes the agent. Nothing is sent as a user
   * message — the wake is geniro's own, on its own hold (`HostWakeChatDelivery`).
   */
  private async settleBrowserHostCard(
    broker: BrowserBroker,
    runId: string,
    requestId: string,
    answered: {
      allow: boolean;
      optionId: string | undefined;
      host: string;
      memberName: string;
      op: BrowserOp;
    },
  ): Promise<void> {
    const forSession =
      answered.allow && answered.optionId === BROWSER_SESSION_OPTION;
    await this.recordOwnedCardVerdict(runId, requestId, answered.allow, {
      ...(forSession
        ? {
            option: BROWSER_SESSION_VERDICT_OPTION,
          }
        : {}),
    });
    await broker.settleHostCard(
      {
        requestId,
        owner: {
          runId,
          memberId: SINGLE_AGENT_NODE,
          conversationId: null,
          caller: SINGLE_AGENT_NODE,
          target: 'chat',
        },
        memberName: answered.memberName,
        host: answered.host,
        op: answered.op,
      },
      { allow: answered.allow, optionId: answered.optionId },
    );
  }

  /** Be told each time a chat's turn has ended; returns the unsubscribe. */
  onTurnSettled(listener: (runId: string) => void): () => void {
    this.turnSettledListeners.add(listener);
    return () => {
      this.turnSettledListeners.delete(listener);
    };
  }

  /** Be told when the user stops a chat; returns the unsubscribe. */
  onStopped(listener: (runId: string) => void): () => void {
    this.stopListeners.add(listener);
    return () => {
      this.stopListeners.delete(listener);
    };
  }

  private notifyTurnSettled(runId: string): void {
    this.commandEndWakes?.turnEnded(chatWakeOwner(runId));
    this.notify(this.turnSettledListeners, runId, 'turn-settled');
  }

  private notify(
    listeners: ReadonlySet<(runId: string) => void>,
    runId: string,
    what: string,
  ): void {
    for (const listener of listeners) {
      try {
        listener(runId);
      } catch (err) {
        this.logger.error(
          `run ${runId} ${what} listener failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  /**
   * Whether a turn geniro starts on its own (a monitor's output) must wait —
   * on the same terms as an owned card's verdict: a turn runs, or a question,
   * plan or project card waits for the user's answer, whose turn comes first.
   * `closing` when the chat is being archived or deleted.
   */
  hostTurnHold(runId: string): 'wait' | 'closing' | null {
    if (this.deleting.has(runId) || this.archiving.has(runId)) {
      return 'closing';
    }
    return this.mustHoldVerdict(runId) ? 'wait' : null;
  }

  /** Whether the chat still has a detached command or a background sub-agent out. */
  holdsBackgroundWork(runId: string): boolean {
    return (
      this.backgroundWork.shellsOpen(runId) > 0 ||
      this.backgroundWork.subagentsOut(runId) > 0
    );
  }

  /** Whether a verdict has to wait: a turn runs, or a question card stands. */
  private mustHoldVerdict(runId: string): boolean {
    return this.registry.has(runId) || this.awaitsCardAnswer(runId);
  }

  /** Whether a card stands that a new turn would retire unanswered. */
  awaitsCardAnswer(runId: string): boolean {
    return this.approvals
      .listByRun(runId)
      .some((entry) => entry.deferred === true && !isStandingCard(entry));
  }

  /** Whether a chat is archived, or being archived now. */
  async isArchived(runId: string): Promise<boolean> {
    return (
      this.archiving.has(runId) ||
      ((await this.runDao.getById(runId, this.em.fork()))?.archivedAt ??
        null) !== null
    );
  }

  private hasReplyToSend(runId: string): boolean {
    return (
      this.heldReplies.has(runId) ||
      [...this.leavingReplies.values()].includes(runId)
    );
  }

  private holdReply(runId: string, reply: CardReply): void {
    this.heldReplies.set(runId, [
      ...(this.heldReplies.get(runId) ?? []),
      reply,
    ]);
  }

  /** The answers among `replies` stay in the thread as not sent; the rest is dropped. */
  private giveUpReplies(
    runId: string,
    replies: readonly CardReply[],
    reason?: string,
  ): void {
    const answers = replies.flatMap((reply) => reply.answers);
    const recorded = this.deleting.has(runId)
      ? this.answerOutbox?.drop(runId)
      : this.answerOutbox?.notSent(runId, answers, reason);
    void Promise.resolve(recorded).finally(() => {
      for (const reply of replies) {
        reply.settled?.();
      }
    });
  }

  /**
   * Send what was held behind a turn, now that it has ended — decided now, not
   * when it was held: a chat being deleted or archived sends nothing (it would
   * refuse the message, after writing a row for it), and a question card still
   * standing keeps it waiting for the turn its answer starts. An answer never
   * starts a chat whose turn the user `stopped`, and one the daemon's own stop
   * interrupts is left to the next launch ({@link AnswerOutbox}).
   */
  private releaseHeldReplies(runId: string, stopped = false): void {
    this.releaseHeldActions(runId);
    const held = this.heldReplies.get(runId);
    if (held === undefined || this.shuttingDown) {
      return;
    }
    if (this.deleting.has(runId) || this.archiving.has(runId)) {
      this.heldReplies.delete(runId);
      this.heldActions.delete(runId);
      this.giveUpReplies(runId, held);
      return;
    }
    const answers = held.filter((reply) => reply.answers.length > 0);
    if (stopped && answers.length > 0) {
      this.giveUpReplies(runId, answers);
    }
    const kept = stopped
      ? held.filter((reply) => !answers.includes(reply))
      : held;
    if (kept.length > 0 && this.mustHoldVerdict(runId)) {
      this.heldReplies.set(runId, kept);
      return;
    }
    this.heldReplies.delete(runId);
    if (kept.length === 0) {
      return;
    }
    // Answers and typed notes are the user's messages, a verdict a note of Geniro's: each kind opens a turn of its own.
    const notes = kept.filter((reply) => reply.typedAt !== undefined);
    const next =
      [stopped ? [] : answers, notes].find(({ length }) => length > 0) ?? kept;
    const rest = kept.filter((reply) => !next.includes(reply));
    if (rest.length > 0) {
      this.heldReplies.set(runId, rest);
    }
    void this.sendCardReply(runId, joinReplies(next));
  }

  /**
   * Run `action` once no turn of this chat runs: now, or when the running one
   * ends however it ends. Dropped when the chat is archived or deleted first.
   */
  whenTurnEnds(runId: string, action: () => Promise<void>): void {
    if (!this.registry.has(runId)) {
      this.runHeldAction(runId, action);
      return;
    }
    this.heldActions.set(runId, [
      ...(this.heldActions.get(runId) ?? []),
      action,
    ]);
  }

  /** Run `action` at the end of this chat's NEXT turn, never now. Dropped when the chat is archived or deleted first. */
  atNextTurnEnd(runId: string, action: () => Promise<void>): void {
    this.heldActions.set(runId, [
      ...(this.heldActions.get(runId) ?? []),
      action,
    ]);
  }

  /** Take this chat's turn slot without starting a turn, so none begins until {@link releaseTurn}; false while one runs. */
  async claimTurn(runId: string): Promise<boolean> {
    await this.lastEndingWritten(runId);
    return this.registry.tryClaim(runId);
  }

  /** A turn frees the chat's slot before its ending is written: whoever takes the slot next waits for that, or the old ending lands on the new work. */
  private async lastEndingWritten(runId: string): Promise<void> {
    if (!this.registry.has(runId)) {
      await this.endings.get(runId);
    }
  }

  releaseTurn(runId: string): void {
    this.registry.release(runId);
  }

  private releaseHeldActions(runId: string): void {
    const held = this.heldActions.get(runId);
    // One a shutdown finds waiting is picked up by the next launch.
    if (held === undefined || this.shuttingDown || this.registry.has(runId)) {
      return;
    }
    this.heldActions.delete(runId);
    if (this.deleting.has(runId) || this.archiving.has(runId)) {
      return;
    }
    for (const action of held) {
      this.runHeldAction(runId, action);
    }
  }

  private runHeldAction(runId: string, action: () => Promise<void>): void {
    void action().catch((err: unknown) => {
      this.logger.error(
        `run ${runId} could not carry out a held card answer: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /**
   * What stops this chat from becoming the lead of other agents right now,
   * each in words the agent can say; empty when nothing does. The caller holds
   * the chat's turn slot, so no turn counts here.
   */
  async promotionBlockers(runId: string): Promise<PromotionBlocker[]> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return [{ words: 'the chat is gone', hold: null }];
    }
    const causes: PromotionBlocker[] = [];
    const held = (
      kind: AgentStartHold['kind'],
      count: number | null,
      words: string,
    ): void => {
      causes.push({ words, hold: { kind, count } });
    };
    if (run.teamId !== null) {
      causes.push({ words: 'this chat already leads agents', hold: null });
    }
    if (run.archivedAt !== null || this.archiving.has(runId)) {
      causes.push({ words: 'the chat is archived', hold: null });
    }
    const monitors = this.monitors?.stillRunning(runId).length ?? 0;
    if (monitors > 0) {
      held(
        'monitors',
        monitors,
        `${monitors} monitor${monitors === 1 ? ' is' : 's are'} still running — stop ${monitors === 1 ? 'it' : 'them'} with stop_monitor`,
      );
    }
    const shells = this.backgroundWork.shellsOpen(runId);
    if (shells > 0) {
      held(
        'commands',
        shells,
        `${shells} background command${shells === 1 ? ' is' : 's are'} still running — stop ${shells === 1 ? 'it' : 'them'} or wait for ${shells === 1 ? 'it' : 'them'} to finish`,
      );
    }
    const delegates = this.backgroundWork.subagentsOut(runId);
    if (delegates > 0) {
      held(
        'sub-agents',
        delegates,
        `${delegates} background sub-agent${delegates === 1 ? ' is' : 's are'} still working — wait for ${delegates === 1 ? 'it' : 'them'} to finish`,
      );
    }
    const cards = this.approvals.listByRun(runId).length;
    if (cards > 0 || run.pendingQuestion !== null) {
      held(
        'card',
        null,
        'another card is waiting for the user — let them answer it first',
      );
    }
    if (run.restartContinuation !== null) {
      held(
        'restart',
        null,
        'work cut off by a restart is still being continued',
      );
    }
    return causes;
  }

  /**
   * Let go of everything this service holds for a chat that has just become a
   * team run: its kept CLI process (the team's lead resumes the same session
   * in a process of its own), the host tools kept past its turns and the
   * approval posture. Its rows and its session id stay.
   */
  releaseForTeam(runId: string): void {
    this.dropKeptHostTools(runId);
    this.heldReplies.delete(runId);
    this.heldActions.delete(runId);
    this.runPosture.delete(runId);
    this.answerTurns.delete(runId);
    this.sessions.close(runId, 'the chat became a team');
  }

  /**
   * Hand a card's reply to the agent. Refused as busy (a turn whose sub-agents
   * it would cancel, one claimed in between, a compaction) it is held for that
   * turn's end; refused for good, an answer stays in the thread as not sent.
   */
  private async sendCardReply(runId: string, reply: CardReply): Promise<void> {
    if (this.deleting.has(runId) || this.archiving.has(runId)) {
      this.giveUpReplies(runId, [reply]);
      return;
    }
    const [answersCard] = reply.answers;
    const { text, storedText } = literalAnswer(reply.text);
    this.leavingReplies.set(reply, runId);
    try {
      await this.sendMessage(runId, text, [], {
        storedText,
        ...(answersCard === undefined ? { ownTurn: true } : {}),
        ...(answersCard === undefined || reply.joined === true
          ? {}
          : { answersCard }),
        ...(reply.answers.length > 0
          ? { cardIds: reply.answers }
          : reply.typedAt === undefined
            ? { hostRow: { ...CARD_VERDICT_ROW, verdictsOf: reply.verdicts } }
            : { typedAt: reply.typedAt }),
      });
    } catch (err) {
      if (err instanceof ConflictException && err.errorCode === 'RUN_BUSY') {
        this.holdReply(runId, reply);
        // The turn that refused it may be over by now, with nothing left to
        // release it.
        if (!this.registry.has(runId) && !this.finalizing.has(runId)) {
          this.releaseHeldReplies(runId);
        }
        return;
      }
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `run ${runId} could not deliver a card's answer: ${reason}`,
      );
      this.giveUpReplies(runId, [reply], reason);
      if (reply.answers.length === 0) {
        await this.noteReplyNotTold(runId, reply, reason);
      }
      if (!this.registry.has(runId) && !this.finalizing.has(runId)) {
        this.releaseHeldReplies(runId);
      }
      return;
    } finally {
      this.leavingReplies.delete(reply);
    }
    await this.answerOutbox?.handedOver(runId, reply.answers);
    reply.settled?.();
  }

  private async noteReplyNotTold(
    runId: string,
    { text, typedAt }: CardReply,
    reason: string,
  ): Promise<void> {
    if (this.deleting.has(runId) || (await this.isArchived(runId))) {
      return;
    }
    await this.persist(
      this.em.fork(),
      runId,
      await this.seqs.reserve(runId),
      'system',
      null,
      {
        severity: 'warning',
        message:
          typedAt === undefined
            ? `The agent was not told your answer on the card: ${reason}. Send it a message to go on.`
            : `The agent did not get your note: ${reason}.${(await this.standsInThread(runId, typedAt)) ? '' : ` You wrote: “${text}”`}`,
      },
    ).catch((err: unknown) => {
      this.logger.error(
        `run ${runId} could not say that a card's reply was not told: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /** Whether the message typed at `typedAt` was written before its turn failed to start. */
  private async standsInThread(
    runId: string,
    typedAt: string,
  ): Promise<boolean> {
    const newest = newestTyped(
      await this.itemDao.newestUserMessages(runId, 1, this.em.fork()),
    );
    return newest?.typedAt === Date.parse(typedAt);
  }

  /**
   * Retire one owned card as `unanswerable` — its owner superseded it. A card
   * the registry no longer holds is still closed (a boot whose rehydration
   * never reached it leaves it on screen) unless the transcript already closes
   * it: one card, one closing row, or an answered card would draw as expired.
   */
  async retireOwnedCard(
    runId: string,
    requestId: string,
    toolName: string,
    cause?: UnanswerableWire['cause'],
  ): Promise<void> {
    const em = this.em.fork();
    if (
      this.approvals.abandon(runId, requestId) === null &&
      (
        await this.itemDao.rowsByPayloadId(
          runId,
          ['approval_verdict', 'unanswerable'],
          [requestId],
          undefined,
          em,
        )
      ).length > 0
    ) {
      return;
    }
    await this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'unanswerable',
      null,
      {
        id: requestId,
        toolName,
        ...(cause === undefined ? {} : { cause }),
      } satisfies UnanswerableWire,
    );
    if (!this.registry.has(runId)) {
      this.announceAwaiting(runId);
    }
  }

  /**
   * Close the run's standing owned card and forget its column — an archived
   * chat refuses messages, so a verdict pressed there could never reach the
   * agent. Read from the column rather than the registry, which a boot may not
   * have rehydrated.
   */
  private async retireStandingCard(runId: string): Promise<void> {
    try {
      await this.goalCards?.retireRun(runId);
      // Read again, after the stop: a proposal raised while the turn was being
      // cancelled is the one standing now.
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      const cardId = standingProposalCardId(run?.pendingTeamProposal ?? null);
      if (cardId !== null) {
        await this.retireOwnedCard(runId, cardId, HOST_PROPOSE_TEAM_TOOL);
        await this.runDao.setPendingTeamProposal(runId, null, em);
      }
      const projectCardId = teamProjectCardId(
        run?.pendingTeamProjectCard ?? null,
      );
      if (projectCardId !== null) {
        await this.retireOwnedCard(
          runId,
          projectCardId,
          teamProjectCardTool(run?.pendingTeamProjectCard ?? null),
        );
        await this.runDao.setPendingTeamProjectCard(runId, null, em);
      }
      const memberQuestions = memberQuestionIds(
        run?.pendingMemberQuestions ?? null,
      );
      for (const requestId of memberQuestions) {
        await this.retireOwnedCard(runId, requestId, HOST_QUESTION_TOOL);
      }
      if (memberQuestions.length > 0) {
        await this.runDao.setPendingMemberQuestions(runId, null, em);
      }
    } catch (err) {
      this.logCardLeftOpen(runId, err);
    }
    for (const entry of this.approvals.listByRun(runId)) {
      if (
        entry.toolName === HOST_BROWSER_HOST_CARD ||
        entry.toolName === HOST_PROPOSE_SCHEDULE_TOOL
      ) {
        await this.retireOwnedCard(
          runId,
          entry.requestId,
          entry.toolName,
        ).catch((err: unknown) => this.logCardLeftOpen(runId, err));
      }
    }
  }

  private logCardLeftOpen(runId: string, err: unknown): void {
    this.logger.error(
      `run ${runId} could not close its standing card on archive: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  /**
   * Raise a deferred card and answer the agent at once.
   *
   * ONE per run, and a second DIFFERENT question is refused rather than stacked.
   * The durable half is a single column, so two standing cards would leave one
   * of them unable to survive a restart — and the agent has in any case just
   * been told to stop, so a second ask in the same turn is it not doing that.
   * An IDENTICAL re-ask is answered `posted` again without raising anything,
   * which is the deferred twin of `StandingQuestions`' adopt.
   */
  private askUserDeferred(
    em: EntityManager,
    runId: string,
    key: string,
    questions: HostQuestion[],
    title: string | null,
    artifacts: readonly string[],
    origin: RowOrigin | undefined,
    stopped: () => boolean,
    reply: string | null,
  ): Promise<HostQuestionOutcome> {
    return this.withDeferredClaim(
      runId,
      key,
      () =>
        this.raiseDeferredQuestion(
          em,
          runId,
          key,
          { questions, title, artifacts, reply },
          origin,
          stopped,
        ),
      stopped,
    );
  }

  /**
   * A card a holding CLI's turn ended on, already drawn under `requestId`,
   * kept standing as a deferred question of the run, beside any other.
   */
  private keepQuestionStanding(
    em: EntityManager,
    runId: string,
    asked: AskedQuestions,
    requestId: string,
  ): Promise<HostQuestionOutcome> {
    return this.commitDeferredCard(
      em,
      runId,
      { kind: 'question', requestId, ...asked },
      null,
      'the question card could not be kept',
    );
  }

  /** Whether a card of an earlier turn still puts this question to the user. */
  private async standsAlready(
    runId: string,
    asked: AskedQuestions,
  ): Promise<boolean> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return readPendingCards(run?.pendingQuestion ?? null).some((card) =>
      asksTheSame(card, asked),
    );
  }

  private proposePlanDeferred(
    em: EntityManager,
    runId: string,
    plan: HostPlan,
    origin: RowOrigin | undefined,
  ): Promise<HostPlanOutcome> {
    const key = deferredPlanKey(plan);
    return this.withDeferredClaim(runId, key, () =>
      this.raiseDeferredCard(
        em,
        runId,
        key,
        async (requestId) => ({
          kind: 'plan',
          requestId,
          title: plan.title,
          steps: plan.steps,
        }),
        origin,
      ),
    );
  }

  private proposeProjectInstructionsDeferred(
    em: EntityManager,
    runId: string,
    change: HostProjectInstructions,
    origin: RowOrigin | undefined,
  ): Promise<HostProjectInstructionsOutcome> {
    const key = projectInstructionsCardKey(change);
    return this.withDeferredClaim(runId, key, () =>
      this.raiseDeferredCard(
        em,
        runId,
        key,
        async (requestId) => ({ kind: 'project', requestId, change }),
        origin,
      ),
    );
  }

  private proposePluginDeferred(
    em: EntityManager,
    runId: string,
    proposal: HostPluginProposal,
    origin: RowOrigin | undefined,
  ): Promise<HostPluginOutcome> {
    const key = pluginCardKey(proposal);
    return this.withDeferredClaim(runId, key, () =>
      this.raiseDeferredCard(
        em,
        runId,
        key,
        async (requestId) => ({ kind: 'plugin', requestId, proposal }),
        origin,
      ),
    );
  }

  private proposeResourceDeferred(
    em: EntityManager,
    runId: string,
    card: HostResourceCard,
    origin: RowOrigin | undefined,
  ): Promise<HostResourceOutcome> {
    const key = resourceCardKey(card);
    return this.withDeferredClaim(runId, key, () =>
      this.raiseDeferredCard(
        em,
        runId,
        key,
        async (requestId) => ({ kind: 'resource', requestId, card }),
        origin,
      ),
    );
  }

  /**
   * Claim the run's one deferred slot SYNCHRONOUSLY, before the first await.
   *
   * The standing check reads the run row, so two different asks racing in one
   * tick both found nothing standing, both drew a card, and only the second
   * survived in `Run.pendingQuestion`. An identical ask in flight shares the
   * first one's outcome. One Stop has reached is waited out instead: it raises
   * no card, and the turn asking now is another one.
   */
  private withDeferredClaim<
    T extends
      | HostQuestionOutcome
      | HostPlanOutcome
      | HostProjectInstructionsOutcome
      | HostPluginOutcome
      | HostResourceOutcome,
  >(
    runId: string,
    key: string,
    raise: () => Promise<T>,
    stopped?: () => boolean,
  ): Promise<T> {
    const inFlight = this.deferredAsks.get(runId);
    if (inFlight?.stopped?.() === true) {
      return inFlight.outcome
        .catch(() => undefined)
        .then(() => this.withDeferredClaim(runId, key, raise, stopped));
    }
    if (inFlight !== undefined) {
      return (
        inFlight.key === key
          ? inFlight.outcome
          : Promise.resolve({
              status: 'unavailable' as const,
              reason: QUESTION_ALREADY_STANDING,
            })
      ) as Promise<T>;
    }
    const outcome = raise();
    this.deferredAsks.set(runId, { key, outcome, stopped });
    return outcome.finally(() => {
      if (this.deferredAsks.get(runId)?.outcome === outcome) {
        this.deferredAsks.delete(runId);
      }
    });
  }

  /** What the cards already in the column answer a new one, or null when the run is parked on none. */
  private async standingCard(
    em: EntityManager,
    runId: string,
    adopts: (standing: PendingCardSnapshot) => boolean,
  ): Promise<
    { status: 'posted' } | { status: 'unavailable'; reason: string } | null
  > {
    const run = await this.runDao.getById(runId, em);
    const standing = readPendingCards(run?.pendingQuestion ?? null);
    if (standing.length === 0) {
      return null;
    }
    return standing.some(adopts)
      ? { status: 'posted' }
      : { status: 'unavailable', reason: QUESTION_ALREADY_STANDING };
  }

  /** {@link askUserDeferred}'s body, once the run's claim is held. */
  private async raiseDeferredQuestion(
    em: EntityManager,
    runId: string,
    key: string,
    {
      questions,
      title,
      artifacts,
      reply,
    }: {
      questions: HostQuestion[];
      title: string | null;
      artifacts: readonly string[];
      reply: string | null;
    },
    origin: RowOrigin | undefined,
    stopped: () => boolean,
  ): Promise<HostQuestionOutcome> {
    const standing = await this.standingCard(em, runId, (card) =>
      asksTheSame(card, { title, questions }),
    );
    if (standing !== null) {
      return standing;
    }
    const requestId = randomUUID();
    const cardQuestions = hostCardQuestions(questions);
    const snapshot: PendingQuestionSnapshot = {
      kind: 'question',
      requestId,
      title,
      questions,
    };
    const attached = await this.questionAttachments?.cardFields(
      runId,
      cardQuestions,
      artifacts,
    );
    const askedBack = await askedBackFields(
      this.itemDao,
      runId,
      null,
      questions,
      reply,
      null,
      em,
    );
    if (stopped()) {
      return ASKED_AFTER_STOP;
    }
    return this.commitDeferredCard(
      em,
      runId,
      snapshot,
      {
        id: requestId,
        toolName: HOST_QUESTION_TOOL,
        input: deferredCardInput(snapshot),
        questions: cardQuestions,
        ...attached,
        ...askedBack,
        ...originFields(origin),
      },
      'the question card could not be written',
      stopped,
    );
  }

  /**
   * A plan or project card put up deferred, unless the run already
   * stands on one: the same card adopted, a different one refused.
   */
  private async raiseDeferredCard(
    em: EntityManager,
    runId: string,
    key: string,
    snapshotOf: (requestId: string) => Promise<PendingCardSnapshot>,
    origin: RowOrigin | undefined,
  ): Promise<{ status: 'posted' } | HostSinkUnavailable> {
    const standing = await this.standingCard(em, runId, (card) =>
      adoptsStanding(card, key),
    );
    if (standing !== null) {
      return standing;
    }
    const snapshot = await snapshotOf(randomUUID());
    return this.commitDeferredCard(
      em,
      runId,
      snapshot,
      {
        id: snapshot.requestId,
        toolName: deferredCardTool(snapshot),
        input: deferredCardInput(snapshot),
        ...originFields(origin),
      },
      'the card could not be written',
    );
  }

  /**
   * Persist the card, then the column that points at it, then track it. A
   * null `row` is a card already drawn.
   *
   * The column is written AFTER the row: a pointer written first would survive
   * a failed persist as a run parked on a card that was never drawn. A Stop
   * during either write (`stopped`) closes the card in place of tracking it.
   */
  private async commitDeferredCard(
    em: EntityManager,
    runId: string,
    snapshot: PendingCardSnapshot,
    row: Record<string, unknown> | null,
    failureReason: string,
    stopped?: () => boolean,
  ): Promise<{ status: 'posted' } | { status: 'unavailable'; reason: string }> {
    try {
      if (row !== null) {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          'approval_request',
          null,
          row,
        );
      }
      await this.changePendingCards(runId, (cards) => [...cards, snapshot], em);
      if (stopped?.() === true) {
        await this.clearOwnPendingCard(runId, snapshot.requestId, em);
        await this.closeUnraisedCard(
          em,
          runId,
          snapshot.requestId,
          deferredCardTool(snapshot),
        );
        return ASKED_AFTER_STOP;
      }
    } catch (err) {
      // Logged and replaced: a persist failure names an absolute database path, and this reason goes to a model whose
      // provider is off this machine.
      this.logger.error(
        `run ${runId} could not put a deferred card on screen: ${err instanceof Error ? err.message : String(err)}`,
      );
      return failedInside(failureReason);
    }
    this.trackDeferredCard(runId, snapshot);
    this.announceAwaiting(runId);
    return { status: 'posted' };
  }

  /** Turn off the buttons of a card that was drawn and will not be tracked. */
  private async closeUnraisedCard(
    em: EntityManager,
    runId: string,
    cardId: string,
    toolName: string,
  ): Promise<void> {
    await this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'unanswerable',
      null,
      { id: cardId, toolName },
    );
  }

  /** {@link createChat} for a client's press, which may be repeated under the same `runId`. */
  startChat(input: Parameters<ChatService['createChat']>[0]): Promise<RunWire> {
    return this.messageSends.startRun(
      input.runId,
      async (runId) =>
        (await this.listChats('all', { runId }, { includeSystem: true }))[0],
      () => this.createChat(input),
    );
  }

  async createChat(input: {
    /** The id the run takes; absent, one is generated. */
    runId?: string;
    agentKind: AgentKind;
    cwd: string;
    /**
     * What `cwd` had checked out at this moment, read by the client — the fixed
     * point the diff view measures against. Absent for a folder that is not a
     * repository or has no commits yet, which is a real answer and stored as
     * null; see {@link Run.startSha}.
     */
    startSha?: string;
    startDirty?: boolean;
    model?: string;
    title?: string;
    approval?: ChatApprovalMode;
    effort?: string;
    contextWindow?: string;
    autoCompactPercent?: number;
    modelParameters?: Record<string, string>;
    configDir?: string;
    /**
     * The app's global custom instructions as they stand right now. Snapshotted
     * onto the row below, so a later edit reaches the next chat and not this
     * one — see {@link Run.customInstructions} for why that is deliberate.
     */
    customInstructions?: string;
    /** The app's reply language as it stands now, snapshotted the same way. */
    replyLanguage?: string;
    /**
     * What the board card this chat works asks of it — its label instructions
     * and the report ask, already composed. Absent for every ordinary chat;
     * see {@link Run.taskInstructions} for why it is not joined into the
     * field above.
     */
    taskInstructions?: string;
    /**
     * The library team this chat edits, and what the agent is told about
     * its file — both absent for every chat outside the team builder's
     * panel. Composed by `TeamChatService`, which is the one place that
     * knows where the library keeps its files.
     */
    editsTeamSlug?: string;
    /** The project whose overlay of that team the chat edits beside it; with no team, the project this chat is the own chat of. */
    editsProjectId?: string | null;
    /** Marks the command center's manager chat (`Run.commandCenter`). */
    commandCenter?: boolean;
    teamInstructions?: string;
    /** The saved agent this chat works as. Its settings are the ones above; the copy is what only its file says. */
    agent?: { id: string; copy: RunAgentCopy };
    /**
     * The user's per-CLI switches, snapshotted like the instructions above;
     * an option absent from it reads as that option's declared default.
     */
    agentOptions?: AgentOptionsSnapshot;
    /**
     * A conversation this CLI already holds, taken over instead of started —
     * the new thread resumes it, and opens on the transcript it already had.
     */
    resumeSessionId?: string;
    /**
     * The board task this chat is the work for, or absent for every ordinary
     * chat. Set at creation because the settle path finds a task through it:
     * a run that learned its task later would have a window in which its own
     * terminal status could arrive with nothing to move.
     */
    taskId?: string;
    /**
     * That card's own identifier (`GEN-12`), passed in rather than looked up:
     * this module may not read the tasks module, and the caller holds both
     * halves of it already. See `Run.taskIdentifier`.
     */
    taskIdentifier?: string;
    /** Where that card's run was put to work. See `Run.workplace`. */
    workplace?: TaskRunPlace;
    /** The autopilot or a schedule opens this chat, not the user. See `Run.startedUnattended`. */
    startedUnattended?: boolean;
    /**
     * Which group to file this chat under, when the caller knows better than
     * the folder rule below.
     *
     * A board's run works in a WORKTREE, so the folder it runs in is one
     * nothing has ever been filed under — the auto rule would answer null for
     * every task run, while the project it belongs to names a group outright.
     * Explicit `null` files it loose; absent falls through to the rule.
     */
    groupId?: string | null;
    /**
     * The project this chat was started under by choice — a run
     * configuration's or the composer's pick: an id binds it, null means none,
     * absent leaves it to the card and the folder (`ProjectScopeService`).
     */
    projectId?: string | null;
    /**
     * The message the client is about to send as this chat's first. Read once,
     * to list the memory entries it matches first in the run's index; never
     * stored.
     */
    firstMessage?: string;
    /**
     * The run this chat analyses and the seq its reads stop at — set only by
     * `ThreadAnalysisService.start`. See `Run.analysisSourceRunId`.
     */
    analysisSource?: {
      runId: string;
      seq: number;
      working: boolean;
      purpose?: AnalysisPurpose;
    };
    /**
     * The library team this chat analyses and the runs it reads — set
     * only by `ThreadAnalysisService.startTeam`. See
     * `Run.analysisTeamSlug`.
     */
    analysisTeam?: AnalysedTeam;
    /**
     * The system analysis started from Settings: the threads it reads, each
     * pinned at its snapshot, and the digest it was started on, frozen
     * (`Run.analysisRuns`, `Run.analysisDigest`). Hidden like every analysis.
     */
    analysisSystem?: { runs: AnalysedRun[]; digest: string };
  }): Promise<RunWire> {
    const cwd = resolveValidCwd(input.cwd);
    this.assertApprovalSupported(input.agentKind, input.approval);
    this.assertAllowListHeld(input.agentKind, input.agent?.copy ?? null);
    this.assertEffortSupported(
      input.agentKind,
      input.effort ?? null,
      input.model ?? null,
      input.configDir ?? null,
    );
    // Canonicalized HERE, at the one moment the value is chosen, so the row
    // holds the path that was actually checked — the same contract `cwd` above
    // has. Each turn re-resolves it anyway (a directory can be deleted between
    // creation and a turn), which is what keeps a vanished profile from
    // reaching the child, where claude would CREATE it and report a login
    // failure about a directory nobody meant to name.
    const configDir = this.resolveConfigDir(input.agentKind, input.configDir);
    const scopeFacts = {
      taskId: input.taskId ?? null,
      cwd,
      projectId: input.projectId,
    };
    const placement = await this.projectScope.placeNewRun(scopeFacts);
    // Which sidebar group claims a chat opened in this folder. Resolved HERE
    // rather than by the caller so the rule holds for every chat the daemon
    // creates, and against the CANONICAL cwd above rather than the one the
    // request spelled — a group's folder is canonical too, so a symlinked path
    // matches the rule the user actually set.
    //
    // Checked against `undefined` rather than nullish: an explicit null is a
    // caller filing this chat loose, which the rule must not then overturn.
    const groupId =
      input.groupId !== undefined
        ? input.groupId
        : await this.groups.groupForNewRun({
            cwd,
            chosenProjectGroupId: placement.chosenProjectGroupId,
          });
    // BEFORE the run row exists. A CLI that has to bring the conversation
    // across can refuse (it was deleted, it is under another profile), and a
    // refusal must leave no half-made thread behind — the user gets the CLI's
    // own sentence instead of a chat whose first message dies on a session
    // nobody can find.
    if (input.resumeSessionId !== undefined) {
      await this.cliSessions.prepare(
        input.agentKind,
        input.resumeSessionId,
        cwd,
        configDir,
      );
    }
    const placed = placedFacts(scopeFacts, placement);
    const { indexIds, ...memory } = await this.memory.runSnapshot(
      placed,
      input.firstMessage,
    );
    const knowledge = await this.knowledge.runSnapshot(placed);
    const em = this.em.fork();
    const run = await this.runDao.create(
      {
        ...(input.runId === undefined ? {} : { id: input.runId }),
        teamId: null,
        profileId: (await this.profiles?.ownId()) ?? null,
        status: 'pending',
        agentKind: input.agentKind,
        cwd,
        // The client's reading of the folder, taken a moment ago. Stored as
        // given: the daemon runs no git, so there is nothing here it could
        // check the pair against, and re-reading it later would answer about a
        // different moment than the one the chat began at.
        startSha: input.startSha ?? null,
        startDirty: input.startDirty ?? null,
        model: input.model ?? null,
        effort: input.effort ?? null,
        contextWindow: input.contextWindow ?? null,
        autoCompactPercent: input.autoCompactPercent ?? null,
        modelParameters: writeModelParameters(input.modelParameters),
        configDir,
        // Blank normalizes to null so "typed nothing" and "cleared the box"
        // are one state in the row, and the turn input below cannot hand an
        // adapter an empty string to compose around.
        customInstructions: input.customInstructions?.trim() || null,
        replyLanguage: input.replyLanguage?.trim() || null,
        projectId: placement.projectId,
        projectSource: placement.source,
        projectInstructions: placement.instructions,
        ...memory,
        ...knowledge,
        taskInstructions: input.taskInstructions?.trim() || null,
        editsTeamSlug: input.editsTeamSlug ?? null,
        editsProjectId: input.editsProjectId ?? null,
        commandCenter: input.commandCenter === true ? true : null,
        teamInstructions: input.teamInstructions?.trim() || null,
        agentId: input.agent?.id ?? null,
        workerName: input.agent?.copy.name ?? null,
        agentCopy:
          input.agent === undefined
            ? null
            : writeRunAgentCopy(input.agent.copy),
        agentOptions: writeAgentOptions(input.agentOptions),
        groupId,
        taskId: input.taskId ?? null,
        taskIdentifier: input.taskIdentifier ?? null,
        workplace: input.workplace ?? null,
        startedUnattended: input.startedUnattended === true ? true : null,
        analysisSourceRunId: input.analysisSource?.runId ?? null,
        analysisSourceSeq: input.analysisSource?.seq ?? null,
        analysisSourceWorking: input.analysisSource?.working ?? null,
        analysisPurpose:
          input.analysisSystem !== undefined
            ? 'system'
            : (input.analysisSource?.purpose ?? null),
        analysisTeamSlug: input.analysisTeam?.slug ?? null,
        analysisRuns:
          input.analysisSystem !== undefined
            ? writeAnalysedRuns(input.analysisSystem.runs)
            : input.analysisTeam === undefined
              ? null
              : writeAnalysedRuns(input.analysisTeam.runs),
        analysisDigest: input.analysisSystem?.digest ?? null,
        title: input.title ?? null,
        // New chats always carry an explicit mode; only pre-selector rows
        // stay null.
        approval: this.initialApproval(input.agentKind, input.approval),
      },
      em,
    );
    // Announced as soon as the row is durable, ahead of `adoptSession`: a throw
    // there leaves this row behind, and it must still be announced.
    this.bus.publishRunCreated({
      runId: run.id,
      createdAt: run.createdAt.toISOString(),
    });
    await this.memory.countIndexShows(indexIds);
    if (input.resumeSessionId !== undefined) {
      await this.adoptSession(em, run.id, input, cwd, configDir);
      // The conversation's last turn ended in the user's terminal, so `pending`
      // would promise a first turn that does not exist. Announced, since a
      // window can adopt this run off an earlier broadcast before the POST
      // answers; as `restored` because the user picked it a moment ago, which
      // is no news; `noTerminalItem` because no terminal row stands behind it.
      await this.setRunStatus(em, run.id, 'completed', {
        restored: true,
        noTerminalItem: true,
      });
      run.status = 'completed';
    }
    return this.toRunWire(run, (await this.wireReads([run], em)).of(run.id));
  }

  /**
   * Bind a fresh run to a conversation the CLI already holds, and fill the
   * thread with what was said in it.
   *
   * The session id goes on `node_state` — the same row a live turn writes and
   * reads — so nothing about resuming has to know that this thread began as an
   * import: the next turn finds a session id where it always looks and passes
   * it as `resumeSessionId`.
   *
   * The notice is written FIRST, at the transcript's head, and its wording is
   * the service's. Everything after it is the imported conversation, written
   * through the same `mapEventToItem` a live turn's events pass through — so an
   * imported message and a message this app watched arrive are the same row,
   * which is the whole point of doing it this way rather than with a second
   * row builder.
   *
   * Awaited rather than backgrounded: the POST is what the picker is waiting
   * on, and a thread that opens empty and fills in a few seconds later is
   * indistinguishable from one that failed. It also keeps the ordering safe —
   * the user cannot send a message into a transcript that is still being
   * written.
   */
  private async adoptSession(
    em: EntityManager,
    runId: string,
    input: { agentKind: AgentKind; resumeSessionId?: string },
    cwd: string,
    configDir: string | null,
  ): Promise<void> {
    const sessionId = input.resumeSessionId;
    if (sessionId === undefined) {
      return;
    }
    await this.nodeStateDao.saveSessionId(
      runId,
      SINGLE_AGENT_NODE,
      sessionId,
      em,
    );
    const { events, notice } = await this.cliSessions.importHistory(
      input.agentKind,
      sessionId,
      cwd,
      configDir,
    );
    if (notice !== null) {
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'system',
        null,
        // `severity: 'info'`, which is what keeps this out of the failure
        // chrome every other daemon-written notice earns. The rows this path
        // writes are the import REPORTING ITSELF — history left out, a record
        // that could not be read — not something going wrong, and dressing a
        // successful import in red is the exact complaint `isInfoNotice` was
        // added for.
        { message: notice, severity: 'info' },
      );
    }
    for (const event of events) {
      const item = mapEventToItem(event);
      if (item === null) {
        continue;
      }
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        item.kind,
        item.role,
        item.payload,
      );
    }
  }

  /**
   * The model settings this chat's CLI session fixed (`fixedPerSession`) that
   * hold a non-default value — what a model switch must carry across — after
   * refusing a patch that would change one or move to a model that cannot run
   * it. A resumed session cannot change them, so accepting either would fail
   * the next turn or silently run without them.
   *
   * A chat with no session and no turn in flight has nothing fixed. Read before the profile move,
   * so a refused patch changes nothing.
   */
  private async sessionFixedParameters(
    run: Run,
    patch: {
      model?: string | null;
      modelParameters?: Record<string, string> | null;
      configDir?: string | null;
    },
    em: EntityManager,
  ): Promise<Record<string, string>> {
    const listings = this.modelParameterListings;
    if (
      listings === undefined ||
      run.agentKind === null ||
      (patch.model === undefined && patch.modelParameters === undefined)
    ) {
      return {};
    }
    const node = await this.nodeStateDao.getByRunNode(
      run.id,
      SINGLE_AGENT_NODE,
      em,
    );
    // A first turn in flight has already spawned with today's values, though
    // its session id arrives only with the CLI's first line.
    if (!node?.agentSessionId && !this.registry.has(run.id)) {
      return {};
    }
    const fixed = (
      await listings.list(run.agentKind, run.model, run.configDir)
    ).parameters.filter((parameter) => parameter.fixedPerSession === true);
    if (fixed.length === 0) {
      return {};
    }
    const current = readModelParameters(run.modelParameters);
    const valueOf = (
      parameter: AgentModelParameter,
      parameters: Record<string, string>,
    ): string | null => parameters[parameter.id] ?? parameter.current;
    if (patch.modelParameters !== undefined) {
      const next = sanitizeModelParameters(patch.modelParameters);
      const changed = fixed.find(
        (parameter) => valueOf(parameter, next) !== valueOf(parameter, current),
      );
      if (changed) {
        throw new BadRequestException(
          'MODEL_PARAMETER_FIXED',
          `${changed.label} was set when this chat started and stays as it is for this conversation — start a new chat to change it`,
        );
      }
    }
    const carried = fixed.filter(
      (parameter) =>
        current[parameter.id] !== undefined &&
        current[parameter.id] !== parameter.current,
    );
    if (
      patch.model !== undefined &&
      patch.model !== run.model &&
      carried.length > 0
    ) {
      const offered = (
        await listings.list(
          run.agentKind,
          patch.model,
          patch.configDir !== undefined ? patch.configDir : run.configDir,
        )
      ).parameters;
      for (const parameter of carried) {
        const value = current[parameter.id]!;
        const there = offered.find((option) => option.id === parameter.id);
        if (
          there === undefined ||
          there.unavailableReason !== undefined ||
          !there.values.some((option) => option.id === value)
        ) {
          const valueLabel =
            parameter.values.find((option) => option.id === value)?.label ??
            value;
          throw new BadRequestException(
            'MODEL_SWITCH_REFUSED',
            `This chat started with ${parameter.label} ${valueLabel}, which ${patch.model ?? 'the default model'} cannot continue: ${there?.unavailableReason ?? 'it does not offer that setting'}. Start a new chat to use that model.`,
          );
        }
      }
    }
    return Object.fromEntries(
      carried.map((parameter) => [parameter.id, current[parameter.id]!]),
    );
  }

  /**
   * PATCH /v1/chats/:runId/settings — change what the NEXT turn runs as: the
   * approval mode, the model, the reasoning effort, or any combination. 400
   * for a non-auto mode on a cursor chat or an effort level the run's CLI does
   * not accept.
   *
   * `model` and `effort` are accepted WHILE A TURN IS RUNNING, deliberately.
   * This route has only ever described the next turn: a running turn's argv was
   * fixed when it spawned and no adapter can mutate it in flight, so a 409
   * refused a write whose meaning was unchanged either way — it only made the
   * user wait to express a choice that was going to apply later regardless.
   *
   * `approval` is the EXCEPTION, and 409s exactly as it used to. It is the
   * app's only permission control: `auto` is what makes the daemon
   * auto-approve every tool request. Accepting the write unconditionally meant
   * a user could flip `auto → ask`, get a 200 and a chip reading `ask`, then
   * send — and the turn that claimed the run in the window before the write
   * committed would run fully auto-approved under a UI that said otherwise.
   * For the two cosmetic fields an ACK that the NEXT turn honours is the whole
   * promise; for this one, ACK has to mean applied.
   *
   * `model: null` / `effort: null` are real values — they clear the run back
   * to the CLI's own default (no `--model` / `--effort` flag), which an
   * omitted key cannot express.
   *
   * `configDir` is the second exception and refuses on the SAME terms as
   * `approval`, for a different reason: it is not a value the next turn merely
   * reads. Switching profiles carries the CLI's own conversation into the new
   * one and retires the run's live process, and both of those are wrong to do
   * underneath a turn that is writing into the old profile as they happen.
   *
   * `taskInstructions` is NOT on the HTTP route — `UpdateChatSettingsDto` does
   * not carry it. Its callers are `TaskRunsService`, which refreshes a card's
   * label block and report ask before continuing the card's thread, and
   * `TaskLinkService`, which names the card a thread was attached to; it goes
   * through here so every write to a chat's run row keeps one owner. Like
   * `model`, it only describes the NEXT turn, so it needs no busy refusal.
   */
  async updateSettings(
    runId: string,
    patch: {
      approval?: ChatApprovalMode;
      model?: string | null;
      effort?: string | null;
      contextWindow?: string | null;
      autoCompactPercent?: number | null;
      modelParameters?: Record<string, string> | null;
      configDir?: string | null;
      taskInstructions?: string | null;
    },
  ): Promise<RunWire> {
    const em = this.em.fork();
    const run = assertChatRun(await this.runDao.getById(runId, em), runId);
    if (patch.approval !== undefined) {
      this.assertApprovalSupported(run.agentKind, patch.approval);
    }
    const sessionFixed = await this.sessionFixedParameters(run, patch, em);
    const profileMove =
      patch.configDir === undefined
        ? null
        : await this.moveToConfigDir(runId, run, patch.configDir, em);
    if (patch.effort !== undefined) {
      // The model this patch LEAVES the run on — its own if it is changing one,
      // otherwise the run's. Checking against the old model would refuse a level
      // that only the incoming one offers.
      this.assertEffortSupported(
        run.agentKind,
        patch.effort,
        patch.model !== undefined ? patch.model : run.model,
        // The profile this patch LEAVES the run on, for the reason the model
        // beside it takes its own: a switch in the same patch has already been
        // applied above, so `moved` is the newer answer where there is one.
        profileMove?.configDir ?? run.configDir,
      );
    }
    const dropsWindow =
      (patch.model !== undefined && patch.model !== run.model) ||
      (patch.contextWindow !== undefined &&
        patch.contextWindow !== run.contextWindow);
    const changes = {
      ...(patch.approval !== undefined ? { approval: patch.approval } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.effort !== undefined ? { effort: patch.effort } : {}),
      // A window size belongs to the MODEL that offered it, so a patch that
      // changes the model and says nothing about the window CLEARS it rather
      // than carrying it across: `1m` on a model with no such axis is
      // `-32602 Unknown model config option`, and `300k` on one whose sizes are
      // `272k|1m` is refused the same way. The user picks again from the new
      // model's own list, which is what the chip re-fetches anyway.
      ...(patch.contextWindow !== undefined
        ? { contextWindow: patch.contextWindow }
        : patch.model !== undefined
          ? { contextWindow: null }
          : {}),
      // …and the window MEASURED under the old choice goes with it. It is only
      // ever overwritten by a positive reading, and a model that has not yet
      // finished a turn on this machine reports none — so the new model's first
      // turn was drawn against the old model's window (`Context 175% full` after
      // moving a 350k conversation from a 1M model to a 200k one).
      ...(dropsWindow
        ? {
            contextWindowTokens: null,
            lastMetricsReading: withoutBreakdown(
              run.lastMetricsReading ?? null,
            ),
          }
        : {}),
      ...(patch.autoCompactPercent !== undefined
        ? { autoCompactPercent: patch.autoCompactPercent }
        : {}),
      // Cleared by a model change on exactly the window's own reasoning, and
      // more sharply: these axes belong to the model that enumerated them, and
      // one of them (`optimize_for`) exists on a single model of thirty-four —
      // so carrying a pick across a model switch sends a config option the new
      // model does not have, which is `-32602 Unknown model config option`.
      // The settings the chat's CLI session fixed are the exception: the guard
      // above has checked the new model offers them, and the session cannot
      // be resumed without them.
      ...(patch.modelParameters !== undefined
        ? { modelParameters: writeModelParameters(patch.modelParameters) }
        : patch.model !== undefined
          ? { modelParameters: writeModelParameters(sessionFixed) }
          : {}),
      // A prompt cache is per ACCOUNT, so the expiry and lifetime the old
      // profile's turns reported go with it: the new account starts cold, and
      // its first turn reports its own.
      ...(profileMove === null
        ? {}
        : {
            configDir: profileMove.configDir,
            promptCacheExpiresAt: null,
            promptCacheTtlMs: null,
          }),
      // Blank normalizes to null, as at creation.
      ...(patch.taskInstructions !== undefined
        ? { taskInstructions: patch.taskInstructions?.trim() || null }
        : {}),
    };
    // Captured before the write: `updateById` mutates this same
    // identity-mapped entity, so `run.approval` is already the NEW value by the
    // time it returns — the revert below needs the old one.
    const previousApproval = run.approval;
    // A turn in flight no longer refuses the change — it is HANDED it. The CLI
    // accepts a `set_permission_mode` on a turn already running and re-reads it
    // within milliseconds (probe-verified on claude 2.1.222), which is what the
    // CLI itself does when the user switches mode mid-turn, so refusing here
    // was a limitation of this service rather than of the agent.
    //
    // Only the case that is still genuinely unhonourable refuses: a turn with
    // no permission dialogue to be told through. `applyLive` reports that as
    // false, and it is a fact about how the turn SPAWNED — under
    // `--dangerously-skip-permissions` there is no prompt tool, so no message
    // can reintroduce a gate the process was started without, and ACKing one
    // would state a safety posture the user does not have.
    let deliveredLive = false;
    if (patch.approval !== undefined && this.registry.has(runId)) {
      const applyLive = this.liveApproval.get(runId);
      deliveredLive = applyLive?.(patch.approval) === true;
      if (!deliveredLive) {
        throw new ConflictException(
          'RUN_BUSY',
          'this turn is running without a permission gate, so its approval mode cannot be changed until it settles',
        );
      }
    }
    if (patch.approval !== undefined) {
      // Also when NO turn is in flight, which is the whole point: the run's
      // process is still alive and can ask permission before the next turn
      // opens, and this is the only record of what to answer it with.
      this.runPosture.set(runId, patch.approval);
    }
    if (dropsWindow) {
      this.contexts.forgetWindow(runId);
      this.partials.dropWindow(runId, SINGLE_AGENT_NODE);
    }
    await this.runDao.updateById(runId, changes, em);
    // A turn may have claimed the run DURING the write — after the check above
    // but before the flush — and `sendMessage` snapshots the row in its own
    // fork, so that turn may already be spawning under the OLD mode. ACKing
    // here would tell the user a permission mode the in-flight turn will not
    // honour, so the approval half is reverted and refused. The model/effort
    // half of the same PATCH is left applied: it only ever described the next
    // turn, so nothing about it is untrue.
    //
    // Skipped once the change was delivered LIVE: the turn that made
    // `registry.has` true is the very one that just took the new mode, so
    // reverting here would undo a change already in effect and refuse a
    // request that succeeded.
    if (
      patch.approval !== undefined &&
      !deliveredLive &&
      this.registry.has(runId)
    ) {
      await this.runDao.updateById(runId, { approval: previousApproval }, em);
      this.announceRefiled(await this.wireOf(run, em));
      throw new ConflictException(
        'RUN_BUSY',
        'a turn started while the approval change was in flight — retry once it settles',
      );
    }
    Object.assign(run, changes);
    if (profileMove !== null) {
      // AFTER the column is written, so a crash between the two leaves the run
      // on its old profile with no row claiming otherwise — and the row is
      // what the next turn reads. The transcript is where the user finds out
      // what a switch cost them, since nothing else on screen can say whether
      // the agent still remembers the conversation.
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'system',
        null,
        { message: profileMove.notice, severity: 'info' },
      );
    }
    return this.announceRefiled(await this.wireOf(run, em));
  }

  /**
   * Point this thread's next turns at another account, taking the CLI's own
   * conversation with them.
   *
   * REPORTED as "I wanna have ability to dynamically change config directory
   * for current claude threads to have an ability continue thread with other
   * account" — and the second half is the hard half. geniro's transcript is
   * geniro's own and never moves; what a profile holds is the CLI's session
   * store, and `--resume <id>` under a profile that does not hold the file
   * answers "No conversation found" (probed on 2.1.237 across two real
   * accounts). So a switch that only rewrote the column would silently hand
   * the user an agent with amnesia, under a transcript still showing the
   * conversation it had forgotten.
   *
   * Three things happen, in an order that is load-bearing:
   *
   * 1. REFUSE while a turn is running. That turn is appending to the old
   *    profile's session file, so a copy taken now carries a conversation
   *    missing its last minutes, and retiring the process under it would kill
   *    work the user asked for. `model` and `effort` are accepted mid-turn
   *    because they only describe the NEXT one; this does more than describe.
   * 2. CARRY the conversation (`AgentAdapter.carrySessionToConfigDir`). A CLI
   *    that cannot declares that limitation. When it supports carrying but
   *    the copy fails, keep the previous profile and conversation for a retry.
   * 3. RETIRE the run's live process. It was spawned with the old profile in
   *    its env and can never be told otherwise, so leaving it would serve the
   *    next turn from the account the user just switched away from.
   */
  private async moveToConfigDir(
    runId: string,
    run: Run,
    requested: string | null,
    em: EntityManager,
  ): Promise<{ configDir: string | null; notice: string } | null> {
    const agentKind = run.agentKind;
    if (agentKind === null) {
      throw new BadRequestException(
        'CONFIG_DIR_UNSUPPORTED',
        'this run has no agent of its own to point at a profile',
      );
    }
    const adapter = this.adapterFor(agentKind);
    const unsupported = adapter.getConfig().configDir.unavailableReason;
    if (unsupported !== null) {
      throw new BadRequestException('CONFIG_DIR_UNSUPPORTED', unsupported);
    }
    const next = requested === null ? null : resolveValidConfigDir(requested);
    if (next === run.configDir) {
      // Not an error — a picker can re-choose what is already chosen — but
      // nothing should be copied, nothing retired and nothing announced.
      return null;
    }
    // BUSY is wider than "a turn is claimed", and the difference is a
    // SUB-AGENT. `ProcessRegistry` tracks TURNS, and a delegate routinely
    // outlives the one that launched it: an un-bracketed delegate goes on
    // producing rows after its turn's `result` line, which is exactly what
    // {@link leaseOnDelegateRow} exists to keep the badge honest about. In that
    // window the registry is empty while the run row reads `running` and a
    // delegate is alive INSIDE the process this switch would close — so a
    // registry-only guard would kill the sub-agent's work outright, and copy a
    // session file mid-append while it was at it. The run's own reading is the
    // authority, with the registry covering the window before a claimed turn
    // has written one and `heldRuns` covering a turn deferred for a BRACKETED
    // delegate.
    if (
      this.registry.has(runId) ||
      run.status === 'running' ||
      (this.heldRuns.get(runId)?.open ?? 0) > 0
    ) {
      throw new ConflictException(
        'RUN_BUSY',
        'this chat is still working — switching account moves its conversation and restarts its agent, so wait until the reply and its sub-agents have finished',
      );
    }
    const node = await this.nodeStateDao.getByRunNode(
      runId,
      SINGLE_AGENT_NODE,
      em,
    );
    const sessionId = node?.agentSessionId ?? null;
    const carried =
      sessionId === null
        ? // Nothing has been said yet, so there is nothing to carry and no
          // caveat to print — this is the clean case, not a degraded one.
          { carried: true as const }
        : await adapter.carrySessionToConfigDir({
            sessionId,
            from: run.configDir,
            to: next,
          });
    if (
      !carried.carried &&
      adapter.getConfig().configDir.sessionCarryUnavailableReason === null
    ) {
      throw new ConflictException(
        'SESSION_CARRY_FAILED',
        `could not switch account without its conversation: ${carried.reason}`,
      );
    }
    this.sessions.close(runId, 'its account was switched');
    // Every reading this run is holding was taken from the OLD account, and a
    // profile is a whole different subscription: the kept metrics reading
    // carries that account's PLAN LIMITS, so serving it here reports one
    // account's plan under another's name — the same "different account plan"
    // this switch's own notice exists to prevent, reached from the other side.
    // Measured on the two profiles in front of me: `max` against `team`.
    await this.runDao.rememberMetricsReading(runId, null, em);
    if (!carried.carried) {
      // Only when the conversation did NOT come along. The count measures a
      // CONVERSATION, so it survives a move that brought one and is meaningless
      // after one that did not — exactly the rule `forgetContext` already
      // states for a compaction, which is the same event seen from inside.
      this.contexts.forgetTokens(runId);
      await this.runDao.forgetContext(runId, em);
    }
    const profile = next === null ? 'the default profile' : basename(next);
    const moved = carried.carried
      ? `Now running as ${profile} — its conversation came too.`
      : `Now running as ${profile} — fresh conversation from here (${carried.reason}).`;
    // NO override clause. This used to append "Overridden — this folder pins
    // <profile> in <file>", and the override it announced does not exist:
    // measured on claude 2.1.247 from a folder whose `.claude/settings.local
    // .json` carries `env.CLAUDE_CONFIG_DIR`, the variable geniro sets decided
    // the profile every time, and setting none loaded the CLI's default rather
    // than the folder's. So the sentence told a user their switch had not taken
    // effect when it had — the worst shape a notice can have, since it is
    // unfalsifiable from inside the app. Short on purpose besides: this is a
    // centred one-line transcript note.
    return { configDir: next, notice: moved };
  }

  /**
   * Refuse an approval mode the run's CLI does not honour.
   *
   * Asked of the adapter (`config.approval.modes`) rather than branched on the agent
   * kind, for the same reason as {@link assertEffortSupported}: which modes
   * exist is that CLI's fact. Refusing here — where the choice is made — is
   * deliberate and differs from a team member's visible degrade: a chat's
   * mode is picked interactively, so the honest answer is "no" rather than a
   * control that silently means something else.
   */
  private assertApprovalSupported(
    agentKind: AgentKind | null,
    approval: ChatApprovalMode | undefined,
  ): void {
    if (approval === undefined || agentKind === null) {
      return;
    }
    const adapter = this.adapterFor(agentKind);
    if (!adapter.getConfig().approval.modes.includes(approval)) {
      throw new BadRequestException(
        'APPROVAL_MODE_UNSUPPORTED',
        `${agentKind} does not support the approval mode '${approval}'`,
      );
    }
  }

  /** Refuse a saved agent whose list of allowed MCP servers the run's CLI cannot hold it to: without the list its turns would reach every server of the CLI's. */
  private assertAllowListHeld(
    agentKind: AgentKind,
    copy: RunAgentCopy | null,
  ): void {
    const reason =
      this.adapterFor(agentKind).getConfig().mcp.allowListUnavailableReason;
    if (copy?.mcpAllowed === undefined || reason === null) {
      return;
    }
    throw new BadRequestException(
      'MCP_ALLOW_LIST_UNSUPPORTED',
      `${copy.name} may use only the MCP servers on its list, and ${agentKind} cannot be held to one: ${reason}. Take the list off the agent or run it on another CLI.`,
    );
  }

  /**
   * A stored approval mode, kept only when the CLI offers it — what a caller
   * that did not just pick the mode (a board card, the builder's default)
   * sends, so a mode a CLI stopped offering falls back to the new-chat default
   * instead of refusing the run. A mode picked in a request is still refused
   * ({@link assertApprovalSupported}).
   */
  offeredApproval(
    kind: AgentKind,
    approval: ChatApprovalMode | null | undefined,
  ): ChatApprovalMode | undefined {
    if (approval === null || approval === undefined) {
      return undefined;
    }
    return this.adapterFor(kind).getConfig().approval.modes.includes(approval)
      ? approval
      : undefined;
  }

  /**
   * The mode a NEW chat starts in: what the user picked, else the app's
   * preferred default — narrowed to what that CLI actually honours.
   *
   * `auto` is the floor rather than a per-CLI default anyone has to declare:
   * running unattended is the one thing no CLI here can refuse, so a CLI
   * without a permission channel lands there by construction instead of by an
   * `if` naming it.
   */
  initialApproval(
    kind: AgentKind,
    picked: ChatApprovalMode | undefined,
  ): ChatApprovalMode {
    if (picked !== undefined) {
      return picked;
    }
    const modes = this.adapterFor(kind).getConfig().approval.modes;
    return modes.includes(CHAT_DEFAULT_APPROVAL)
      ? CHAT_DEFAULT_APPROVAL
      : 'auto';
  }

  /** The adapter driving one agent kind — the single kind→adapter dispatch. */
  private adapterFor(kind: AgentKind): AgentAdapter {
    return this.adapters.for(kind);
  }

  /**
   * Refuse an effort level the run's CLI does not accept.
   *
   * Asked of the adapter rather than branched on the agent kind: the levels
   * are that CLI's vocabulary, and a CLI with none lists nothing — so the same
   * check both rejects `xhigh` on cursor (no effort control at all) and
   * `ultrathink` on claude (a value it warns about and ignores). Without it
   * the flag would reach the child and the turn would silently run at a
   * different effort than the one acknowledged.
   */
  private assertEffortSupported(
    agentKind: AgentKind | null,
    effort: string | null,
    /**
     * The model this run will actually use, when one is named. It is what makes
     * the refusal exact for a CLI whose levels belong to the model rather than
     * to the binary — see {@link EffortsService.accepts}, which consults only a
     * listing already held so this stays off the request's critical path.
     */
    model: string | null = null,
    /**
     * And the ACCOUNT, for the same reason: the levels a model offers belong to
     * the subscription, so the listing this consults is now held per profile.
     * Passing the run's own is what keeps the check exact instead of silently
     * reading another account's answer.
     */
    configDir: string | null = null,
  ): void {
    if (effort === null || agentKind === null) {
      return;
    }
    if (!this.efforts.accepts(agentKind, effort, model, configDir)) {
      throw new BadRequestException(
        'EFFORT_UNSUPPORTED',
        `${agentKind} does not accept the reasoning effort '${effort}'`,
      );
    }
  }

  /**
   * The canonical form of a chat's chosen config directory, or null when none
   * was chosen.
   *
   * REFUSES a CLI that has no such mechanism, rather than stripping the
   * field the way the team executor does for a team member. The two differ
   * because the choice does: a team can be imported from YAML naming a
   * config directory on a CLI the team editor never offered the field for, so
   * dropping it with a visible notice is the only way to run the team at all;
   * a chat's directory is picked interactively one control away from the agent
   * picker, so the honest answer is "no" — the same reasoning as
   * {@link assertApprovalSupported}.
   *
   * The adapter owns the verdict (`AdapterConfig.configDir.unavailableReason`),
   * so no agent is named here.
   */
  private resolveConfigDir(
    agentKind: AgentKind,
    configDir: string | undefined,
  ): string | null {
    if (configDir === undefined) {
      return null;
    }
    const reason =
      this.adapterFor(agentKind).getConfig().configDir.unavailableReason;
    if (reason !== null) {
      throw new BadRequestException('CONFIG_DIR_UNSUPPORTED', reason);
    }
    return resolveValidConfigDir(configDir);
  }

  /**
   * Permanently delete every chat shelved longer ago than `olderThanDays`.
   *
   * The archive is where a thread goes to stop cluttering the desk, and nothing
   * ever took anything out of it — so it grows for the life of the install, and
   * the one-way delete beside it is per-row. This is that delete, applied on a
   * clock the user sets.
   *
   * **It is the SAME one-way door**, not a gentler one: the full teardown per
   * run, so a swept run loses its rows, its attachments, its call tokens and
   * its kept session exactly as a pressed delete does, and `usage_events` survives for
   * the reason it survives there — a lifetime spend total must not shrink
   * because a conversation was tidied away. There is no trash and none is
   * planned, which is why the POLICY lives with the user (the retention window
   * is a setting they choose, and its absence means never) and only the
   * MECHANISM lives here.
   *
   * The window is measured from `archivedAt` — when the thread was shelved —
   * and never from `updatedAt` or `createdAt`. Those answer "when was this
   * conversation last touched", which is a different question: a chat from
   * February archived yesterday has been on the shelf for one day, and sweeping
   * it because the conversation is old would delete a thread the user filed
   * away this week.
   *
   * Runs are deleted ONE AT A TIME and a failure does not stop the sweep: each
   * teardown waits on that run's own in-flight work, and one run that cannot be
   * torn down (a turn that will not settle) must not strand every older chat
   * behind it. The count is what was actually destroyed, so a caller can tell a
   * partial sweep from a complete one.
   */
  async sweepArchived(olderThanDays: number): Promise<{ deleted: number }> {
    return this.sweepArchivedBefore(archivedCutoff(olderThanDays, new Date()));
  }

  /** The sweep from a cutoff already fixed; {@link sweepArchived} measures one from now. */
  async sweepArchivedBefore(cutoff: Date): Promise<{ deleted: number }> {
    const em = this.em.fork();
    const runs = await this.runDao.archivedRunsBefore(cutoff, em);
    let deleted = 0;
    for (const { id, teamId } of runs) {
      try {
        // Asked again, per run, right before its purge: the list above was read
        // once and each teardown before this one can take seconds, so a thread
        // the user UNARCHIVED meanwhile — or archived afresh, restarting its
        // window — was still destroyed off the stale list, its live turn
        // cancelled first. The shelf as it stands now is what the window is
        // about.
        const current = await this.runDao.getById(id, this.em.fork());
        if (
          current === null ||
          current.archivedAt === null ||
          current.archivedAt.getTime() > cutoff.getTime()
        ) {
          continue;
        }
        const result = await this.purgeArchived(id, teamId);
        if (result.deleted) {
          deleted += 1;
        }
      } catch (error) {
        // Logged and stepped over rather than thrown: this runs unattended, so
        // a throw here is a sweep that silently stops at its first bad row and
        // never reaches the rest — and the row it stopped on is the one nobody
        // is watching.
        this.logger.warn(
          `could not sweep archived run ${id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    if (deleted > 0) {
      this.logger.log(
        `deleted ${deleted} archived run(s) shelved at or before ${cutoff.toISOString()}`,
      );
    }
    return { deleted };
  }

  /**
   * Destroy one shelved run, whichever engine owned it.
   *
   * A chat goes through {@link delete}, which is that kind's whole delete.
   *
   * A team run goes STRAIGHT to the shared teardown, and cannot go through
   * `TeamExecutorService.deleteRun` for the module reason its cancel cannot
   * either — `TeamsModule` imports `AgentsModule`. What that service adds over
   * the teardown is two things, and both are answered here rather than skipped.
   * Its call-broker cleanup now happens on the `runDeleted` broadcast the purge
   * itself publishes, which is what that stream exists for (`CallBroker`
   * subscribes). And its `deleting` claim guards a WALK crossing its own
   * claim→register window — a race that needs a run about to start, while every
   * run this method sees has been shelved for days and had its work cancelled
   * when it was. The settle promise is the registry's, which both engines
   * share.
   *
   * This is the sweep's path alone. `DELETE /v1/chats/:runId` stays kind-guarded:
   * there the executor's route is right there to be used, and a run deleted
   * through the wrong one would skip the claim for no reason.
   */
  private async purgeArchived(
    runId: string,
    teamId: string | null,
  ): Promise<{ deleted: boolean }> {
    if (teamId === null) {
      return this.delete(runId);
    }
    return this.teardown.purge(
      this.em.fork(),
      runId,
      this.registry.settled(runId),
    );
  }

  /**
   * One chat opened to edit a library team — `runId`, or the one the team's
   * page follows ({@link followedOf}) — or null if there is none.
   */
  async findTeamChat(slug: string, runId?: string): Promise<RunWire | null> {
    const em = this.em.fork();
    const runs = await this.runDao.listEditingTeam(slug, em);
    const run =
      runId === undefined
        ? followedOf(runs)
        : runs.find((each) => each.id === runId);
    if (!run) {
      return null;
    }
    return this.wireOf(run, em);
  }

  /** Every chat opened to edit one library team, newest first — archived ones included. */
  async listTeamChats(slug: string): Promise<ChangeChatSummary[]> {
    return (await this.runDao.listEditingTeam(slug, this.em.fork())).map(
      changeChatSummaryOf,
    );
  }

  /**
   * A library team's analysis, or null if it has none — newest wins, as
   * in {@link findAnalysis}, `prefer` included.
   */
  async findTeamAnalysis(
    slug: string,
    prefer?: string,
  ): Promise<RunWire | null> {
    const em = this.em.fork();
    const analyses = await this.runDao.listTeamAnalyses(slug, em);
    const run =
      analyses.find((analysis) => analysis.id === prefer) ?? analyses[0];
    if (!run) {
      return null;
    }
    return this.wireOf(run, em);
  }

  /** Write a row of an analysis chat's own — a mark of its card, or a notice. */
  async recordAnalysisRow(
    runId: string,
    kind: ItemKind,
    payload: unknown,
  ): Promise<ItemWire> {
    return this.persist(
      this.em.fork(),
      runId,
      await this.seqs.reserve(runId),
      kind,
      null,
      payload,
    );
  }

  /**
   * Write an Apply row and start no turn: a system analysis's press that picked
   * only items Geniro files itself, or a keep as report. Persisted, then
   * emitted, like any row.
   */
  async recordApply(
    runId: string,
    text: string,
    apply:
      SystemRecommendationApply | (RecommendationApply & { action: 'report' }),
  ): Promise<ItemWire> {
    const em = this.em.fork();
    return this.persist(
      em,
      runId,
      await this.seqs.reserve(runId),
      'message',
      'user',
      { text, apply },
    );
  }

  /**
   * One page of system analyses with their rows and digests, newest first —
   * hidden chats, listed only on Settings' System analysis page.
   */
  async listSystemAnalyses(page: {
    limit: number;
    before?: Date;
  }): Promise<{ run: Run; wire: RunWire }[]> {
    const em = this.em.fork();
    const runs = await this.runDao.listSystemAnalyses(page, em);
    const previews = await this.wireReads(runs, em);
    return runs.map((run) => ({
      run,
      wire: this.toRunWire(run, previews.of(run.id)),
    }));
  }

  /**
   * A thread's analysis, or null if it has none — newest wins, since two
   * starts racing (two windows) leave two.
   * `prefer` is the caller's own, answered while it still exists, so the
   * start that loses the race opens what it started.
   */
  async findAnalysis(
    sourceRunId: string,
    prefer?: string,
  ): Promise<RunWire | null> {
    const em = this.em.fork();
    const analyses = await this.runDao.listReviewAnalysesOf(sourceRunId, em);
    const run =
      analyses.find((analysis) => analysis.id === prefer) ?? analyses[0];
    if (!run) {
      return null;
    }
    return this.wireOf(run, em);
  }

  /** A system analysis by id, as it reads now, or null when the id names none. */
  async findSystemAnalysis(runId: string): Promise<RunWire | null> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run || run.analysisPurpose !== 'system') {
      return null;
    }
    return this.wireOf(run, em);
  }

  /**
   * Bring an open team chat's brief (`Run.teamInstructions`) up to
   * date with the one `TeamChatService` composes now.
   *
   * The brief is snapshotted at creation, so without this every builder chat
   * opened before an app update — or before its team was renamed — would
   * go on describing a format and a name that are no longer true, with no way
   * out short of discarding the conversation. Written only when the text
   * CHANGED: the brief is part of `AgentAdapter.sessionKey`, so a write
   * respawns the kept CLI process on the next turn (resuming the same
   * conversation), which an unchanged brief must not cost. Without touching
   * `updatedAt` — neither opening the panel nor a turn's re-brief is activity
   * in the thread.
   */
  /** Bind a builder chat to the project whose overlay it edits, or to the shared team alone. */
  async bindTeamChatProject(
    runId: string,
    projectId: string | null,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (run.editsProjectId === projectId) {
      return;
    }
    await this.runDao.updateWithoutActivity(
      runId,
      { editsProjectId: projectId },
      em,
    );
  }

  async refreshTeamInstructions(
    runId: string,
    instructions: string,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    // Normalized as at creation, so an unchanged brief compares equal.
    const next = instructions.trim() || null;
    if (run.teamInstructions === next) {
      return;
    }
    await this.runDao.updateWithoutActivity(
      runId,
      { teamInstructions: next },
      em,
    );
  }

  /**
   * The chat's copy of its saved agent, brought in line with the agent's file
   * as `read` finds it; null for a chat with no saved agent. An agent that was
   * deleted, moved into one project or no longer reads leaves the copy as it is.
   */
  async followSavedAgent(
    runId: string,
    read: (agentId: string) => Promise<RunAgentCopy>,
  ): Promise<RunAgentCopy | null> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    const held = readRunAgentCopy(run?.agentCopy ?? null);
    if (!run || held === null || run.agentId === null) {
      return null;
    }
    const agentId = run.agentId;
    const file = await read(agentId).catch((err: unknown) => {
      this.logger.warn(
        `chat ${runId} keeps its copy of agent ${agentId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    });
    if (file === null) {
      return held;
    }
    const next = followedAgentCopy(held, file);
    const agentCopy = writeRunAgentCopy(next);
    if (agentCopy !== run.agentCopy) {
      await this.runDao.updateWithoutActivity(
        runId,
        { agentCopy, workerName: next.name },
        em,
      );
    }
    return next;
  }

  /**
   * Move an idle chat to another working folder. A CLI keeps its conversation
   * per folder, so the next turn starts a fresh one there; the transcript
   * stays. Answers false when nothing moved: already there, or mid-turn.
   */
  async moveChatFolder(runId: string, folder: string): Promise<boolean> {
    const cwd = resolveValidCwd(folder);
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (run.cwd === cwd || run.status === 'running') {
      return false;
    }
    await this.runDao.updateWithoutActivity(runId, { cwd }, em);
    await this.nodeStateDao.clearConversation(runId, SINGLE_AGENT_NODE, em);
    this.bus.publishRunStatus({ runId, status: null, sessionStarted: false });
    return true;
  }

  /**
   * Install where a team builder chat's brief is composed — installed rather
   * than injected because `TeamsModule`, which owns the library, depends on
   * this module.
   */
  useTeamBrief(
    source: (
      slug: string,
      cwd: string,
      projectId: string | null,
    ) => Promise<string>,
  ): void {
    this.teamBrief = source;
  }

  /**
   * Install what a team run's row reads off its engine — installed rather than
   * injected for {@link useTeamBrief}'s reason. Every route here that answers or
   * announces a team run's row would otherwise report it idle.
   */
  useTeamRunFacts(source: (runId: string) => TeamRunFacts): void {
    this.teamRunFacts = source;
  }

  /** Install what closes a thread's board card with its archive. */
  useCardCloser(source: CardCloser): void {
    this.cardCloser = source;
  }

  /**
   * Install what a project's own chat is briefed from — installed rather than
   * injected because `TeamsModule`, which knows overlays, depends on this
   * module.
   */
  useProjectChat(source: ProjectChatSource): void {
    this.projectChatSource = source;
  }

  /**
   * Install what the command center's manager is briefed from — installed
   * rather than injected because the command-center module depends on this one.
   */
  useCommandCenter(source: CommandCenterSource): void {
    this.commandCenterSource = source;
  }

  /** The command center's manager chat, or null — newest wins. */
  async findCommandCenterChat(): Promise<RunWire | null> {
    const em = this.em.fork();
    const [run] = await this.runDao.listCommandCenterChats(em);
    if (!run) {
      return null;
    }
    return this.wireOf(run, em);
  }

  /**
   * **Destructive and irreversible**: delete every command-center manager
   * chat, answering with the count — {@link deleteTeamChats}' terms.
   */
  async deleteCommandCenterChats(): Promise<{ deleted: number }> {
    let deleted = 0;
    for (const run of await this.runDao.listCommandCenterChats(
      this.em.fork(),
    )) {
      try {
        if ((await this.delete(run.id)).deleted) {
          deleted += 1;
        }
      } catch (error) {
        this.logger.warn(
          `could not delete command center chat ${run.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return { deleted };
  }

  /** Re-brief the manager from its roster as it stands before each turn. */
  private async rebriefCommandCenter(runId: string): Promise<void> {
    if (this.commandCenterSource === null) {
      return;
    }
    try {
      await this.refreshTeamInstructions(
        runId,
        await this.commandCenterSource.brief(runId),
      );
    } catch (err) {
      this.logger.warn(
        `command center ${runId} keeps its brief: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** The manager's per-turn status table, or null when there is none to give. */
  private async commandCenterSuffix(
    runId: string,
    turn: CommandCenterTurn,
  ): Promise<string | null> {
    if (this.commandCenterSource === null) {
      return null;
    }
    try {
      return await this.commandCenterSource.statusSuffix(runId, turn);
    } catch (err) {
      this.logger.warn(
        `command center ${runId} turn has no status table: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /** One of a project's own chats — `runId`, or the one its page follows — or null, as in {@link findTeamChat}. */
  async findProjectChat(
    projectId: string,
    runId?: string,
  ): Promise<RunWire | null> {
    const em = this.em.fork();
    const runs = await this.runDao.listEditingProject(projectId, em);
    const run =
      runId === undefined
        ? followedOf(runs)
        : runs.find((each) => each.id === runId);
    if (!run) {
      return null;
    }
    return this.wireOf(run, em);
  }

  /** Every own chat of one project, newest first — archived ones included. */
  async listProjectChats(projectId: string): Promise<ChangeChatSummary[]> {
    return (
      await this.runDao.listEditingProject(projectId, this.em.fork())
    ).map(changeChatSummaryOf);
  }

  /** The projects that have an own chat — what the orphan sweep checks. */
  projectChatProjectIds(): Promise<string[]> {
    return this.runDao.projectChatProjectIds(this.em.fork());
  }

  /**
   * **Destructive and irreversible**: delete a project's own chats, answering
   * with the count — {@link deleteTeamChats}' terms.
   */
  async deleteProjectChats(projectId: string): Promise<{ deleted: number }> {
    const runs = await this.runDao.listEditingProject(
      projectId,
      this.em.fork(),
    );
    let deleted = 0;
    for (const run of runs) {
      try {
        if ((await this.delete(run.id)).deleted) {
          deleted += 1;
        }
      } catch (error) {
        this.logger.warn(
          `could not delete project chat ${run.id} for '${projectId}': ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return { deleted };
  }

  /** Re-brief a project's chat from the project as it stands before each turn. */
  private async rebriefProjectChat(
    runId: string,
    projectId: string,
    cwd: string,
  ): Promise<void> {
    if (this.projectChatSource === null) {
      return;
    }
    try {
      await this.refreshTeamInstructions(
        runId,
        await this.projectChatSource.brief(projectId, cwd),
      );
    } catch (err) {
      this.logger.warn(
        `project chat ${runId} keeps its brief: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Re-brief a builder chat from its team as it stands before each turn, so a
   * chat created before a change to the brief's text (a renamed tool, a moved
   * library file) is not left pointing its agent at what no longer exists.
   */
  private async rebriefTeamChat(
    runId: string,
    slug: string,
    cwd: string,
    projectId: string | null,
  ): Promise<void> {
    if (this.teamBrief === null) {
      return;
    }
    try {
      await this.refreshTeamInstructions(
        runId,
        await this.teamBrief(slug, cwd, projectId),
      );
    } catch (err) {
      this.logger.warn(
        `team chat ${runId} keeps its brief: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * **Destructive and irreversible**: delete every chat opened to edit one
   * library team, answering with the count.
   *
   * Each goes through {@link delete}, so a live turn is cancelled and the
   * run's rows, attachments and call tokens go with it — these are chats, so
   * the team-run route is never the right one for them.
   *
   * A failure is logged and stepped over rather than thrown, on the archive
   * sweep's reasoning: both callers are doing something else as well (a
   * team delete, or the panel starting a fresh conversation), and one
   * unreadable row must not fail the thing the user actually pressed.
   */
  async deleteTeamChats(slug: string): Promise<{ deleted: number }> {
    const runs = await this.runDao.listEditingTeam(slug, this.em.fork());
    let deleted = 0;
    for (const run of runs) {
      try {
        const result = await this.delete(run.id);
        if (result.deleted) {
          deleted += 1;
        }
      } catch (error) {
        this.logger.warn(
          `could not delete team chat ${run.id} for '${slug}': ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return { deleted };
  }

  async listChats(
    scope: ChatListScope = 'active',
    page: RunListPage = {},
    reach: { includeSystem?: boolean } = {},
  ): Promise<RunWire[]> {
    const em = this.em.fork();
    const runs = await this.runDao.listChats(scope, em, page, reach);
    await this.pullRequests.sync(runs, em);
    const previews = await this.wireReads(runs, em);
    return mapInSlices(runs, (run) => this.toRunWire(run, previews.of(run.id)));
  }

  /**
   * These runs as the chat list draws them, whatever their kind — chats and
   * team runs, archived ones included — in the order asked; an id with no live
   * run is left out.
   */
  async runWiresOf(runIds: readonly string[]): Promise<RunWire[]> {
    if (runIds.length === 0) {
      return [];
    }
    const em = this.em.fork();
    const runs = await this.runDao.rowsInOrder(runIds, em);
    await this.pullRequests.sync(runs, em);
    const previews = await this.wireReads(runs, em);
    return mapInSlices(runs, (run) => this.toRunWire(run, previews.of(run.id)));
  }

  /**
   * Run-level rename shared by BOTH run kinds — the sidebar lists chat and
   * team runs together, so this route deliberately skips the chat-kind
   * guard the message/cancel routes apply: `title` is a run-row property,
   * not an execution command that must reach the right engine.
   */
  async rename(runId: string, title: string): Promise<RunWire> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    await this.runDao.updateWithoutActivity(runId, { title }, em);
    run.title = title;
    const previews = await this.wireReads([run], em);
    return this.announceRefiled(this.toRunWire(run, previews.of(runId)));
  }

  /**
   * Replace a thread's notes — the user's own text, never sent to the agent.
   * Kind-blind for {@link rename}'s reason, and written without bumping
   * `updatedAt` so jotting a note does not move the thread up the sidebar.
   * Blank (whitespace only) clears them, so a row can never carry a notes
   * marker over an empty preview.
   *
   * `base` is the text the edit began from. When the thread's notes no longer
   * read so, another device changed them meanwhile: nothing is written and the
   * notes that stand come back.
   */
  async setNotes(
    runId: string,
    notes: string,
    base: string,
  ): Promise<RunNotesWire> {
    const em = this.em.fork();
    const saved = await this.runDao.replaceNotes(
      runId,
      storedNotesOf(base),
      storedNotesOf(notes),
      em,
    );
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (saved) {
      const previews = await this.wireReads([run], em);
      this.announceRefiled(this.toRunWire(run, previews.of(runId)));
    }
    return { saved, notes: run.notes };
  }

  /**
   * A device OPENED this run — the clearing half of the unread mark.
   *
   * Moves `Run.seenAt` forward to the finish the reader saw (`attentionAt`, the
   * daemon's own earlier announce; now when the look names none), so a finish
   * newer than that stays unread however late the look arrives. Announced on
   * `run_status`, which takes the mark off every OTHER device too. Kind-blind
   * like {@link setNotes}: the sidebar marks team runs as well. Written without
   * bumping `updatedAt` — reading a thread is not activity in it.
   */
  async markSeen(runId: string, attentionAt?: string): Promise<RunSeenWire> {
    const em = this.em.fork();
    const now = Date.now();
    const at = new Date(
      attentionAt === undefined ? now : Math.min(Date.parse(attentionAt), now),
    );
    const moved = await this.runDao.advanceSeenAt(runId, at, em);
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    const seenAt = (run.seenAt ?? at).toISOString();
    if (moved) {
      this.bus.publishRunStatus({ runId, status: null, seenAt });
    }
    return {
      runId,
      attentionAt: run.attentionAt?.toISOString() ?? null,
      seenAt,
    };
  }

  /**
   * A device showed its reader the run up to `seq`. Never past the newest row
   * the run holds, so a bad report cannot hide rows still to come, and never
   * back. `Run.seenAt` is not touched: that is the sidebar's unread mark.
   */
  async markRead(runId: string, seq: number): Promise<RunReadWire> {
    const em = this.em.fork();
    const through = Math.min(seq, await this.itemDao.maxSeq(runId, em));
    if (
      through >= 0 &&
      (await this.runDao.advanceReadSeq(runId, through, em))
    ) {
      this.bus.announceRead(runId, through);
      return { runId, lastReadRootSeq: through };
    }
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    return { runId, lastReadRootSeq: run.lastReadRootSeq };
  }

  /**
   * Tint a run's sidebar row, or (null) clear the tint.
   *
   * Kind-blind for `rename`'s reason, and written without touching
   * `updatedAt` for the reason a pin is: recolouring a thread is not activity
   * in it, so it must not move the row up the sidebar.
   */
  async setColor(runId: string, color: RunGroupColor | null): Promise<RunWire> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    await this.runDao.updateWithoutActivity(runId, { color }, em);
    run.color = color;
    const previews = await this.wireReads([run], em);
    return this.announceRefiled(this.toRunWire(run, previews.of(runId)));
  }

  /**
   * File a run into a sidebar group, or (null) out of every group.
   *
   * Kind-blind for the same reason `rename` is: the sidebar lists chat and
   * team runs together and a group holds either, so this is a run-row
   * property rather than an execution command that has to reach the right
   * engine.
   *
   * The group is checked BEFORE the write. A dangling id would degrade
   * quietly — the sidebar files an unmatched run into the loose list, which
   * looks exactly like "nothing happened" — so the honest answer to a group
   * that does not exist is a 404, not a run that silently stayed put.
   */
  async setGroup(runId: string, groupId: string | null): Promise<RunWire> {
    if (groupId !== null) {
      await this.groups.assertExists(groupId);
    }
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    // A pinned run RE-FILED carries its pin into the new band, and cannot
    // carry its number: `pinnedPosition` is contiguous within a scope, so the
    // old number collides with whatever already holds that slot next door.
    // The two halves straddle the move deliberately — `repin` acts on the
    // scope the run NAMES, so the band it is leaving has to be closed while it
    // still names that one, and it can only join the new band once it does.
    const moving = run.pinnedPosition !== null && run.groupId !== groupId;
    const leaving = run.groupId;
    if (moving) {
      await this.runDao.repin(run, false, em);
    }
    await this.runDao.updateWithoutActivity(runId, { groupId }, em);
    run.groupId = groupId;
    if (moving) {
      await this.runDao.repin(run, true, em);
    }
    const previews = await this.wireReads([run], em);
    const answer = this.toRunWire(run, previews.of(runId));
    if (!moving) {
      return this.announceRefiled(answer);
    }
    await this.announceBands([leaving, groupId], [answer], em);
    return answer;
  }

  /**
   * Announce the rows this route changed together with every PINNED run in
   * the named bands, which a pin leaving or joining renumbers.
   *
   * The route's own answer names only the run it moved, while the renumbering
   * reaches every row of the band — and those writes deliberately do not touch
   * `updatedAt`, so nothing on the client could tell its stale copy from the
   * daemon's. REPORTED as a pinned thread jumping above the other pins the
   * moment it asked a question: archiving the second of five pins renumbered
   * three rows the sidebar never heard about, a later listing then mixed the
   * stale numbers with the fresh ones, two rows came to share a slot, and the
   * tie fell to the sidebar's needs-input tier.
   */
  private async announceBands(
    groupIds: readonly (string | null)[],
    changed: readonly RunWire[],
    em: EntityManager,
  ): Promise<void> {
    const named = new Set(changed.map((row) => row.id));
    const band: Run[] = [];
    for (const groupId of new Set(groupIds)) {
      for (const row of await this.runDao.pinnedInScope(groupId, em)) {
        if (!named.has(row.id)) {
          named.add(row.id);
          band.push(row);
        }
      }
    }
    const previews = await this.wireReads(band, em);
    this.announceRefiled([
      ...changed,
      ...band.map((row) => this.toRunWire(row, previews.of(row.id))),
    ]);
  }

  /**
   * Pin a run to the top of its own scope, or unpin it.
   *
   * Kind-blind like {@link setGroup} and {@link rename}, and for their reason:
   * the sidebar lists chats and team runs together, so this is a run-row
   * property rather than a command that has to reach the right engine.
   *
   * An ARCHIVED run is refused rather than pinned. The archive is the shelf a
   * thread goes to when it is done being on the desk, and the pinned band is
   * drawn at the top of the desk — pinning something that is not there would
   * be a state with no rendering, and {@link archive} clears the pin for the
   * same reason from the other direction.
   *
   * It answers with the whole SCOPE rather than the pressed run, which is the
   * one way this differs from {@link setGroup}: a pin renumbers the band it
   * joins and an unpin closes the gap behind it, so a client handed only the
   * row it pressed keeps a stale position for every other row in that band —
   * after which two of them can claim one slot, and the order the sidebar
   * draws is one neither side chose. The pressed run rides along even when it
   * has just left the band, since its cleared pin is what the caller pressed
   * for.
   */
  async setPinned(runId: string, pinned: boolean): Promise<RunWire[]> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (pinned && run.archivedAt !== null) {
      throw new BadRequestException(
        'RUN_ARCHIVED',
        `run ${runId} is archived — unarchive it before pinning`,
      );
    }
    await this.runDao.repin(run, pinned, em);
    const band = await this.runDao.pinnedInScope(run.groupId, em);
    const affected = band.some((row) => row.id === run.id)
      ? band
      : [...band, run];
    const previews = await this.wireReads(affected, em);
    return this.announceRefiled(
      affected.map((row) => this.toRunWire(row, previews.of(row.id))),
    );
  }

  /**
   * Rearrange ONE scope's pinned band, and answer with it.
   *
   * Takes the whole arrangement rather than "move this one up", exactly as
   * `RunGroupsService.reorder` does and for its reason: the band is reordered
   * by DRAGGING, where the gesture produces an arrangement rather than a
   * displacement — which also makes the write idempotent, where a relative
   * move replayed moves twice.
   *
   * A pinned run the client did not name KEEPS ITS PLACE, and the named ones
   * take the places they already hold between them: a list narrowed by date or
   * read a page at a time shows part of the band, and a thread pinned in
   * another window is not in it either. An id naming nothing pinned in THIS scope is
   * ignored for the same reason — a thread unpinned or re-filed mid-drag is
   * not a reason to refuse the arrangement, and it is also what keeps the
   * write inside one band when a client names a run from another.
   */
  async reorderPinned(
    groupId: string | null,
    ids: readonly string[],
  ): Promise<RunWire[]> {
    const em = this.em.fork();
    const band = await this.runDao.pinnedInScope(groupId, em);
    const byId = new Map(band.map((run) => [run.id, run]));
    const named = ids
      .map((id) => byId.get(id))
      .filter((run): run is Run => run !== undefined);
    const namedIds = new Set(named.map((run) => run.id));
    const arranged = namedIds.values();
    const ordered = band.map((run) =>
      namedIds.has(run.id) ? byId.get(arranged.next().value!)! : run,
    );
    await this.runDao.applyPinnedOrder(ordered, em);
    const previews = await this.wireReads(ordered, em);
    return this.announceRefiled(
      ordered.map((run) => this.toRunWire(run, previews.of(run.id))),
    );
  }

  /**
   * Shelve a RUN out of the sidebar without destroying any part of it — a chat
   * or a team run alike.
   *
   * Kind-BLIND, like {@link rename} and {@link setGroup} and unlike
   * {@link cancel} and {@link delete}: `archivedAt` is a property of the run
   * ROW, and the sidebar that reads it lists both kinds together. It was
   * chat-only for a release, on the reading that the archive was a chat
   * feature — which left a finished team run with Delete as its only row
   * action, so the one kind of thread whose history is most worth keeping had
   * no way off the desk but destroying it. REPORTED as exactly that, against a
   * completed `Dev Team Manifest` row. Nothing about shelving is per-kind; only
   * how a RUNNING one is stopped is, and that is {@link stopForArchive}.
   *
   * The reversible half of what used to be a single one-way Delete: everything
   * the run owns — transcript, attachments, node state, call tokens — is left
   * exactly where it is, and {@link unarchive} puts the thread back. The purge
   * still exists and is still irreversible; it is reached from the archive.
   *
   * **Archiving a RUNNING chat cancels its turn first**, so a thread the user
   * has filed away cannot go on spending tokens out of sight. Ordered that way
   * deliberately: the cancel writes this run's terminal status through the
   * turn's own finalizer, and doing it after the mark would settle a run the
   * user had already shelved.
   *
   * The cancel is gated on `running` or a claimed turn and NOT on
   * `!isTerminalRunStatus`, which looks like the more general test and is
   * wrong: `pending` covers a chat that never sent a message at all, and
   * `cancel()` would write it a `cancelled` status and a `turn_cancelled` row
   * it never earned. A turn is claimed before its status is written, and both
   * engines claim on the one registry, so a turn still being prepared is
   * stopped too.
   *
   * The session is closed on EVERY archive, not only the running one. A kept
   * process is ~1GB of the machine's memory held so the next turn opens fast,
   * and a shelved conversation has no next turn until it comes back — at which
   * point it re-opens like any other cold chat.
   */
  async archive(runId: string, closeTaskId?: string): Promise<RunWire> {
    await messagesArrived(runId);
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    const card =
      closeTaskId === undefined
        ? null
        : await this.claimCard(runId, closeTaskId);
    let unclosed: unknown = null;
    // Claimed BEFORE the cancel, exactly as `delete` claims — see {@link archiving}.
    this.archiving.add(runId);
    this.commandEndWakes?.forgetRun(runId);
    try {
      // Claiming the card awaits, so a turn may have started since `run` was read.
      const current =
        card === null
          ? run
          : ((await this.runDao.getById(runId, this.em.fork())) ?? run);
      if (current.status === 'running' || this.registry.has(runId)) {
        await this.stopForArchive(current);
      }
      // EVERY process of the run — its CLIs and what their agents left running
      // detached — so a shelved thread does not go on serving the dev servers
      // its agents started. The desk offers no delete, so for the user this
      // archive IS deleting the thread.
      this.teardown.endProcesses(runId);
      await this.retireStandingCard(runId);
      // An archived run refuses messages, so what is held for it goes no
      // further: an answer is shown as not sent.
      this.releaseHeldReplies(runId);
      this.heldActions.delete(runId);
      const archivedAt = new Date();
      // Shelving is not activity: the archive lists threads by when they were
      // last WORKED in, so this must not re-date the row to the moment it was
      // filed away (see `RunDao.updateWithoutActivity`).
      await this.runWrites.run(runId, () =>
        this.runDao.updateWithoutActivity(
          runId,
          { archivedAt, pendingAgentCalls: null, agentRows: null },
          em,
        ),
      );
      // Right behind the write, so no later failure parts the card from its
      // thread; its own failure waits until the archive is finished.
      await card?.close().catch((err: unknown) => {
        unclosed = err;
        this.logger.warn(
          `run ${runId}: archived, but its card was not closed: ${String(err)}`,
        );
      });
      await this.threadInbox?.cancelFor(runId, 'archived');
      // Re-read rather than patch the entity in hand: the cancel above settles
      // this run through the turn's own finalizer, on a DIFFERENT fork, so the
      // row loaded before it still says `running` — and answering the archive
      // with a status the run no longer has is a lie the caller cannot detect.
      const fresh = (await this.runDao.getById(runId, em)) ?? run;
      fresh.archivedAt = archivedAt;
      // Shelving CLEARS the pin, and the band closes behind it. A pin is a
      // property of an OPEN thread — the band is drawn at the top of the desk
      // — so one kept across the archive would either hold a slot in a list it
      // is no longer drawn in, or come back months later in the middle of an
      // arrangement the user has since rebuilt. Unarchiving therefore returns
      // the thread unpinned, which is the state it is in while shelved rather
      // than a second rule.
      await this.runDao.repin(fresh, false, em);
      const answer = this.toRunWire(
        fresh,
        (await this.wireReads([fresh], em)).of(runId),
      );
      // The band the pin left was renumbered, and every OTHER client's copy of
      // it has to hear so — see {@link announceBands}.
      await this.announceBands([fresh.groupId], [answer], em);
      if (unclosed !== null) {
        throw new BadRequestException(
          ARCHIVED_CARD_NOT_CLOSED,
          `The chat is archived, but its card was not closed: ${
            unclosed instanceof Error ? unclosed.message : String(unclosed)
          }`,
        );
      }
      return answer;
    } catch (err) {
      await this.teardown.resumeIfLive(runId, em);
      throw err;
    } finally {
      this.archiving.delete(runId);
      await card?.release();
    }
  }

  private claimCard(runId: string, taskId: string): Promise<CardClose> {
    if (this.cardCloser === null) {
      throw new BadRequestException(
        'CARD_CLOSE_UNAVAILABLE',
        'this daemon cannot close a card with an archive',
      );
    }
    return this.cardCloser(runId, taskId);
  }

  /**
   * Tell every OTHER client about the row(s) this route just re-filed, and
   * hand the same answer back to the one that asked.
   *
   * The pressing client re-files its row from the reply; nothing reached a
   * second window or the phone on the LAN gateway, so a thread archived there
   * stayed on the desktop's desk until the next full re-list (REPORTED as "I
   * deleted threads from mobile, but still can see it on PC"). Broadcast rather
   * than room-scoped, on `run_deleted`'s reasoning — see `AgentEventBus`.
   */
  private announceRefiled<T extends RunWire | RunWire[]>(answer: T): T {
    this.bus.publishRunsChanged(Array.isArray(answer) ? answer : [answer]);
    return answer;
  }

  /** Send every client this chat's row as the list answers it. */
  async announceRun(runId: string): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run !== null) {
      this.announceRefiled(await this.wireOf(run, em));
    }
  }

  /**
   * Stop a run that is being shelved, whichever engine owns it.
   *
   * A chat goes through {@link cancel}, which also RECONCILES a row left
   * `running` by a daemon that died mid-turn — nothing else writes a chat's
   * status, so without it a shelved thread would keep a spinner for good.
   *
   * A team run gets the registry cancel alone, which is the whole of
   * `TeamExecutorService.cancel` once its own kind guard has run: both engines
   * converge on ONE registry key. It cannot call that service — `TeamsModule`
   * imports `AgentsModule`, so the dependency points one way — and it does not
   * need to, because cancelling the aggregate handle runs the executor's own
   * teardown, which closes its kept processes; those of a run with no pass
   * live are closed by the archive's teardown, as the Stop's
   * (`noteUserStop`). A team row left `running` by
   * a crash is that engine's boot reconcile to fix, and it does.
   */
  private async stopForArchive(run: Run): Promise<void> {
    if (run.teamId === null) {
      await this.cancel(run.id);
      return;
    }
    this.userQuestions.stopAsking(run.id);
    this.sessions.noteUserStop(run.id);
    this.registry.cancel(run.id);
  }

  /**
   * Put an archived run back on the desk. `pinnedPosition` is the pin slot it
   * held before its archive cleared it, for an Undo; without one it comes back
   * unpinned.
   */
  async unarchive(
    runId: string,
    pinnedPosition: number | null = null,
  ): Promise<RunWire> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    await this.runDao.updateWithoutActivity(runId, { archivedAt: null }, em);
    run.archivedAt = null;
    this.teardown.resumeProcesses(runId);
    if (pinnedPosition !== null) {
      const band = await this.runDao.pinnedInScope(run.groupId, em);
      await this.runDao.applyPinnedOrder(
        band
          .filter((row) => row.id !== runId)
          .toSpliced(pinnedPosition, 0, run),
        em,
      );
    }
    const previews = await this.wireReads([run], em);
    const answer = this.toRunWire(run, previews.of(runId));
    await this.announceBands(
      pinnedPosition === null ? [] : [run.groupId],
      [answer],
      em,
    );
    return answer;
  }

  async getHistory(
    runId: string,
    afterSeq = -1,
    window?: HistoryWindow,
    inCalls?: readonly string[],
    delegateId?: string,
  ): Promise<ItemWire[]> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    const items = await this.itemDao.getByRun(
      runId,
      afterSeq,
      em,
      window,
      inCalls,
      delegateId,
    );
    return items.map(itemToWire);
  }

  /** The whole history {@link getHistory} answers, a page at a time. */
  async *historyPages(runId: string): AsyncGenerator<ItemWire[]> {
    for await (const page of this.itemDao.pagesByRun(
      runId,
      -1,
      this.em.fork(),
    )) {
      yield page.map(itemToWire);
    }
  }

  async cancel(runId: string): Promise<{ cancelled: boolean }> {
    await messagesArrived(runId);
    const em = this.em.fork();
    // Kind-guarded like sendMessage: this cancel and the team executor's
    // converge on the same registry key, so a wrong-endpoint call must 400
    // instead of silently cancelling the other kind's run.
    let run = assertChatRun(await this.runDao.getById(runId, em), runId);
    this.userQuestions.stopAsking(runId);
    // Ahead of every early return below: a Stop ends the thread's monitors
    // whether or not a turn was in flight, and wakes nobody — what they had
    // already printed is dropped too.
    this.monitors?.stopRun(runId, 'thread-stop');
    this.goalChecks?.stopRun(runId);
    this.commandEndWakes?.forgetRun(runId);
    this.notify(this.stopListeners, runId, 'stop');
    this.browser?.stopWaits(runId);
    const cancelled = this.registry.cancel(runId);
    if (cancelled) {
      // Remembered for the turn's own terminal event, so this Stop still reads
      // as the user's if the daemon begins shutting down before that event is
      // handled — see {@link stopsRequested}.
      this.stopsRequested.add(runId);
      this.startStops.get(runId)?.abort();
      this.closeStoppedSession(runId);
      // A live turn owns the run: its finalizer writes the terminal status
      // when the handle settles, and writing one here would race it.
      return { cancelled };
    }
    // No HANDLE is in flight — which is not the same as no TURN. The registry
    // drops a turn the moment its handle settles, and `spawn-cli` settles the
    // handle as soon as it has handed the terminal event to this turn's
    // persist queue, so the `turn_complete` row and its `completed` status can
    // still be queued behind the finalizer. A Stop landing in that window read
    // `running` off the row and wrote `cancelled with no turn in flight` over a
    // turn that had just COMPLETED. So wait for the finalizer, then ask again.
    const finalizing = this.finalizing.get(runId);
    if (finalizing) {
      await finalizing;
      // A turn that started meanwhile (a queued message sent on the settle)
      // owns the run now, and is not the one this Stop was pressed at.
      if (this.registry.has(runId)) {
        return { cancelled };
      }
      // A FRESH fork: the one above holds the stale row in its identity map,
      // and a primary-key read would hand that back without asking the DB.
      run = assertChatRun(
        await this.runDao.getById(runId, this.em.fork()),
        runId,
      );
    }
    // A kept process can be running a continuation with no registered turn,
    // or waiting for a delegate to wake it. Stop must end that work too.
    this.closeStoppedSession(runId);
    await this.fileUnfinishedMessage(em, runId);
    const writingStatus = this.statusWrites.get(runId);
    if (writingStatus) {
      // An off-turn write can already be in the database when Stop closes
      // its process. Drain it before deciding which status needs cancelling.
      await writingStatus.catch(() => undefined);
      if (this.registry.has(runId)) {
        return { cancelled };
      }
      run = assertChatRun(
        await this.runDao.getById(runId, this.em.fork()),
        runId,
      );
    }
    // NOTHING was in flight. Before, this returned false and wrote nothing —
    // so a run whose row still said `running` (a daemon killed mid-turn, a
    // handle that vanished) stayed "running" forever with no turn left to
    // settle it, and its badge lied in every list that showed it. Cancel is
    // the user saying "this is over": make the row say so.
    if (!isTerminalRunStatus(run.status)) {
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'turn_cancelled',
        null,
        { reason: 'cancelled with no turn in flight' },
      );
      await this.setRunStatus(em, runId, 'cancelled');
      this.logger.warn(
        `cancel found no live turn for run ${runId} — reconciled its status from '${run.status}' to cancelled`,
      );
    }
    return { cancelled };
  }

  private closeStoppedSession(runId: string): void {
    // The session-close listener normally restores an off-turn badge to its
    // previous status. A user's Stop owns this settle instead: restoring an
    // earlier `completed` would overwrite the cancellation.
    this.clearDelegateLease(runId);
    this.offTurnRuns.delete(runId);
    this.offTurnSignalClaims.delete(runId);
    this.sessions.close(runId, 'its turn was stopped', 'user-stop');
  }

  /**
   * File the words the user watched being written that no message covers, so a
   * replay shows the same transcript they saw.
   */
  private async persistPartialTail(
    em: EntityManager,
    runId: string,
    tail: string | null,
  ): Promise<void> {
    if (tail === null) {
      return;
    }
    try {
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'message',
        'assistant',
        { text: tail, partial: true },
      );
    } catch (err) {
      this.logger.error(
        `run ${runId} partial-text flush failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * File the live tail ahead of an ending. The row lands before the live copy
   * goes, so the words never leave the screen, and the owner's spend stays up:
   * the ending's own row is what takes it down.
   */
  private async fileUnfinishedMessage(
    em: EntityManager,
    runId: string,
  ): Promise<void> {
    await this.persistPartialTail(
      em,
      runId,
      this.partials.tailText(runId, SINGLE_AGENT_NODE),
    );
    this.partials.retire(runId, SINGLE_AGENT_NODE, null);
  }

  private ownsSession(runId: string, session: AgentSession | null): boolean {
    return session !== null && this.sessions.peek(runId) === session;
  }

  /**
   * Delete a chat and everything it owns — a ONE-WAY DOOR. The teardown itself
   * is {@link RunTeardownService}, shared with the team-run delete so the
   * two cannot drift; what this method owns is the chat-specific part: the
   * run-kind guard, the claim→register window, and WHICH promise counts as
   * "the run has stopped writing" (this turn's finalizer, not its handle).
   */
  async delete(runId: string): Promise<{ deleted: boolean }> {
    await messagesArrived(runId);
    const em = this.em.fork();
    // Kind-guarded like cancel and sendMessage: a team run deleted through
    // the chat route would skip the team executor's own teardown.
    assertChatRun(await this.runDao.getById(runId, em), runId);

    // Claimed BEFORE the cancel, so a turn still crossing the claim→register
    // window (where it has no finalizer to wait on) sees the delete and aborts
    // rather than registering behind our back.
    this.deleting.add(runId);
    this.startStops.get(runId)?.abort();
    this.commandEndWakes?.forgetRun(runId);
    try {
      return await this.teardown.purge(em, runId, this.finalizing.get(runId));
    } finally {
      this.deleting.delete(runId);
      this.cardIdsByRun.delete(runId);
      // A DEFERRED question card is the one registry entry no settle sweeps,
      // so the delete is what retires it. Nothing is written for it, unlike
      // every other sweep's obligation: the transcript it would be written
      // into has just been destroyed.
      this.approvals.sweepDeferred(runId);
      this.giveUpReplies(runId, this.heldReplies.get(runId) ?? []);
      this.heldReplies.delete(runId);
      this.heldActions.delete(runId);
      this.offTurnToolCalls.delete(runId);
      this.holds.forget(runId);
      // The run is gone, so its posture has nothing left to govern — and the
      // teardown has already closed the process that would have consulted it.
      this.runPosture.delete(runId);
      this.answerTurns.delete(runId);
      // The ONE place this is cleared. A shell deliberately outlives its turn,
      // so neither the settle finalizer nor the next turn may drop it the way
      // `heldRuns` and `closedDelegates` are dropped — the whole point of the
      // map is that a detached command is still out after the turn ended. A
      // deleted run is the only state in which nothing can be waiting on it.
      // The delegate twin rides the same call, on the identical rule: a
      // background sub-agent outlives its turn by construction.
      this.backgroundWork.forget(runId);
      // Same rule, same one place: nothing can read a deleted run's context.
      this.contexts.forget(runId);
      this.compactionBaselines.delete(runId);
      this.connectorWarnings.delete(runId);
      // Nor send a notification about it.
      this.dropKeptHostTools(runId);
    }
  }

  /**
   * Which card each CLI request is shown as, per run — the protocol id a CLI
   * WITHDRAWS a request by is not the card id the registry and the transcript
   * know it by (`ApprovalRegistry.mintCardId`). Only the newest card per
   * protocol id is kept, which is the one a withdrawal can be about: an older
   * one was answered or swept before its id could be reused.
   */
  private readonly cardIdsByRun = new Map<string, Map<string, string>>();

  /**
   * Cards whose row is still being written, so not yet in the registry — an
   * in-turn card and a held one can be raised at once, and the prune must not
   * read either as closed.
   */
  private readonly raisingCards = new Set<string>();

  /**
   * Cards whose request the CLI withdrew while their row was still being
   * written. The withdrawal finds no registry entry to retire yet, so it leaves
   * the id here and the raiser closes the card instead of tracking it — tracked,
   * it would stand open for a request nobody can deliver a verdict to.
   */
  private readonly withdrawnWhileRaising = new Set<string>();

  /**
   * End a card's filing. Answers true when its request was withdrawn meanwhile,
   * having written the `unanswerable` row that turns its buttons off, and the
   * raiser must then not track it.
   */
  /** Forget a card whose row could not be written — it will never be filed. */
  private abandonRaising(cardId: string): void {
    this.raisingCards.delete(cardId);
    this.withdrawnWhileRaising.delete(cardId);
  }

  private async finishRaising(
    runId: string,
    cardId: string,
    toolName: string,
  ): Promise<boolean> {
    this.raisingCards.delete(cardId);
    if (!this.withdrawnWhileRaising.delete(cardId)) {
      return false;
    }
    try {
      await this.persist(
        this.em.fork(),
        runId,
        await this.seqs.reserve(runId),
        'unanswerable',
        null,
        { id: cardId, toolName },
      );
    } catch (err) {
      this.logger.error(
        `run ${runId} could not close withdrawn card ${cardId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    return true;
  }

  /**
   * Record a card, first forgetting the run's closed ones: pruned on every
   * write, the map holds a run's open cards and the ones being filed, however
   * its turns ended. Ends with the card marked as being filed — its raiser
   * clears that once the card is in the registry or refused.
   */
  private rememberCardId(
    runId: string,
    protocolId: string,
    cardId: string,
  ): void {
    this.forgetClosedCards(runId);
    const cards = this.cardIdsByRun.get(runId) ?? new Map<string, string>();
    cards.set(protocolId, cardId);
    this.cardIdsByRun.set(runId, cards);
    this.raisingCards.add(cardId);
  }

  /**
   * Forget the cards of `runId` that are no longer open — a withdrawal can only
   * be about an open one. A card still being filed is kept.
   */
  private forgetClosedCards(runId: string): void {
    const cards = this.cardIdsByRun.get(runId);
    if (cards === undefined) {
      return;
    }
    const open = new Set(
      this.approvals.listByRun(runId).map((card) => card.requestId),
    );
    for (const [protocolId, cardId] of cards) {
      if (!open.has(cardId) && !this.raisingCards.has(cardId)) {
        cards.delete(protocolId);
      }
    }
    if (cards.size === 0) {
      this.cardIdsByRun.delete(runId);
    }
  }

  /**
   * Close the card for a request its CLI took back: drop it from the registry
   * without a verdict (there is nobody left to deliver one to), write the
   * `unanswerable` row that turns its buttons off, and say the run is no longer
   * waiting on the user. A request with no card — auto-approved, or already
   * answered — needs nothing.
   */
  private async retireWithdrawnCard(
    runId: string,
    protocolId: string,
  ): Promise<void> {
    const cards = this.cardIdsByRun.get(runId);
    const cardId = cards?.get(protocolId);
    if (cardId === undefined) {
      return;
    }
    cards?.delete(protocolId);
    if (cards?.size === 0) {
      this.cardIdsByRun.delete(runId);
    }
    const approval = this.approvals.abandon(runId, cardId);
    if (approval === null) {
      // Still being filed: its raiser closes it once the row is written.
      if (this.raisingCards.has(cardId)) {
        this.withdrawnWhileRaising.add(cardId);
      }
      return;
    }
    this.announceAwaiting(runId);
    await this.persist(
      this.em.fork(),
      runId,
      await this.seqs.reserve(runId),
      'unanswerable',
      null,
      unanswerablePayload(approval, 'withdrawn'),
    );
  }

  /**
   * Put a request that arrived with NO turn in flight in front of the user, as
   * the same card an in-turn one gets.
   *
   * The path this replaces is what a whole run was lost to. claude's process
   * outlives its turn and goes on working (`handleBetweenTurnEvent`), and eight
   * minutes after a turn had settled it asked an `AskUserQuestion`. With no turn
   * to raise a card, the session HELD it for a later turn to adopt — so the
   * transcript grew the tool-call row, the badge went on saying the agent was
   * working, and nothing anywhere offered a way to answer. Twenty-two minutes
   * later the idle window closed the process, the CLI read the close as a
   * refusal, and the user was shown a bare `claude run failed` for a question
   * they had never seen. Both halves are fixed: this raises the card, and the
   * session reports itself `parked` so the reaper leaves it alone.
   *
   * SYNCHRONOUS by contract — the session needs an immediate yes/no about who
   * owns the request — so the writes ride a floating promise. The claim is
   * therefore optimistic, and the one way it can be wrong is handled the way
   * the in-turn branch handles it: if the card cannot be persisted the user will
   * never see it, so the CLI is refused rather than left blocked forever.
   */
  private raiseHeldApproval(
    runId: string,
    adapter: AgentAdapter,
    event: Extract<AgentEvent, { type: 'approval_request' }>,
    respond: (
      allow: boolean,
      input?: unknown,
      option?: ApprovalOption,
    ) => boolean,
    /** False once the process asking was closed, as a Stop does at once. */
    stillKept: () => boolean,
    asksAgainWith: () => AsksAgainWith,
  ): boolean {
    const mapped = mapEventToItem(event);
    if (!mapped) {
      return false;
    }
    const isQuestion = isUserQuestion(
      adapter.getConfig().questionToolName,
      event.toolName,
    );
    if (!stillKept()) {
      respond(false);
      return true;
    }
    // A card id, never `event.id` — the in-turn branch states why.
    const cardId = this.approvals.mintCardId(event.id);
    this.rememberCardId(runId, event.id, cardId);
    void (async () => {
      const em = this.em.fork();
      try {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          mapped.kind,
          mapped.role,
          {
            ...mapped.payload,
            id: cardId,
            ...(await threadCardFields(
              this.runDao,
              em,
              HOST_MCP_SERVER_NAME,
              event.toolName,
              event.input,
            )),
            ...(await this.questionAttachments?.cardFields(
              runId,
              mapped.payload.questions,
            )),
          },
        );
      } catch (err) {
        this.abandonRaising(cardId);
        respond(false);
        this.logger.error(
          `run ${runId} could not persist a between-turn card for '${event.toolName}' — refused it instead: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        return;
      }
      if (!stillKept()) {
        this.withdrawnWhileRaising.add(cardId);
        respond(false);
      }
      if (await this.finishRaising(runId, cardId, event.toolName)) {
        return;
      }
      const raised =
        this.betweenTurnCards.get(runId) ?? new Map<string, () => boolean>();
      raised.set(cardId, stillKept);
      this.betweenTurnCards.set(runId, raised);
      this.approvals.track({
        runId,
        memberId: SINGLE_AGENT_NODE,
        requestId: cardId,
        toolName: event.toolName,
        input: event.input,
        question: isQuestion,
        agentCall: true,
        respond: (allow, answer, optionId) => {
          const { delivered, record } = deliverApprovalAnswer(
            adapter,
            event,
            allow,
            answer,
            // Arity-preserving, as `ApprovalRegistry.resolve` is: a one-time
            // verdict keeps the two-argument call it always made.
            (input, option) =>
              option === undefined
                ? respond(allow, input)
                : respond(allow, input, option),
            optionId,
            asksAgainWith(),
          );
          this.announceAwaiting(runId);
          // Answering IS acting in this thread, and the sidebar orders by the
          // row — see `noteUserActivity` for the jump this stops.
          void this.noteUserActivity(runId);
          if (!delivered) {
            return false;
          }
          return (async () => {
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'approval_verdict',
              null,
              {
                id: cardId,
                allow,
                ...record,
              },
            );
          })().catch((err: unknown) => {
            this.logger.error(
              `run ${runId} between-turn verdict item write failed: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          });
        },
      });
      // After the track, so the registry this reads already holds the card —
      // exactly as the in-turn branch orders it. Without this the badge keeps
      // announcing whatever the CLI was last doing, which is the half of the
      // report that read as "it says it is working while it waits for me".
      this.announceAwaiting(runId);
    })();
    return true;
  }

  /**
   * Everything the CLI produces with no turn of ours in flight.
   *
   * **This is a whole conversation, not a stray line.** After a turn's `result`
   * the CLI can start a further turn of its own accord — a delegate reporting
   * back is the measured cause, and its result line names itself
   * `origin:{kind:"task-notification"}`. `spawn-cli` has no turn to hand that
   * output to, so it arrives here.
   *
   * It used to be filtered down to the two halves of a tool call, on the
   * argument that those carry an id that pairs them while a stray message has
   * no anchor. The pairing half of that is right and is kept; the conclusion
   * was not. Measured on a live delegating chat (2026-08-14, claude 2.1.232):
   * seven seconds after the turn settled the CLI ran a whole further turn, and
   * this method dropped 2 `text` events, 5 `text_delta`, 2 `turn_complete`, a
   * `session`, and every progress and harvest event with them — keeping only
   * the tool call and its result. What the user saw is exactly what was
   * reported: a run badged `completed` with more work appearing under it, and
   * the agent's own messages after that point simply not arriving. Dropping an
   * event because geniro has no turn to file it under is geniro's bookkeeping
   * problem being charged to the user's transcript.
   *
   * So the rule is now the same one the in-turn path uses — whatever
   * `mapEventToItem` yields a row for is persisted, in arrival order, under
   * this run — plus the three things that are not rows: the live signals feed
   * the same partial stream, the self-reports feed the same harvest stores, and
   * a terminal event settles the run again.
   *
   * **The one thing that does NOT follow the in-turn path is the run status
   * after a Stop.** A cancelled run's trailing output is still recorded (the
   * work happened, and hiding it is how a transcript starts lying), but it must
   * not move the badge: the user asked this to stop, and a straggling `result`
   * flipping `cancelled` back to `completed` is the defect that first put a
   * filter here.
   *
   * Run-scoped by construction — its own `em` fork and the run's seq
   * allocator, nothing borrowed from a turn that has already settled. Failure
   * is logged and swallowed: this is called from the session's event path,
   * where a throw has no caller to reach.
   */
  /**
   * Add what a stretch the CLI ran by itself worked to the run's totals —
   * `Run.workedMs` and `toolCalls`, which the in-turn closure adds for a turn
   * of ours. Its main-thread tool calls are counted as they arrive and added
   * with its ending, whatever that ending is; only a completion carries a
   * duration.
   */
  private async countOffTurnWork(
    runId: string,
    event: AgentEvent,
  ): Promise<void> {
    if (event.type === 'tool_call' && event.parentToolUseId === undefined) {
      this.offTurnToolCalls.set(
        runId,
        (this.offTurnToolCalls.get(runId) ?? 0) + 1,
      );
      return;
    }
    if (terminalStatus(event) === null) {
      return;
    }
    const toolCalls = this.offTurnToolCalls.get(runId) ?? 0;
    this.offTurnToolCalls.delete(runId);
    const workedMs =
      event.type === 'turn_complete' ? (event.usage?.durationMs ?? null) : null;
    // Awaited, unlike the in-turn write: the ending's settle announce, a few
    // lines on, reads the totals back.
    await this.runDao.rememberWork(runId, workedMs, toolCalls).catch(() => {});
  }

  private async handleBetweenTurnEvent(
    runId: string,
    agent: AgentKind,
    cwd: string,
    /** The profile the turn ran under — see the `mcp_servers` arm below. */
    configDir: string | null,
    event: AgentEvent,
    session: AgentSession | null,
  ): Promise<void> {
    // A dying process can still flush stdout. Keep durable rows, but it no
    // longer owns the live plane or the badge of the run's next session.
    if (
      !this.ownsSession(runId, session) &&
      [
        'text_delta',
        'thinking_progress',
        'reasoning_delta',
        'tool_compose',
        'usage_progress',
        'delegate_progress',
        'cost_progress',
        'context_progress',
      ].includes(event.type)
    ) {
      return;
    }
    // The in-turn hold's twin, for a stretch the CLI opened by itself: the
    // agent has stopped and waits on sub-agents it launched there. It maps to
    // no row, so it is read ahead of the row gate.
    if (event.type === 'turn_held') {
      if (this.ownsSession(runId, session)) {
        this.announceRunHold(
          runId,
          event.open,
          heldActivity(event.open, event.unit),
          event.unit,
        );
      }
      return;
    }
    if (event.type === 'off_turn_started') {
      if (this.ownsSession(runId, session)) {
        this.holds.startStretch(runId, event.at);
      }
      return;
    }
    await this.countOffTurnWork(runId, event);
    // A continuation the CLI ran by itself made requests too, so the cache was
    // re-warmed by it. Awaited ahead of everything below, which is where the
    // continuation's own terminal settles the run and announces the expiry.
    if (event.type === 'turn_complete') {
      await this.rememberPromptCache(runId, event.usage);
    }
    // Live-only signals: no row, no seq, no replay — the same treatment the
    // in-turn handler gives them. Without these the transcript grows rows with
    // no live row above them, which is the "it says completed while it works"
    // half of the report seen from the other side.
    if (isLiveWordsEvent(event)) {
      if (event.parentToolUseId === undefined) {
        this.partials.feed(runId, SINGLE_AGENT_NODE, null, event);
        await this.restatusAfterOffTurnSignal(runId, event, session);
      }
      return;
    }
    if (event.type === 'tool_compose') {
      // The mapper already excludes a delegate's stream, so there is no
      // `parentToolUseId` guard to repeat here — the frame either describes the
      // main thread or was never produced.
      this.partials.composing(runId, SINGLE_AGENT_NODE, null, event);
      await this.restatusAfterOffTurnSignal(runId, event, session);
      return;
    }
    if (event.type === 'delegate_progress') {
      this.partials.delegate(runId, SINGLE_AGENT_NODE, null, event);
      return;
    }
    if (event.type === 'usage_progress') {
      // The live half of what the turn is COSTING. No durable twin beside it,
      // unlike `context_progress` below: the turn's own `turn_complete` usage
      // already carries these four counts for the whole turn, so filing them
      // per request would be the same money written down twice.
      this.partials.spend(runId, SINGLE_AGENT_NODE, null, event);
      return;
    }
    if (event.type === 'cost_progress') {
      // What a continuation the CLI opened by itself has spent so far — the
      // same live figure the in-turn site publishes, and ephemeral for the
      // same reason: its `result` line zeroes it as it writes the durable row.
      this.partials.cost(
        runId,
        SINGLE_AGENT_NODE,
        null,
        event.costUsd,
        event.estimatedCostUsd ?? null,
      );
      return;
    }
    if (event.type === 'context_progress') {
      this.partials.context(
        runId,
        SINGLE_AGENT_NODE,
        null,
        event.contextTokens,
      );
      await this.rememberContext(runId, SINGLE_AGENT_NODE, {
        contextTokens: event.contextTokens,
        contextWindowTokens: this.partials.acceptsReading(
          runId,
          SINGLE_AGENT_NODE,
          event.contextModel ?? null,
          true,
        )
          ? (event.contextWindowTokens ?? null)
          : null,
      });
      return;
    }
    // What the CLI reports about ITSELF is true whether or not a turn of ours
    // is open, and each of these feeds a panel rather than the transcript.
    if (event.type === 'slash_commands') {
      // The turn's own profile, exactly as the MCP arm below takes it: a CLI
      // answers for the plugins installed in the config directory it is
      // running under, so a chat on a profile reports a different set.
      this.skillHarvest.record(agent, cwd, configDir, event.commands);
      return;
    }
    if (event.type === 'mcp_servers') {
      // The turn's own profile, for the reason spelled out at the in-turn twin
      // of this arm: a chat carries one now, and filing it under the default
      // account's key both starves the profile's panel and poisons the default
      // one with another subscription's servers.
      const copy = readRunAgentCopy(
        (await this.runDao.getById(runId, this.em.fork()))?.agentCopy ?? null,
      );
      const allowListed =
        copy?.mcpAllowed !== undefined &&
        this.adapterFor(agent).getConfig().mcp.allowListUnavailableReason ===
          null;
      if (!allowListed) {
        this.mcpHarvest.record(agent, cwd, configDir, event.servers);
      }
      this.noteMcpMismatch(
        runId,
        agent,
        cwd,
        configDir,
        event.servers,
        copy === null
          ? null
          : { allowListed, disabled: copy.mcpDisabled ?? [] },
      );
      return;
    }
    if (event.type === 'session') {
      // The continuation runs in the same conversation, so this is the id a
      // later resume has to reach. Dropping it left the run resuming a session
      // that no longer had the last of its history. Written straight through
      // rather than through the turn's changed-only saver, which belongs to a
      // turn that no longer exists — the id repeats at most once per off-turn
      // continuation, so the dedupe it provides is not worth the coupling.
      await this.nodeStateDao.saveSessionId(
        runId,
        SINGLE_AGENT_NODE,
        event.sessionId,
        this.em.fork(),
      );
      return;
    }
    // A between-turn card the CLI took back — see the in-turn twin.
    if (event.type === 'approval_withdrawn') {
      await this.retireWithdrawnCard(runId, event.id);
      return;
    }
    // Above the row gate: it maps to no row, and it ends the stretch the late
    // calls' rows opened below.
    if (endsOffTurnStretch(event)) {
      await this.settleLateWork(runId, session);
      return;
    }
    // ABOVE the row gate, like the in-turn twin: a `shell_open` yields no row,
    // so a launch recorded below this line would be dropped and the count would
    // only ever go down.
    this.recordShellBracket(runId, event);
    if (
      event.type === 'shell_info' &&
      event.ending !== undefined &&
      !this.deleting.has(runId) &&
      !this.archiving.has(runId) &&
      this.adapters.for(agent).getConfig().shells.lateEndWakeReason !== null
    ) {
      this.commandEndWakes?.ended(
        chatWakeOwner(runId),
        event.workId,
        event.ending,
        () => this.registry.has(runId),
      );
    }
    const kept =
      event.type === 'follow_up_dropped'
        ? await this.withoutReturnedMessages(runId, event)
        : event;
    const mapped = kept === null ? null : mapEventToItem(kept);
    // Taken synchronously, before any await, so the pairing follows the order
    // events ARRIVED in rather than the order their writes finish.
    const compactions =
      this.offTurnCompactions.get(runId) ?? new CompactionRows();
    const compactionRows = compactions.rowsBefore(event, mapped);
    if (compactions.holding) {
      this.offTurnCompactions.set(runId, compactions);
    } else {
      this.offTurnCompactions.delete(runId);
    }
    if (!mapped && compactionRows.length === 0) {
      // No row and no live meaning — `background_work` bookkeeping for a turn
      // that no longer exists is the standing example.
      return;
    }
    try {
      const em = this.em.fork();
      for (const row of compactionRows) {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          row.kind,
          row.role,
          row.payload,
        );
      }
      if (!mapped) {
        return;
      }
      const ownsLivePlane = this.ownsSession(runId, session);
      if (ownsLivePlane && endsReasoningStretch(event)) {
        this.partials.endThinking(runId, SINGLE_AGENT_NODE, null);
      }
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        mapped.kind,
        mapped.role,
        ownsLivePlane
          ? {
              ...mapped.payload,
              ...this.partials.thoughtFields(
                runId,
                SINGLE_AGENT_NODE,
                mapped.kind,
                endsReasoningStretch(event),
              ),
            }
          : mapped.payload,
      );
      if (
        terminalStatus(event) !== null &&
        this.sessions.peek(runId) === null
      ) {
        // A process closed mid-stretch bills it on this row, and its own
        // `cost_progress` zero is no longer read (above).
        this.partials.retireCost(runId, SINGLE_AGENT_NODE, null);
      }
      if (endsCliTimedTurn(event)) {
        await this.catchUpHeldWork(runId);
      }
      // Main thread only, exactly as in the in-turn path above: the tail holds
      // the main agent's words, so a delegate's durable message must not take
      // them away.
      if (
        ownsLivePlane &&
        mapped.kind === 'message' &&
        event.parentToolUseId === undefined
      ) {
        this.partials.retire(runId, SINGLE_AGENT_NODE, null);
      }
      // The ROW is written whatever produced it — a transcript that hides work
      // is the other way of lying. What the RUN is doing is a different
      // question, and a DELEGATE's row does not answer it.
      //
      // A delegate is the background work the turn was already held for, and
      // its trailing rows land as it finishes. Restating them as the run
      // working again put a `still working` spinner on screen at the exact
      // moment the work ENDED — and nothing could ever take it down, because
      // only a terminal event settles this state and a delegate winding up
      // opens no turn of its own to produce one. Reproduced: the delegate's
      // block reads `done`, the turn reads `✓ done`, and the row under them
      // counts upward for as long as the chat is open. That is the reported
      // "the agent seems to have finished working, but its status didn't
      // change — it's still writing still working".
      //
      // A delegate still working is not lost by this: the renderer derives it
      // from the transcript (`subagentRunning`), which closes by itself when
      // the delegate's block returns. The CLI genuinely carrying on — a
      // task-notification continuation — writes MAIN-THREAD rows and still
      // flips the run back to `running`, and its own result settles it again.
      //
      // The delegate LIFECYCLE announcement is main-thread and so passes that
      // test, and its two directions mean opposite things. A delegate STARTING
      // is the run working — that is the whole point of routing it here, since
      // a delegate launched between turns is otherwise invisible and the run
      // reads `completed` under agents that are demonstrably still going. A
      // delegate FINISHING is the same "restated the end of work as the start
      // of some" the paragraph above is about, and would latch the spinner on
      // with nothing left to take it down.
      //
      // A delegate's OWN row takes the third path, {@link leaseOnDelegateRow}:
      // it makes the same "something is being produced" claim, under an expiry
      // rather than under a terminal event it will never get. Refusing it
      // outright — which is what this branch used to do — is what left a run
      // reading `completed` while its sub-agent blocks went on filling up.
      this.recordDelegateBracket(runId, event);
      if (event.parentToolUseId !== undefined) {
        await this.leaseOnDelegateRow(runId, event.parentToolUseId, session);
      } else if (restatesRunAsWorking(event)) {
        await this.restatusAfterOffTurnEvent(em, runId, event, session);
      }
    } catch (err: unknown) {
      this.logger.error(
        `run ${runId} failed to persist a between-turn ${event.type}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * What an off-turn row does to the run's badge.
   *
   * A settled run that is producing rows again is working again, so it goes
   * back to `running`; the continuation's own result settles it. Two runs are
   * left alone entirely:
   *
   * - one the user CANCELLED. Stop is final — a straggling result flipping
   *   `cancelled` back to `completed` tells them their Stop did not take.
   * - one whose status this method did not write. `spawn-cli` only routes here
   *   while no turn is open, but this handler is async, so a new turn can have
   *   opened in between — and settling THAT turn's run on the previous one's
   *   trailing result is the exact defect `cancelledTurnMayStillEmit` was
   *   written to stop. {@link offTurnRuns} is how it knows the difference: it
   *   holds the runs whose `running` is its own.
   */
  private async restatusAfterOffTurnEvent(
    em: EntityManager,
    runId: string,
    event: AgentEvent,
    session: AgentSession | null,
  ): Promise<void> {
    const settled = terminalStatus(event);
    if (settled) {
      // A restate read before this ending must not write `running` after it.
      if (this.ownsSession(runId, session)) {
        this.offTurnEventClaims.delete(runId);
        this.offTurnSignalClaims.delete(runId);
      }
      const run = await this.runDao.getById(runId, em);
      if (
        !this.ownsSession(runId, session) ||
        !run ||
        run.status === 'cancelled'
      ) {
        return;
      }
      // The continuation has finished, so nothing is owed to a delegate whose
      // rows opened this stretch — its lease has just been answered by the very
      // terminal event it existed for want of.
      this.clearDelegateLease(runId);
      if (this.offTurnRuns.delete(runId)) {
        const ending =
          settled === 'completed'
            ? await this.threadAnswers?.endingOf(runId)
            : undefined;
        await this.setRunStatus(em, runId, settled, {
          summary:
            event.type === 'error' ? event.message : (ending?.text ?? null),
          housekeeping: ending?.quiet === true,
          answered: ending?.answered === true,
        });
        // A continuation the CLI opened by itself grows the context as much as
        // a turn the user sent, so it is checked on the same terms.
        if (settled === 'completed') {
          void this.autoCompactIfDue(runId);
        }
      }
      return;
    }
    // Before the claim: a stopped process's flushed row must not take it over
    // from the live session's.
    if (!this.ownsSession(runId, session)) {
      return;
    }
    const claim = Symbol('off-turn-event');
    this.offTurnEventClaims.set(runId, claim);
    try {
      const run = await this.runDao.getById(runId, em);
      // A turn the user sent may have claimed the run during the read: it owns
      // the badge now, and `offTurnRuns` set under it would let a trailing
      // terminal settle that turn.
      if (
        this.offTurnEventClaims.get(runId) !== claim ||
        !this.ownsSession(runId, session) ||
        !run ||
        run.status === 'cancelled' ||
        this.registry.has(runId)
      ) {
        return;
      }
      if (run.status === 'running' || this.offTurnRuns.has(runId)) {
        // Either a real turn owns it, or this method already moved it — the
        // phrase is worth repeating either way, the write is not.
        this.announceActivity(runId, offTurnActivity(event));
        return;
      }
      this.offTurnRuns.set(runId, run.status);
      try {
        await this.setRunStatus(em, runId, 'running', {
          activity: offTurnActivity(event),
        });
      } catch (err: unknown) {
        // Unwritten, so not flipped: the next row must try again.
        if (this.offTurnRuns.get(runId) === run.status) {
          this.offTurnRuns.delete(runId);
        }
        throw err;
      }
    } finally {
      if (this.offTurnEventClaims.get(runId) === claim) {
        this.offTurnEventClaims.delete(runId);
      }
    }
  }

  /**
   * Hand back the badge an off-turn stretch of LATE calls took
   * ({@link endsOffTurnStretch}). Such a stretch has no terminal event to end
   * it, so without this the run reads `running` until its session closes.
   * Guarded like the terminal branch of {@link restatusAfterOffTurnEvent}: a
   * restate read before this must not write `running` after it, and a badge
   * this path did not take is not its to hand back. A delegate still producing
   * rows keeps the stretch: its lease's expiry hands the badge back. Runs only
   * after the run's earlier between-turn handlers ({@link offTurnInFlight}),
   * so the late result's own `running` has landed before the re-read.
   */
  private async settleLateWork(
    runId: string,
    session: AgentSession | null,
  ): Promise<void> {
    if (!this.ownsSession(runId, session)) {
      return;
    }
    this.offTurnEventClaims.delete(runId);
    this.offTurnSignalClaims.delete(runId);
    const restoreTo = this.offTurnRuns.get(runId);
    if (
      restoreTo === undefined ||
      this.registry.has(runId) ||
      this.delegateLeases.has(runId)
    ) {
      return;
    }
    this.offTurnRuns.delete(runId);
    await this.restoreOffTurnBadge(runId, restoreTo);
  }

  /**
   * File the CLI's own context reading on the run row.
   *
   * The DURABLE twin of the live `context_progress` delta, written from the same
   * event at both of its sites so the two cannot report different moments. It is
   * what a client with no live reading draws the ring from — a reload, a
   * reconnect, a chat opened for the first time this session — and the
   * alternative it replaces is the last SETTLED turn's usage, which on this
   * app's work can be an hour and half a million tokens old. REPORTED against a
   * chat whose ring read 2% beside a panel reading 46%: the last settled turn
   * ended right after a `/compact`.
   *
   * Every reading, unthrottled. This is one small UPDATE per main-thread model
   * response — the same cadence at which the transcript is already gaining rows,
   * and a fraction of what each of those costs.
   *
   * Failure is swallowed with a log line: this is bookkeeping for a readout, and
   * a run must never fail a turn over it. Which halves of the reading are
   * usable is the DAO's rule, since it is the one that must never clear either.
   */
  /**
   * The user just acted in this thread — move its row so the sidebar knows.
   *
   * The sidebar orders by `updatedAt` inside its tier, and the only writers of
   * that column are status changes: a message that starts a turn, and a settle.
   * Two interactions write no status at all — ANSWERING a question card, and a
   * follow-up delivered into a turn already running — so both left the row
   * stamped with whenever the turn had begun. The first is what got reported:
   * a thread led the list while it was asking and dropped several places the
   * moment it was answered, because that is where its turn-start time put it.
   *
   * It ANNOUNCES rather than only writing, since the sort reads the client's
   * copy of the row and nothing else would refresh it; and it never touches the
   * status, which is not this event's to state — the turn is running before the
   * answer and running after it.
   *
   * Failure is swallowed with a log line, like the context write beside it: a
   * row that did not move is a thread one place lower in a list, and no turn
   * should fail over it.
   */
  private async noteUserActivity(runId: string): Promise<void> {
    const at = new Date();
    try {
      await this.runDao.touch(runId, at);
      this.bus.publishRunStatus({
        runId,
        status: null,
        at: at.toISOString(),
      });
    } catch (err) {
      this.logger.warn(
        `failed to record user activity for run ${runId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async rememberContext(
    runId: string,
    ownerKey: string,
    reading: {
      contextTokens?: number | null;
      contextWindowTokens?: number | null;
      contextEstimated?: boolean;
    },
  ): Promise<void> {
    // A reading that names no window borrows the one the live plane already
    // resolved for this owner — most readings carry a count alone, so without
    // this the durable row keeps a numerator nothing can divide. Above BOTH
    // writes rather than between them, for the reason the next comment gives:
    // resolving after the twin would fix the stored row and leave every
    // client's ring undrawn.
    const window = this.partials.isWindowDropped(runId, ownerKey)
      ? null
      : (reading.contextWindowTokens ??
        this.partials.windowFor(runId, ownerKey));
    // The in-memory twin FIRST, and unconditionally: it is what every status
    // broadcast is stamped from, so a database write that fails must not also
    // cost every client its reading. Same rule the DAO applies — a half of the
    // pair that was not reported does not clear the half that was.
    this.contexts.remember(runId, {
      tokens: reading.contextTokens ?? null,
      window,
      estimated: reading.contextEstimated === true,
    });
    const tokens = reading.contextTokens ?? null;
    if (
      tokens !== null &&
      tokens > 0 &&
      this.compactionBaselines.get(runId) === 'pending'
    ) {
      this.compactionBaselines.set(runId, tokens);
    }
    try {
      await this.runDao.rememberContext(runId, {
        ...reading,
        contextWindowTokens: window,
      });
    } catch (err) {
      this.logger.warn(
        `failed to record the context reading for run ${runId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Move the chat's prompt-cache expiry on as one of its turns ends — see
   * {@link RunDao.rememberPromptCache}. Logged and swallowed: a missed expiry
   * costs a warning on the composer, never the turn.
   */
  private async rememberPromptCache(
    runId: string,
    usage: AgentUsage | null | undefined,
  ): Promise<void> {
    try {
      await this.runDao.rememberPromptCache(
        runId,
        {
          ttlMs: usage?.promptCacheTtlMs ?? null,
          reason: usage?.promptCacheTtlReason ?? null,
        },
        new Date(),
      );
    } catch (err) {
      this.logger.warn(
        `failed to record the prompt cache expiry for run ${runId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Drop the run's context count after a compaction — see
   * {@link RunDao.forgetContext}. Logged and swallowed like the write beside
   * it: a stale ring is worth a warning, never a failed turn.
   */
  private async forgetContext(runId: string): Promise<void> {
    this.contexts.forgetTokens(runId);
    try {
      await this.runDao.forgetContext(runId);
    } catch (err) {
      this.logger.warn(
        `failed to clear the context reading for run ${runId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * What a LIVE off-turn signal does to the run's badge.
   *
   * Rows are only half of what a continuation produces. An agent that is
   * THINKING has emitted no row at all — and on a long think it will not for
   * minutes — and neither has one part-way through a sentence. Both signals
   * were routed to the live tail and nowhere else, so the transcript grew a
   * `Thinking… 500 tokens · 6s` line directly under a `✓ done` footer while the
   * sidebar row still read `completed`. That is the reported "it show as
   * completed, but its actually thinking", and the claim it needs is the one
   * {@link restatusAfterOffTurnEvent} already makes about rows: something is
   * being produced under a run that had settled, so the run is working again.
   *
   * Deliberately a separate method rather than another caller of that one, for
   * two reasons a shared body could not hold:
   *
   * - A delta fires many times a second. Once the flip has happened the phrase
   *   never changes, so {@link offTurnRuns} short-circuits the rest of the
   *   burst before it reaches the database.
   * - A run whose `running` belongs to a REAL turn is left entirely alone here,
   *   instead of having that turn's activity phrase restated as `still
   *   working`. A row is worth re-announcing for; an unfinished word is not.
   *
   * `context_progress` is the one live signal deliberately NOT routed here: it
   * measures the WINDOW rather than asserting that anything is being produced,
   * and it is also emitted synthetically once a compaction has FINISHED — the
   * one moment the CLI is demonstrably not working. The other three
   * (`text_delta`, `thinking_progress`, `reasoning_delta`) each carry something
   * the model just authored, which is exactly the claim this makes.
   */
  private async restatusAfterOffTurnSignal(
    runId: string,
    event: AgentEvent,
    session: AgentSession | null,
  ): Promise<void> {
    if (this.offTurnRuns.has(runId) || this.offTurnSignalClaims.has(runId)) {
      return;
    }
    const claim = Symbol('off-turn-signal');
    this.offTurnSignalClaims.set(runId, claim);
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      // A cancelled run stays cancelled — Stop is final, exactly as it is for an
      // off-turn row — and a `running` one, or one a sent turn has claimed
      // during the read, is somebody else's to describe.
      if (
        this.offTurnSignalClaims.get(runId) !== claim ||
        !this.ownsSession(runId, session) ||
        !run ||
        run.status === 'cancelled' ||
        run.status === 'running' ||
        this.registry.has(runId)
      ) {
        return;
      }
      this.offTurnRuns.set(runId, run.status);
      await this.setRunStatus(em, runId, 'running', {
        activity: offTurnActivity(event),
      });
    } finally {
      if (this.offTurnSignalClaims.get(runId) === claim) {
        this.offTurnSignalClaims.delete(runId);
      }
    }
  }

  /**
   * What a DELEGATE's off-turn row does to the run's badge.
   *
   * A delegate whose launching `Task` call has already returned goes on working
   * with nothing holding the turn open for it: `spawn-cli` only holds on
   * `background_work`, which is the CLI's own `task_started` bracket, and a
   * delegate it never brackets is invisible to that mechanism. The turn's
   * `result` therefore settles the run while the delegate's steps keep arriving
   * — reproduced against the real renderer: two sub-agent blocks climbing from
   * 0 to 7 tool calls, their rows persisted the whole time, under a header
   * reading `✓ completed`. That is the reported "some internal processes are
   * running, but it's shown as Completed".
   *
   * So a delegate's row makes the same claim a main-thread one does — something
   * is being produced under a run that had settled — and the two directions
   * that used to be refused here are both kept:
   *
   * - It is still not {@link restatusAfterOffTurnEvent}. That method's `running`
   *   is ENDED by a terminal event, and a delegate produces none; restating a
   *   delegate's trailing rows through it is what latched a `still working`
   *   spinner on at the exact moment the work ended, with nothing able to take
   *   it down. The lease is that missing off-switch.
   * - A delegate CLOSING still restates nothing — `restatesRunAsWorking`
   *   answers no — and now need not be special-cased: a close carries no
   *   `parentToolUseId`, so it never reaches here at all.
   *
   * Renewal is free — a live delegate emits rows continuously, and re-arming a
   * timer must not cost a write — so only the FIRST row of a quiet stretch
   * touches the database.
   */
  private async leaseOnDelegateRow(
    runId: string,
    delegateId: string,
    session: AgentSession | null,
  ): Promise<void> {
    if (this.closedDelegates.get(runId)?.has(delegateId)) {
      // Its trailing rows, not its work — see {@link closedDelegates}. This is
      // the case the row path refuses outright, and it stays refused.
      return;
    }
    if (this.backgroundWork.isDelegateOut(runId, delegateId)) {
      // A BRACKETED delegate — its CLI announced it out and will announce it
      // closed. The badge already says so (`subagentsOut` holds the run in
      // `waiting on background work`), and its close is what ends that. A lease
      // here would put `running · still working` over it instead, and since a
      // close is no terminal event, keep it there for the whole lease after the
      // work had ended: measured on codex, whose sub-agents stream their own
      // steps, a chat read `running` with both blocks closed and the composer
      // queueing messages behind an agent that had finished.
      return;
    }
    const held = this.delegateLeases.get(runId);
    if (held) {
      held.timer.refresh();
      return;
    }
    if (this.leaseClaims.has(runId)) {
      // A lease for this run is being taken as this row arrives, so the row
      // that started it covers this one too — and there is no timer to renew
      // yet. See {@link leaseClaims}.
      return;
    }
    const claim = Symbol('delegate-lease');
    this.leaseClaims.set(runId, claim);
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      // Same two exemptions as every other off-turn restate: Stop is final, and
      // a `running` run is somebody else's to describe — either a real turn owns
      // it, or the main thread's own continuation already flipped it, and that
      // one settles itself.
      if (
        !this.ownsSession(runId, session) ||
        !run ||
        run.status === 'cancelled' ||
        run.status === 'running'
      ) {
        return;
      }
      if (this.leaseClaims.get(runId) !== claim) {
        // Something took the badge over while the run was being read, and said
        // so by dropping this claim. Installing the lease now would take it
        // back — and the key may already belong to a later acquisition, which
        // is why identity is compared rather than presence.
        return;
      }
      const timer = setTimeout(() => {
        void this.expireDelegateLease(runId);
      }, DELEGATE_ROW_LEASE_MS);
      timer.unref?.();
      this.delegateLeases.set(runId, { timer });
      this.offTurnRuns.set(runId, run.status);
      await this.setRunStatus(em, runId, 'running', {
        activity: 'still working',
      });
    } finally {
      // Only ever our OWN claim: the read can throw (the caller swallows it),
      // and a stranded claim would send every later delegate row home at the
      // guard above — no lease ever taken again, the badge reading `completed`
      // while sub-agents fill, which is the defect the lease exists to remove.
      if (this.leaseClaims.get(runId) === claim) {
        this.leaseClaims.delete(runId);
      }
    }
  }

  /**
   * The delegate has gone quiet for a whole lease, so hand the badge back.
   *
   * Re-reads rather than trusting the lease: a real turn may have started in
   * the meantime (which clears the lease, but the timer may already have been
   * queued), and only a run still wearing the `running` this lease put there is
   * this method's to change back.
   */
  private async expireDelegateLease(runId: string): Promise<void> {
    const held = this.delegateLeases.get(runId);
    if (!held) {
      return;
    }
    this.delegateLeases.delete(runId);
    const restoreTo = this.offTurnRuns.get(runId);
    if (restoreTo === undefined || this.registry.has(runId)) {
      return;
    }
    this.offTurnRuns.delete(runId);
    try {
      await this.restoreOffTurnBadge(runId, restoreTo);
    } catch (err: unknown) {
      this.logger.error(
        `run ${runId} delegate-lease expiry failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Close the cards whose asking process is gone: nothing can take their answer. */
  private closeOrphanedCards(runId: string): void {
    const raised = this.betweenTurnCards.get(runId);
    if (raised === undefined) {
      return;
    }
    const orphaned: PendingApproval[] = [];
    for (const [cardId, stillKept] of raised) {
      if (stillKept()) {
        continue;
      }
      raised.delete(cardId);
      const card = this.approvals.abandon(runId, cardId);
      if (card !== null) {
        orphaned.push(card);
      }
    }
    if (raised.size === 0) {
      this.betweenTurnCards.delete(runId);
    }
    if (orphaned.length === 0 || this.deleting.has(runId)) {
      return;
    }
    this.announceAwaiting(runId);
    void (async () => {
      const em = this.em.fork();
      for (const card of orphaned) {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          'unanswerable',
          null,
          unanswerablePayload(card),
        );
      }
    })().catch((err: unknown) => {
      this.logger.error(
        `run ${runId} could not close the cards of its ended process: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /**
   * The run's CLI process is gone, so no terminal event is ever coming.
   *
   * REPORTED as "seems like its stuck" and "It finished but stucked - i have to
   * ask about a status to continue". An off-turn `running` — the latch a
   * main-thread row takes, and the lease a delegate's row takes — ends on a
   * terminal event from that process. Close the process and the badge is
   * stranded: measured on run 1fb3a9f5, the idle window reaped the session
   * three seconds after its last row and the run read `running · still working`
   * from then on, with the composer refusing to send rather than queueing
   * behind anything. The only way out was to send a message, which is exactly
   * what the second report describes doing.
   *
   * A close is therefore the OTHER ending an off-turn badge can have, and the
   * only one available once the process cannot speak. It is not a lease expiry
   * with a shorter clock: the expiry is a GUESS that a quiet delegate has
   * finished, this is the certainty that nothing more can arrive.
   *
   * Deliberately does nothing for a run a real turn owns ({@link registry}) —
   * that turn settles itself, and the session it is closing is being REPLACED
   * (`it could not serve the next turn`) rather than abandoned — nor for one
   * being deleted, whose rows are on their way out.
   *
   * **A close that INTERRUPTED work owes the user a sentence**, which is the
   * `interrupted` half. Restoring the badge is right either way, but the badge
   * it restores is the status the off-turn stretch took over — routinely
   * `completed`, from a turn that ended before the agent carried on — so a
   * cut-off agent left a thread reading `completed` over eleven pending tasks
   * with nothing anywhere naming what happened. REPORTED as "Тред сам по себе
   * остановился … я должен писать ему какое-то сообщение, чтобы он продолжил",
   * and the transcript agreed with the badge rather than with the truth. The
   * eviction that caused THAT case cannot happen any more (`OFF_TURN_ACTIVE_MS`
   * in the registry), so this is the net under the cases that remain — and it
   * is deliberately gated on the work being RECENT rather than fired on every
   * close, because reaping a session that has sat quiet for half an hour is
   * housekeeping and a row per chat would be noise.
   *
   * **A process that ENDED BY ITSELF arrives here too** (`exited`) — a crash,
   * an OOM kill, a `pkill` — and strands the badge in exactly the same way.
   * It is handled identically except for the sentence, which must not claim
   * geniro closed a process that died under it.
   */
  private async settleAfterSessionClosed(
    runId: string,
    interrupted = false,
    exited = false,
    cause: SessionCloseCause | null = null,
  ): Promise<void> {
    this.closeOrphanedCards(runId);
    this.clearDelegateLease(runId);
    // No process, so nothing is held for: a hold announced between turns has
    // no finalizer to clear it, and its own release arrives after the session
    // stopped being this run's.
    if (this.heldRuns.has(runId) && !this.registry.has(runId)) {
      this.announceRunHold(runId, 0, null);
    }
    // A TEAM's sessions reach this listener too, under the executor's
    // composite key (`<runId>::node:…` / `<runId>::call:…`), which names no run
    // and so matches nothing below. That is the right outcome rather than a
    // lucky one: the executor numbers its run's rows with its own counter, so a
    // close written from here with this service's allocator could collide with
    // them. The executor states those endings itself
    // (`TeamExecutorService.sessionClosers`).
    //
    // AHEAD of the early return below, which is about the off-turn BADGE and
    // asks a question this does not share: a run that never took an off-turn
    // stretch has no badge to hand back and returns here, and that is the very
    // shape the strand appears in — the agent said its piece, the turn settled
    // `completed`, and its delegates were still out. Skipped only for a run
    // being deleted, whose transcript is going away with it.
    if (!this.deleting.has(runId)) {
      await this.closeStrandedDelegates(
        runId,
        cause === 'user-stop' || cause === 'open-in-terminal',
      );
    }
    const restoreTo = this.offTurnRuns.get(runId);
    if (
      restoreTo === undefined ||
      this.registry.has(runId) ||
      this.deleting.has(runId)
    ) {
      return;
    }
    this.offTurnRuns.delete(runId);
    try {
      // Its own row says that one (`TerminalConversations`).
      if (interrupted && cause !== 'open-in-terminal') {
        await this.noteInterruptedSession(runId, exited);
      }
      await this.restoreOffTurnBadge(runId, restoreTo);
    } catch (err: unknown) {
      this.logger.error(
        `run ${runId} failed to settle after its session closed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Say in the TRANSCRIPT that the agent was cut off, not merely in the log.
   *
   * A WARNING, and one of the few that is genuinely about geniro rather than
   * about the agent: the CLI was working and this app stopped it. The sentence
   * names the recovery, because there is one and it is not obvious — the
   * conversation is intact, so the next message resumes it with everything the
   * agent had said still in the thread.
   *
   * Best-effort, like every other note here: the process is already gone, and
   * failing to explain that must not also fail the badge restore that follows.
   *
   * `exited` picks the cause the sentence names. A process that died under
   * geniro — crashed, killed from outside — was not closed by it, and saying
   * it was would send the user looking for a setting that did nothing.
   */
  private async noteInterruptedSession(
    runId: string,
    exited: boolean,
  ): Promise<void> {
    await this.persist(
      this.em.fork(),
      runId,
      await this.seqs.reserve(runId),
      'system',
      null,
      {
        message: exited
          ? "The agent's process ended on its own while it was still " +
            'working, so it stopped here. The conversation is intact — send ' +
            'a message to pick the thread up where it left off.'
          : 'The agent was still working when geniro closed its process, so ' +
            'it stopped here. Nothing is lost — send a message to pick the ' +
            'thread up where it left off.',
        severity: 'warning',
      },
    ).catch((err: unknown) => {
      this.logger.error(
        `run ${runId} interrupted-session note failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /**
   * State the ending for every delegate this run still has out, because the
   * process that owed it is gone.
   *
   * The ONE thing geniro can honestly say about a background delegate whose CLI
   * never announces an ending — see `utils/open-delegates.ts` for the two
   * measurements this rests on: cursor-agent reports no such ending on any
   * channel, and its delegates run inside the ACP process that launched them.
   * So a session closing is not a guess about the work, it is the work being
   * over, and it is the SAME rule `spawn-cli` already follows for shells: the
   * daemon writes a close for every unit still open when the CLI process dies.
   * Delegates were simply the half of that rule nobody had written.
   *
   * `untracked` with `trackingLost: 'process-ended'`, on the vocabulary's own
   * terms: the delegate did not report back, so `completed` is an outcome
   * nothing measured, while its work is over. Its CLI's record may still say
   * how it ended (`SubagentRecoveryService`). On the user's Stop it is
   * `stopped`: the Stop is what ended it.
   *
   * A TURN settling closes nothing here. A turn-settle closer existed for a
   * release, writing a close with no outcome for every delegate still out when
   * a cursor turn completed — and the renderer draws such a block `completed`,
   * so nine reviewers still working read as nine green checks under a Manager
   * that then had to send the QA back to wait for them. A cursor delegate's
   * ending is now read off its own transcript (`AcpSession`'s delegate watch),
   * which is the only closer that can tell a finished delegate from a working
   * one.
   *
   * Written through `mapEventToItem` like every other row, so the payload keeps
   * ONE writer and a closing row a client folds is byte-identical to one a CLI
   * produced.
   */
  private async closeStrandedDelegates(
    runId: string,
    /** The user's own act closed the session, which is what ended them. */
    stopped = false,
  ): Promise<boolean> {
    try {
      const em = this.em.fork();
      // WHERE each delegate belongs, taken from its own rows — the member, and the
      // call when a callee sub-turn launched it.
      //
      // A delegate is launched BY a member and every row it produces carries that
      // member's id; the closes written here used to carry null, because this
      // service is the chat path and a chat has no members. On a chat that is
      // invisible — null is the right answer there — and on a TEAM run it
      // silently voided the whole repair: the renderer folds delegates per
      // agent, so eleven closes filed at run level reached none of the eleven
      // delegates sitting under `qa`, and the card went on counting them.
      //
      // REPORTED as "он пишет, что один из app-агентов активен, хотя он же
      // должен быть закончен", and measured on that very run — 22 opens under
      // `qa`, 11 closes under NULL, `11 active · 14 threads` on a card whose
      // run had finished an hour earlier. The call id is the same defect one
      // level down: a callee's rows are nested under its call block by the
      // payload's `callId`, so a close without one never reached the delegate.
      const stranded = strandedDelegates(
        await this.itemDao.subagentInfoRows(runId, em),
      );
      for (const delegate of stranded) {
        const mapped = mapEventToItem(
          stopped
            ? delegateCloseEvent(delegate.id, 'stopped')
            : processEndedCloseEvent(delegate.id),
        );
        if (mapped === null) {
          continue;
        }
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          mapped.kind,
          mapped.role,
          {
            ...mapped.payload,
            ...ownerFields(delegate),
          },
          delegate.memberId,
        );
      }
      if (stranded.length > 0) {
        this.logger.log(
          `run ${runId}: closed ${stranded.length} sub-agent(s) left out by its agent session`,
        );
      }
      return true;
    } catch (err: unknown) {
      // Best-effort, like every other note on this path: the process is already
      // gone, and failing to record that must not also fail the badge restore
      // that follows.
      this.logger.error(
        `run ${runId} failed to close its stranded sub-agents: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    } finally {
      // The rows above are persisted directly rather than raised as agent
      // events, so `recordDelegateBracket` never sees them — the badge count is
      // retired here, once, instead of per row. In a FINALLY: the process that
      // ran those delegates is gone either way, and a write that threw half way
      // used to skip this and leave the run reporting delegates out over closes
      // that said otherwise, until the run was deleted.
      this.backgroundWork.retireDelegates(runId);
    }
  }

  /**
   * The boot half of {@link closeStrandedDelegates}: close what a daemon that
   * died never got to.
   *
   * A session close is the ordinary writer, and it runs in-process — so a
   * SIGKILL, a crash or a machine restart leaves those rows unwritten and the
   * delegates declared out forever, which reads on screen as a finished chat
   * with nine sub-agents eternally working. No session can exist at boot, so
   * every open delegate in the database is by construction stranded and this
   * needs no liveness test of its own.
   *
   * Run by `StrandedWorkReconcileService` before listen over the runs written
   * to since it last found them closed; answers the ones it could not close.
   */
  async reconcileStrandedDelegates(
    runIds: readonly string[],
  ): Promise<string[]> {
    try {
      const em = this.em.fork();
      const byRun = new Map<string, unknown[]>();
      for (const row of await this.itemDao.subagentInfoRowsOfRuns(runIds, em)) {
        const payloads = byRun.get(row.runId);
        if (payloads) {
          payloads.push(parsePayload(row.payload));
        } else {
          byRun.set(row.runId, [parsePayload(row.payload)]);
        }
      }
      let repaired = 0;
      const unsettled: string[] = [];
      for (const [runId, payloads] of byRun) {
        if (openDelegateIds(payloads).length === 0) {
          continue;
        }
        if (await this.closeStrandedDelegates(runId)) {
          repaired += 1;
        } else {
          unsettled.push(runId);
        }
      }
      if (repaired > 0) {
        this.logger.warn(
          `closed the stranded sub-agents of ${repaired} run(s) on boot`,
        );
      }
      return unsettled;
    } catch (err: unknown) {
      // Never block boot — a fresh database whose schema sync has not created
      // the table yet has nothing to reconcile.
      this.logger.error(
        `boot reconcile of stranded sub-agents failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [...runIds];
    }
  }

  /**
   * The shell twin of {@link reconcileStrandedDelegates}: close every detached
   * command a prior daemon left declared running.
   *
   * A command's close is announced by the CLI process's own exit (`spawn-cli`),
   * so a daemon killed before that exit was heard leaves the command listed as
   * running for the life of the transcript — and before the executor wrote its
   * own closes at a team's end, every finished team did the same to
   * whatever its members still had out. No process can exist this early, so every
   * open command on disk is stranded by construction. Answers the runs it
   * could not close.
   */
  async reconcileStrandedShells(
    runIds: readonly string[],
    cause: InterruptCause,
  ): Promise<string[]> {
    try {
      const em = this.em.fork();
      const byRun = new Map<string, ShellRow[]>();
      for (const row of await this.itemDao.shellRowsOfRuns(runIds, em)) {
        const rows = byRun.get(row.runId);
        if (rows) {
          rows.push(row);
        } else {
          byRun.set(row.runId, [row]);
        }
      }
      let repaired = 0;
      for (const [runId, rows] of byRun) {
        const stranded = strandedShells(rows);
        for (const shell of stranded) {
          const mapped = mapEventToItem(shellCloseEvent(shell));
          if (mapped === null) {
            continue;
          }
          await this.persist(
            em,
            runId,
            await this.seqs.reserve(runId),
            mapped.kind,
            mapped.role,
            {
              ...mapped.payload,
              ...ownerFields(shell),
            },
            shell.memberId,
          );
        }
        if (stranded.length > 0) {
          repaired += 1;
        }
        if (stranded.length > 0 || rows.some(isShutdownClose)) {
          await this.noteStoppedCommands(em, runId, rows, stranded, cause);
        }
      }
      if (repaired > 0) {
        this.logger.warn(
          `closed the stranded background commands of ${repaired} run(s) on boot`,
        );
      }
      return [];
    } catch (err: unknown) {
      this.logger.error(
        `boot reconcile of stranded background commands failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [...runIds];
    }
  }

  /**
   * Tell each conversation of a live run which of its commands the stop
   * ended — those the shutdown closed since the last boot's reconcile, and
   * those no close was written for. A run the boot keeps for its drain gets
   * them in its continuation record; any other is told now
   * ({@link tellStoppedCommands}).
   */
  private async noteStoppedCommands(
    em: EntityManager,
    runId: string,
    rows: readonly ShellRow[],
    stranded: readonly StrandedShell[],
    cause: InterruptCause,
  ): Promise<void> {
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.archivedAt !== null || run.status === 'cancelled') {
      return;
    }
    const owed = readRestartContinuation(run.restartContinuation ?? null);
    const stopped = [
      ...shellsStoppedByShutdown(rows, run.reconciledThroughSeq ?? -1),
      ...stranded,
    ];
    if (stopped.length === 0) {
      return;
    }
    const launching = await this.itemDao.toolCallsByIds(
      runId,
      stopped.flatMap((shell) =>
        shell.toolCallId === null ? [] : [shell.toolCallId],
      ),
      em,
    );
    const commands = stopped.flatMap((shell) => {
      const call = launchingCallOf(shell, launching);
      const command = call === undefined ? null : shellCommandOf(call.payload);
      return command === null
        ? []
        : [
            {
              memberId: run.teamId === null ? null : shell.memberId,
              callId: shell.callId,
              command: quotedCommand(command),
            },
          ];
    });
    if (commands.length === 0) {
      return;
    }
    if (owed === null) {
      await this.tellStoppedCommands(runId, commands, cause, em);
      return;
    }
    await this.runDao.setRestartContinuation(
      runId,
      restartContinuationColumn(
        mergeRestartContinuations(owed, {
          cause: owed.cause,
          held: owed.held,
          turns: [],
          calls: [],
          failedCalls: [],
          monitors: [],
          commands,
        }),
      ),
      em,
    );
  }

  /**
   * Tell each conversation that is not continued which of its background
   * commands a stop ended: a warning row where it reads, and its next turn's
   * note. A team call's commands go to its conversation, read off the call
   * records.
   */
  async tellStoppedCommands(
    runId: string,
    commands: readonly RestartContinuationCommand[],
    cause: InterruptCause,
    em: EntityManager = this.em.fork(),
  ): Promise<void> {
    if (commands.length === 0) {
      return;
    }
    const seed = commands.some((entry) => entry.callId !== null)
      ? readCallSeed(
          (
            await this.itemDao.rowsOfKinds(
              runId,
              CALL_RECORDS.kinds,
              undefined,
              em,
            )
          ).filter((row) => CALL_RECORDS.keep?.(row) ?? true),
        ).records
      : [];
    const groups = new Map<
      string,
      { memberId: string | null; callId: string | null; commands: string[] }
    >();
    for (const entry of commands) {
      const key =
        entry.memberId === null
          ? runId
          : entry.callId === null
            ? nodeSessionKey(runId, entry.memberId)
            : callSessionKey(
                runId,
                callConversation(seed, entry.callId)?.conversationId ??
                  entry.callId,
              );
      const group = groups.get(key) ?? {
        memberId: entry.memberId,
        callId: entry.callId,
        commands: [],
      };
      group.commands.push(entry.command);
      groups.set(key, group);
    }
    for (const [key, group] of groups) {
      const note = shutdownStoppedNote(
        interruptCauseClause(cause),
        group.commands,
      );
      const mapped = mapEventToItem({
        type: 'notice',
        message: note.transcript,
        severity: 'warning',
        caption: note.caption,
      });
      if (mapped !== null) {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          mapped.kind,
          mapped.role,
          {
            ...mapped.payload,
            ...(group.callId === null ? {} : { callId: group.callId }),
          },
          group.memberId,
        );
      }
      this.sessions.oweKeyNote(key, note.prompt);
    }
  }

  /**
   * Hand an off-turn badge back to the status it took over.
   *
   * A RESTORE, not an ending, and the flag says so: announced as an ordinary
   * settle it is a second non-terminal→terminal crossing for a turn that ended
   * minutes ago, which the client reads as a fresh ending and notifies about.
   *
   * Re-reads rather than trusting the caller: every caller reaches this after an
   * `await`, and only a run still wearing the `running` the off-turn stretch
   * put there is theirs to change back.
   */
  private async restoreOffTurnBadge(
    runId: string,
    restoreTo: RunStatus,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    // Asked again after the read: a send can claim the run inside it, and a
    // flagged settle announced then would end that new turn in every window.
    if (run?.status !== 'running' || this.registry.has(runId)) {
      return;
    }
    await this.setRunStatus(em, runId, restoreTo, {
      restored: true,
      noTerminalItem: true,
    });
  }

  /** Drop a run's delegate lease — whoever takes the badge over owns it now. */
  private clearDelegateLease(runId: string): void {
    const held = this.delegateLeases.get(runId);
    if (held) {
      clearTimeout(held.timer);
      this.delegateLeases.delete(runId);
    }
    // A lease that has not landed yet is taken over too: the claim is dropped
    // here and its holder compares identity after its read.
    this.leaseClaims.delete(runId);
  }

  /**
   * Note that the CLI has told us a delegate started or finished.
   *
   * Called from BOTH event handlers, because which of them a bracket lands in
   * is the CLI's timing rather than a fact about the delegate: a turn held open
   * for its delegates sees every close in-turn, while one that settled first
   * sees them off-turn. Recording only the off-turn half would leave every
   * delegate that finished inside its own turn looking un-bracketed to
   * {@link leaseOnDelegateRow}, so its tail would take a lease.
   *
   * A null `backgroundOpen` says nothing either way — the announcement carrying
   * a delegate's label or duration must not be read as a lifecycle claim.
   */
  private recordDelegateBracket(runId: string, event: AgentEvent): void {
    if (event.type !== 'subagent_info' || event.backgroundOpen === null) {
      return;
    }
    // The badge count first — `BackgroundWorkCounts` announces, and a close
    // only when it actually retired one (claude reports an ending twice).
    this.backgroundWork.record(runId, event);
    if (event.backgroundOpen) {
      this.closedDelegates.get(runId)?.delete(event.id);
      return;
    }
    const closed = this.closedDelegates.get(runId);
    if (closed) {
      closed.add(event.id);
      return;
    }
    this.closedDelegates.set(runId, new Set([event.id]));
  }

  /**
   * Track the DETACHED commands this run still has out — see
   * {@link BackgroundWorkCounts}.
   *
   * Read off the two ANNOUNCEMENTS `spawn-cli` makes about a detached command,
   * `shell_open` and `shell_info`, never off the `background_work` bracket they
   * are derived from: that bracket is turn plumbing and is deliberately not
   * forwarded to the owner, so a recorder written against it would watch every
   * command end and never see one begin. The delegate/shell split is already
   * made at the announce, so nothing here asks what `unit` a bracket named.
   *
   * Called ABOVE the row gate in both event handlers, because `shell_open`
   * yields no row — the launch is in the transcript as the tool call that made
   * it. Both handlers, on {@link recordDelegateBracket}'s own reasoning: a
   * command backgrounded inside a turn that then settles reports its end
   * off-turn, while one whose whole life fits inside its turn reports it
   * in-turn. Recording one half only leaves the count latched on for the life of
   * the session, which is the phantom-shell defect from a new direction.
   */
  private recordShellBracket(runId: string, event: AgentEvent): void {
    // Shell brackets ONLY: the call sites pair this with
    // `recordDelegateBracket`, which records the delegate half.
    if (event.type === 'shell_open' || event.type === 'shell_info') {
      this.backgroundWork.record(runId, event);
    }
  }

  /**
   * A detached command the USER stopped is out of the live count too —
   * `ChatShellsService.kill`'s half of the close.
   *
   * The count is kept off the CLI's OWN brackets, and a kill reaches none of
   * them: the launch was answered the moment the command was accepted and the
   * process is dead by the time this is called, so no `shell_info` event is
   * ever coming for it. Without this the badge reads `working · waiting on
   * background work` for the rest of the session over a command the user just
   * stopped — the same defect the announce below exists to prevent, arriving by
   * a road the CLI does not travel.
   *
   * A shell whose open recorded no work id is a NO-OP here rather than a guess:
   * the map is keyed by that id, so there is nothing to remove, and the row is
   * off the list either way — that count comes back down when the run's live
   * state is dropped. Same for a run this daemon holds no live state for at all
   * (the case a kill is most often pressed in: a command left over from a
   * conversation whose CLI is long gone), where the count is already zero and
   * announcing again would say nothing new.
   */
  noteShellClosed(
    runId: string,
    workId: string | null,
    memberId: string | null = null,
  ): void {
    this.backgroundWork.noteShellClosed(runId, workId, memberId);
    if (workId !== null) {
      this.commandEndWakes?.stoppedByUser(
        memberId === null
          ? chatWakeOwner(runId)
          : memberWakeOwner(runId, memberId),
        workId,
      );
    }
  }

  /**
   * Carry on from a failed turn — in ONE of two ways, decided by the CLI.
   *
   * What the user pressed is Retry on an error row: the conversation is intact
   * and the work is not.
   *
   * It RE-SENDS the message the interrupted turn was answering, on every CLI.
   * That is a real second send and is written as one: the message is persisted
   * again as the user's row, so the transcript shows what was asked twice
   * rather than implying the agent replied to nothing. Until this path existed
   * the button was drawn on every claude error row and could only ever refuse
   * ("retry doesnt work") — and on cursor it only REOPENED the conversation,
   * asking the agent nothing, so the chat sat idle under "Reopened this
   * conversation … nothing was sent again" (REPORTED as "ретрай: когда я на
   * него нажимаю, он не работает").
   *
   * The reopen survives for the one case it is right for: a conversation with
   * no message to send again, on a CLI that can reopen one WITHOUT a prompt (an
   * ACP `session/load` with the prompt branched away). The agent is asked
   * nothing there, and the transcript row the turn writes is the only evidence
   * the recovery happened. A CLI that cannot is refused instead.
   *
   * A chat whose agent has answered needs a session id to carry on FROM: the
   * resume-only turn would open a fresh session and settle at once (a success
   * reported for a recovery that did not happen), and the re-send would start a
   * brand-new conversation with the old message in it, losing every earlier
   * turn the reader can still see above the button. Before the first answer, or
   * with a compaction's summary still owed, a new session loses nothing.
   *
   * The kept session is CLOSED first, and that is what keeps a turn that merely
   * reloads an already-live session out of reach: a failure the agent reports
   * about ITSELF settles the turn while its process lives on
   * (`AcpAgentFailureProtocol`), and reloading a session that never went away
   * would report a recovery that recovered nothing.
   */
  async retry(
    runId: string,
    seq: number | null = null,
  ): Promise<{ retried: boolean }> {
    return this.carryOn(runId, seq, null);
  }

  /**
   * The user's press on a row whose CLI refused the chat's folder: the refused
   * turn is started once more, its CLI told to trust that one folder. Refused
   * once the chat has moved past that row, so a press never repeats.
   */
  async trustFolder(runId: string, seq: number): Promise<{ retried: boolean }> {
    const em = this.em.fork();
    assertChatRun(await this.runDao.getById(runId, em), runId);
    const trusted = await refusedFolderAt(this.itemDao, runId, seq, em);
    return this.carryOn(runId, seq, trusted.folder);
  }

  /** What the failed turn was sent, or null when nothing of it is held. */
  private async retriedMessage(
    runId: string,
    failed: FailedTurn,
    em: EntityManager,
  ): Promise<
    (SentWords & { images: SendMessageImage[]; hostRow?: HostRowWire }) | null
  > {
    const added = resendContent(this.attachments, runId, failed.asked);
    if (failed.hostSeq === null) {
      return added;
    }
    const prompt = this.hostPrompts.get(`${runId}:${failed.hostSeq}`);
    if (prompt === undefined) {
      return null;
    }
    const startGroups = startGroupsOf(
      await this.itemDao.rowAtSeq(runId, failed.hostSeq, em),
    );
    return {
      text: [prompt, ...(added?.text ? [added.text] : [])].join('\n\n'),
      images: added?.images ?? [],
      hostRow: {
        severity: 'info',
        message: 'Running the failed turn again.',
        woke: true,
        ...(startGroups.length === 0 ? {} : { startGroups }),
      },
    };
  }

  private holdHostPrompt(runId: string, seq: number, prompt: string): void {
    this.hostPrompts.set(`${runId}:${seq}`, prompt);
    if (this.hostPrompts.size > HELD_HOST_PROMPTS) {
      this.hostPrompts.delete(this.hostPrompts.keys().next().value!);
    }
  }

  private async carryOn(
    runId: string,
    seq: number | null,
    trustedFolder: string | null,
  ): Promise<{ retried: boolean }> {
    const trust = trustedFolder === null ? {} : { trustedFolder };
    const em = this.em.fork();
    const run = assertChatRun(await this.runDao.getById(runId, em), runId);
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        'this chat is archived — unarchive it before retrying',
      );
    }
    // Before the close below, which would end a process this profile never
    // started.
    this.profiles?.assertOwns(run);
    const node = await this.nodeStateDao.getByRunNode(
      runId,
      SINGLE_AGENT_NODE,
      em,
    );
    // BEFORE the close below, which is destructive and unconditional: it
    // terminates the process group, taking the live turn's CLI, its MCP
    // servers and every delegate still out with it. `sendMessage`'s own busy
    // check is downstream of that, so refusing there would refuse having
    // already destroyed the work — and an error row is durable, so Retry stays
    // pressable on an old row while a later turn runs.
    if (this.registry.has(runId)) {
      throw new ConflictException(
        'RUN_BUSY',
        'this chat is still working — retry is for a turn that has already failed',
      );
    }
    // A run with no agent named cannot be carried on either way, and
    // `sendMessage` would refuse it a moment later as RUN_NOT_CONFIGURED — but
    // only after the close below had already fired.
    if (!run.agentKind) {
      throw new BadRequestException(
        'RUN_NOT_CONFIGURED',
        'run is missing an agent',
      );
    }
    if (
      !node?.agentSessionId &&
      trustedFolder === null &&
      !run.pendingContext &&
      (await this.itemDao.agentWorkedAfter(runId, null, -1, em))
    ) {
      throw noSessionToCarryOn();
    }
    // What a retry SENDS. Read BEFORE the close below, so a transcript this
    // cannot answer for costs the user nothing: closing first would take the
    // session down and then refuse, leaving the chat worse off than the failed
    // turn did.
    const failed = await failedTurn(this.itemDao, runId, seq, em);
    if (failed !== null) {
      assertNothingWithheld(failed.asked);
    }
    const retryOf = failed === null ? {} : { retryOf: failed.errorSeq };
    const resend =
      failed === null ? null : await this.retriedMessage(runId, failed, em);
    if (resend !== null) {
      this.sessions.close(runId, 'its turn was retried');
      await this.sendMessage(runId, resend.text, resend.images, {
        ...trust,
        ...retryOf,
        ownTurn: true,
        byPerson: true,
        ...(resend.hostRow === undefined ? {} : { hostRow: resend.hostRow }),
        retriedOpener: failed?.hostSeq ?? failed?.asked[0]?.seq,
        storedText: resend.storedText,
        typedAt: retypedAt(
          failed?.asked ?? [],
          readAgentStarts(run.agentStarts).spent,
        ),
        byGeniro: failed?.asked.some(isGeniroWritten),
      });
      return { retried: true };
    }
    if (!node?.agentSessionId) {
      throw noSessionToCarryOn();
    }
    // Nothing to send again. A per-CLI fact decides the rest, not a branch on
    // the agent's name: an adapter that cannot honour a resume-only turn would
    // otherwise run this one as an ordinary turn and spend a real, billed
    // request on the EMPTY prompt it composes.
    const cannotReopen = this.adapterFor(run.agentKind).getConfig()
      .resumeOnlyUnavailableReason;
    if (cannotReopen !== null) {
      throw new ConflictException(
        'RUN_NOT_RESUMABLE',
        failed === null || failed.hostSeq === null
          ? 'there is no message to send again — write your next one and the agent continues from where it left off'
          : 'Geniro started that turn itself and no longer holds what it sent — write your next message and the agent continues from where it left off',
      );
    }
    this.sessions.close(runId, 'its turn was retried');
    await this.sendMessage(runId, '', [], {
      resumeOnly: true,
      byPerson: true,
      ...retryOf,
      ...trust,
    });
    return { retried: true };
  }

  /**
   * Persist the opening row, then start a turn whose streamed events are each
   * persisted-then-emitted. Returns that row immediately; the agent's reply
   * streams over the bus → WS while this method has already resolved.
   *
   * `resumeOnly` makes it the RETRY turn instead: no prompt is composed or
   * sent, and the opening row is a `system` note rather than the user's
   * message. One method rather than two, because everything after that row —
   * the claim, the seq allocation, the spawn, the event chain, the delegate
   * leases, every settle path — is identical, and a second copy of it is how
   * the two would come to disagree about what ending a turn means.
   */
  async sendMessage(
    runId: string,
    text: string,
    images: SendMessageImage[] = [],
    options: {
      resumeOnly?: boolean;
      clientMessageId?: string;
      /**
       * The recommendations this message applies — persisted on the message
       * row as `payload.apply`, the durable record `save_team_change`
       * checks a write against. Refused while a turn runs.
       */
      apply?: RecommendationApply | SystemRecommendationApply;
      /**
       * Start a turn of its own or be refused `RUN_BUSY` — never be delivered
       * into a running one. An owned card's verdict, which must reach the
       * agent between turns.
       */
      ownTurn?: boolean;
      /**
       * A Send-now press: `ask` refuses a message that would cancel running
       * sub-agents with a question for the user, `cancel` is their answer.
       */
      backgroundWork?: FollowUpBackgroundWork;
      /**
       * The queue's own send, which nobody pressed: refused while a card waits
       * for the user, so it never retires a question they have not seen.
       */
      waitForAnswer?: boolean;
      /**
       * The pictures of an answer already given: refused rather than started as
       * a turn of its own while another question stands, which that turn would
       * retire. A running turn takes them, since joining one retires nothing.
       */
      sparesQuestion?: boolean;
      /** Sent by the auto-compaction rule rather than typed by the user. */
      autoCompaction?: boolean;
      pressTrace?: PressTrace;
      /** Written from the manager's chat or the Inbox: its answer is shown there too. */
      fromManager?: boolean;
      /**
       * The turn is geniro's, not the user's: `text` is still the prompt, but
       * the opening row is this `system` payload rather than a user message —
       * a monitor's output starting a turn must not read as something the user
       * typed.
       */
      hostRow?: HostRowWire;
      /** Told once `hostRow` is written — a send can still fail after it. */
      onHostRowWritten?: () => void;
      /**
       * Join the running turn or start nothing: `text` goes in as a follow-up
       * under `deliveryId`, its row is `hostRow`, and the user's activity is
       * not touched. With no turn running it is refused `RUN_NOT_RUNNING`; a
       * turn on its way out stays `RUN_BUSY`.
       */
      joinOnly?: boolean;
      deliveryId?: string;
      /** What the user's row keeps when it must not hold `text` itself (a card's hidden field). */
      storedText?: string;
      /** A press on a card with a hidden field, which is never sent again. */
      withheld?: boolean;
      /** The review this message sends, kept on the user's row for its transcript card. */
      review?: ReviewPayload;
      /** The deferred card this message answers, kept on the user's row: the card shows the answer. */
      answersCard?: string;
      /** Every card this message answers, kept on the user's row: what a "not sent" answer left by a stop is known by ({@link untakenMessage}). */
      cardIds?: readonly string[];
      /** {@link AgentTurnInput.messageId} of a message a host turn gives again; else the row this writes. */
      messageId?: string;
      /** {@link AgentTurnInput.trustedFolder}, for the turn this starts. */
      trustedFolder?: string;
      /** The error row a retry answers, stamped on its opening row so it runs once. */
      retryOf?: number;
      /** The seq of the row that opened the turn a retry runs again. */
      retriedOpener?: number;
      /** The turn this gives once more, which waited for a terminal as the daemon stopped. */
      terminalWait?: TerminalWait;
    } & SendExtras = {},
  ): Promise<ItemWire> {
    const em = this.em.fork();
    const run = assertChatRun(await this.runDao.getById(runId, em), runId);
    // `MessageSendService` acknowledges only a user row, and a joined row is a
    // system row.
    if (options.joinOnly === true && options.clientMessageId !== undefined) {
      throw new BadRequestException(
        'JOIN_WITH_CLIENT_ID',
        'a joined message carries no client message id',
      );
    }
    // An ARCHIVED chat is inert: shelving one cancels the turn it had, and
    // without this the very next message would start another on a row the desk
    // never shows — the thing archiving a running chat exists to prevent,
    // reached one step later. Unarchiving is the way back.
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        'this chat is archived — unarchive it to send a message',
      );
    }
    this.profiles?.assertOwns(run);
    if (options.hostRow === undefined) {
      this.commandEndWakes?.userSpoke(runId);
    }
    if (options.byPerson !== undefined) {
      await this.runDao.noteAttended(run, options.byPerson, em);
    }
    return this.messageSends.send(
      runId,
      { text, storedText: options.storedText },
      options.clientMessageId,
      ({ said }) => {
        const held = Promise.withResolvers<ItemWire>();
        let answered = false;
        const sent = this.sendMessageOnce(em, run, said.text, images, {
          ...options,
          onHeld: (opening) => {
            answered = true;
            held.resolve(opening);
          },
          storedText: said.storedText,
          ...(options.byPerson === true
            ? {
                beforeHandOff: () => {
                  options.beforeHandOff?.();
                  void this.pullRequestNews?.personActed(runId);
                },
              }
            : {}),
        });
        // Its sender has its answer by then, so only the thread can say this.
        sent.catch((err: unknown) =>
          answered ? this.noteHeldTurnFailed(runId, err) : undefined,
        );
        return Promise.race([sent, held.promise]);
      },
      options.pressTrace,
      options.resends,
      options.fromManager,
    );
  }

  /**
   * What a builder chat's turn reads of its team's history: its newest
   * runs, each at its snapshot as the turn begins, so the turn reads the same
   * rows throughout. Null when the team has no run yet, or the read failed
   * — the turn then goes on without the run tools.
   */
  private async builderAnalysisTurn(
    runId: string,
    slug: string,
  ): Promise<AnalysisTurn | null> {
    try {
      const runs = await teamRunSnapshots(
        { em: this.em, runDao: this.runDao, itemDao: this.itemDao },
        slug,
        BUILDER_CHAT_ANALYSED_RUNS,
        null,
      );
      return teamAnalysisTurn(runId, slug, runs);
    } catch (err) {
      this.logger.warn(
        `builder chat ${runId} goes without the runs of ${slug}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /** A turn that waited for a terminal to be closed, and then could not start. */
  private async noteHeldTurnFailed(runId: string, err: unknown): Promise<void> {
    const message = err instanceof Error ? err.message : String(err);
    try {
      if ((await this.goneWhileStarting(runId)) !== null) {
        return;
      }
      const em = this.em.fork();
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'error',
        null,
        { message },
      );
      await this.setRunStatus(em, runId, 'failed');
    } catch (writeErr) {
      this.logger.error(
        `run ${runId} could not say its held turn failed (${message}): ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`,
      );
    }
  }

  private async sendMessageOnce(
    em: EntityManager,
    run: Run,
    text: string,
    images: SendMessageImage[],
    options: {
      resumeOnly?: boolean;
      apply?: RecommendationApply | SystemRecommendationApply;
      ownTurn?: boolean;
      backgroundWork?: FollowUpBackgroundWork;
      waitForAnswer?: boolean;
      sparesQuestion?: boolean;
      autoCompaction?: boolean;
      hostRow?: HostRowWire;
      onHostRowWritten?: () => void;
      joinOnly?: boolean;
      deliveryId?: string;
      storedText?: string;
      withheld?: boolean;
      review?: ReviewPayload;
      answersCard?: string;
      cardIds?: readonly string[];
      messageId?: string;
      trustedFolder?: string;
      retryOf?: number;
      retriedOpener?: number;
      terminalWait?: TerminalWait;
      /** Called with the opening row once the turn waits for a terminal: its sender is answered now, not when that is closed. */
      onHeld: (opening: ItemWire) => void;
    } & SendExtras,
  ): Promise<ItemWire> {
    const runId = run.id;
    const signInHold =
      options.waitForAnswer === true &&
      run.agentKind !== null &&
      !this.registry.has(runId)
        ? await this.signIns?.holdOf(run.agentKind, run.configDir ?? null)
        : null;
    await this.lastEndingWritten(runId);
    if (
      options.waitForAnswer === true &&
      (this.awaitsCardAnswer(runId) ||
        this.approvals.awaitingFor(runId, isStandingCard) === 'question')
    ) {
      throw awaitsAnswer();
    }
    if (
      options.sparesQuestion === true &&
      !this.registry.has(runId) &&
      this.awaitsCardAnswer(runId)
    ) {
      throw awaitsAnswer();
    }
    if (signInHold && run.agentKind !== null && !this.registry.has(runId)) {
      throw awaitsSignIn(
        signInHold,
        this.adapterFor(run.agentKind).getConfig().identity.displayName,
      );
    }
    if (!run.cwd || !run.agentKind) {
      throw new BadRequestException(
        'RUN_NOT_CONFIGURED',
        'run is missing a working directory or agent',
      );
    }
    // Resolved BEFORE the claim, because the busy branch below needs it and
    // the claim must stay the first thing that can be raced. A pure lookup
    // against this CLI's own static list — no probe, no await.
    const geniroCommand = this.adapterFor(run.agentKind).geniroCommandFor(text);
    refuseWithheldCommand(text, [this.adapterFor(run.agentKind)]);
    // Nor is a message handed to — or started behind — a geniro compaction. On
    // a CLI whose compaction replaces the session, a follow-up interrupts the
    // summary prompt and the reply to it is what gets committed as the summary;
    // and that compaction is not over when its turn ends — its finalizer still
    // commits the summary and retires the process, so a turn started in that
    // window would resume the replaced session and be missing from the summary.
    // Synchronous, so it cannot open a window ahead of the claim below.
    if (this.compactingRuns.has(runId)) {
      throw runBusy('the agent is compacting its conversation');
    }
    if (options.waitForAnswer === true && this.hasReplyToSend(runId)) {
      throw runBusy('your answer goes to the agent first');
    }
    // Reserve the run synchronously BEFORE any further await — this closes the
    // check-then-act window where two concurrent messages would both pass the
    // busy check, share one `maxSeq` base, allocate colliding seq values (the
    // renderer then de-dupes by seq and silently drops one), and spawn two CLIs.
    if (!this.registry.tryClaim(runId)) {
      if (this.terminals?.waits(runId)) {
        throw waitsForTerminal();
      }
      // A geniro command is never handed to a running turn. Delivery there
      // writes the message into the CLI's own conversation, where `/compact`
      // is either the wrong CLI's word or a rewrite that never happens — and
      // on a CLI whose compaction geniro performs, the turn that would carry
      // it out is the very turn already in flight.
      //
      // This refusal is what the renderer QUEUES on, and that is the whole of
      // its job here: the composer used to pre-empt it with a refusal of its
      // own ("wait for this turn to finish"), so the command never went
      // anywhere at all. Reported as "Компакт должно вставаться в очередь, как
      // и до этого. Это должно работать." The message now waits in the strip
      // and the drain re-sends it when the turn ends — which is also the first
      // moment it can compact what that turn just said.
      if (geniroCommand) {
        throw commandNeedsIdle(geniroCommand.name);
      }
      // A turn holds the run. That used to be the end of it — the message went
      // back as RUN_BUSY and sat in the renderer's queue until the CLI process
      // exited, so "send this next" meant "after everything currently running
      // finishes", which can be minutes. The CLI itself does not work that way:
      // its stream-json stdin is a conversation, and a follow-up written into a
      // running turn is picked up at the next tool boundary. So try that first,
      // and fall back to the queue only when this CLI has no such channel (ACP)
      // or the turn is already on its way out.
      if (options.resumeOnly === true) {
        // A retry has nothing to recover on a run that is WORKING: the
        // conversation is live rather than lost. Falling through would deliver
        // this turn's empty text as a follow-up — writing a blank user message
        // into the transcript, and on ACP sending a second `session/prompt`,
        // which CANCELS the turn in flight. The press would then destroy the
        // work it was meant to rescue, while sending the very frame this route
        // exists not to send.
        throw new ConflictException(
          'RUN_BUSY',
          'this chat is still working — retry is for a turn that has already failed',
        );
      }
      if (options.apply !== undefined) {
        // An Apply starts its own turn: delivered into a running one, the
        // agent would take the selection mid-thought, and the analysis it is
        // still writing could post a second card the selection never saw.
        throw new ConflictException(
          'RUN_BUSY',
          'the analysis is still working — apply once it has finished',
        );
      }
      if (options.ownTurn === true) {
        throw new ConflictException('RUN_BUSY', 'a turn is running');
      }
      if (
        options.waitForAnswer === true &&
        this.answerTurns.has(runId) &&
        !this.heldRuns.has(runId)
      ) {
        throw runBusy('the agent is working on your answer');
      }
      if (options.joinOnly === true && options.hostRow !== undefined) {
        return await this.deliverIntoRunningTurn(
          runId,
          text,
          images,
          undefined,
          {
            row: options.hostRow,
            deliveryId: options.deliveryId ?? randomUUID(),
          },
        );
      }
      return await this.deliverIntoRunningTurn(
        runId,
        text,
        images,
        options.backgroundWork,
        undefined,
        options.storedText,
        options,
      );
    }
    if (options.joinOnly === true) {
      this.registry.release(runId);
      throw new ConflictException('RUN_NOT_RUNNING', 'no turn is running');
    }
    // It may have started agents since its row was read, and leads them now.
    const claimed = await this.runDao.getById(runId, this.em.fork());
    if (claimed === null || claimed.teamId !== null) {
      this.registry.release(runId);
      assertChatRun(claimed, runId);
    }
    // The claim is ours, so a turn is about to start — and a turn supersedes a
    // standing question card. AFTER the claim rather than before it: the check
    // above must stay the first thing that can be raced, and this is an await.
    // It is a no-op on the commonest path by construction (nothing standing,
    // nothing swept) and, on the answer's own turn, has already been cleared by
    // `deliverDeferredAnswer` before it called in here.
    if (options.cardIds === undefined) {
      this.answerTurns.delete(runId);
      await this.retireDeferredQuestions(runId);
    } else {
      this.answerTurns.add(runId);
    }
    if (this.hasStandingCard(runId)) {
      this.announceAwaiting(runId);
    }
    /**
     * Take geniro's own host channels down, whatever ends the turn.
     *
     * Declared out here, ahead of the try, because the failure path that needs
     * it most is the CATCH below: `startTurn` can throw synchronously, and a
     * registration made inside the try would then have nothing left able to
     * remove it — leaving the tools listed on the run's own MCP endpoint with
     * no turn behind them. Reassigned once the registrations exist.
     */
    let disposeHostTools = (): void => {};
    let dropKeptOnFailedStart = (): void => {};
    const compactionToken = Symbol(runId);
    if (geniroCommand) {
      this.compactingRuns.set(runId, compactionToken);
    }
    const releaseCompaction = (): void => {
      if (this.compactingRuns.get(runId) === compactionToken) {
        this.compactingRuns.delete(runId);
      }
    };
    const endFailedStart = (stopped = false): void => {
      this.startStops.delete(runId);
      this.terminals?.ended(runId, runId);
      // A Stop pressed while this turn was only CLAIMED has no terminal event
      // left to consume it; dropped here, before the claim is, so it cannot be
      // mistaken for a Stop of the next turn.
      this.stopsRequested.delete(runId);
      this.registry.release(runId);
      // The status write before this ran while the claim still held, so a
      // standing card was left uncounted; nothing runs now.
      if (this.hasStandingCard(runId)) {
        this.announceAwaiting(runId);
      }
      releaseCompaction();
      this.releaseHeldReplies(runId, stopped);
      this.notifyTurnSettled(runId);
    };
    // Whether any window shows this run working — already `running` from an
    // off-turn stretch when the send claimed it, or announced so below. Only
    // then does a failure owe the windows a settle that ends that state.
    let shownWorking = run.status === 'running';
    const statusBefore = run.status;
    let wroteRunning = false;
    let openingWire: ItemWire | null = null;
    /** The user's message a turn that waits for a terminal opens with, by its row's id. */
    let heldMessageId: string | null = null;
    let waitedForTerminal = false;
    let carriedContext: string | null = null;
    const startStop = new AbortController();
    this.startStops.set(runId, startStop);
    try {
      const cwd =
        this.turnFolders === undefined
          ? resolveValidCwd(run.cwd)
          : await this.turnFolders.folderFor(runId, run.cwd);
      const agentKind = run.agentKind;

      // Before the settings re-read below, so the turn reads the brief it wrote.
      if (run.editsTeamSlug !== null) {
        await this.rebriefTeamChat(
          runId,
          run.editsTeamSlug,
          cwd,
          run.editsProjectId,
        );
      } else if (isProjectChat(run)) {
        await this.rebriefProjectChat(runId, run.editsProjectId, cwd);
      } else if (isCommandCenterChat(run)) {
        await this.rebriefCommandCenter(runId);
      }

      // Re-read the committed settings from a FRESH fork now that the claim is
      // held: a settings PATCH that flushed to its own fork between the getById
      // above and the claim never mutated `run`, so its ACKed values would
      // otherwise be ignored. The claim now 409s any later PATCH, and
      // updateSettings reverts a PATCH that raced the claim, so this read
      // reflects exactly the acknowledged settings. Read as one row, not field
      // by field: `committed.model ?? run.model` would resurrect the old model
      // for a PATCH that deliberately cleared it back to the CLI default.
      this.partials.resumeWindow(runId, SINGLE_AGENT_NODE);
      const settings =
        (await this.runDao.getById(runId, this.em.fork())) ?? run;
      // Every chat row is created with a mode; the column is nullable only for
      // team runs. Never let a null ride through as `undefined`: a turn
      // with no permission flag inherits the CLI's own default, which for
      // claude (2.1.227) is now `auto` — approving every tool call unattended.
      // `ask` is the answer because "the user never chose a posture" and "do
      // not act unattended" are the same statement.
      const approvalDefault: ChatApprovalMode = 'ask';
      let approvalMode: ChatApprovalMode = settings.approval ?? approvalDefault;
      this.runPosture.set(runId, approvalMode);
      /**
       * Whether the daemon answers this tool's permission itself, without a
       * card — the stand-in for `--dangerously-skip-permissions`.
       *
       * ONE predicate, read by both seams that need it: the in-turn
       * `approval_request` branch, and the between-turn policy handed to the
       * session. They must never diverge — a request judged one way inside the
       * turn and the other way a second after it settled is precisely the
       * inconsistency this change exists to remove.
       *
       * The POSTURE it reads differs by seam, and deliberately: in-turn takes
       * the turn's own `approvalMode` (which `liveApproval` rewrites on a
       * mid-turn chip change), while between turns there is no turn to have a
       * mode, so it reads the run's. Passing the turn's copy there is what let
       * a chip moved to `ask` after a turn ended go on auto-approving.
       */
      /**
       * The one name the run's own MCP server is published under, and so the
       * name every host tool is matched against. Computed here rather than read
       * off the endpoint built below, because the permission gate needs it and
       * the endpoint does not exist at that point.
       *
       * Every host tool goes to every chat, the question tool included: a CLI
       * whose model has a question tool of its own (claude's AskUserQuestion)
       * still has no way to put a published page on its card, and
       * `ask_user_question`'s `artifacts` is that way.
       */
      const hostServerName = HOST_MCP_SERVER_NAME;
      const autoApproves = (
        toolName: string,
        mode: ChatApprovalMode | undefined,
        input: unknown,
      ): boolean =>
        isHostQuestionCall(hostServerName, toolName) ||
        // A gateway call the user allowed for the rest of this chat.
        (this.mcpGrants?.allows(runId, toolName, input) ?? false) ||
        isHostAboutCallsCall(hostServerName, toolName) ||
        // A step writes one line into this run's own history: `isHostMilestoneCall`.
        isHostMilestoneCall(hostServerName, toolName) ||
        // The run's own outcome, goals and team notes: `isHostRunRecordCall`.
        isHostRunRecordCall(hostServerName, toolName) ||
        // Called only on the user's own words; the link service refuses what
        // this chat's mode may not do: `isHostTaskLinkCall`.
        isHostTaskLinkCall(hostServerName, toolName) ||
        isHostEpicCall(hostServerName, toolName) ||
        isHostChartCall(hostServerName, toolName) ||
        // Running a script decides nothing: each Geniro call it makes is held
        // to this same rule on its own (`CodeModeService`).
        isHostExecuteCall(hostServerName, toolName) ||
        (isHostGalleryCall(hostServerName, toolName) &&
          !hostGalleryDownloads(input)) ||
        (isHostUiCall(hostServerName, toolName) && !hostUiDownloads(input)) ||
        // The artifact tool, on the render family's reading. It looks like the
        // one that should be gated — the agent is handing over a page of its
        // own code — and it is the one that least needs to be: the document
        // reaches a sandboxed frame in an opaque origin, never the user's disk,
        // and its CSP opens no channel of its own. Its one way out is a
        // library request to the fixed CDNs, whose URL a page could fill with
        // data it holds — a residual risk accepted by decision, see
        // `isHostArtifactCall`, which also says why an encrypted share
        // (`share: true`) needs no card either.
        isHostArtifactCall(hostServerName, toolName) ||
        isHostArtifactAnswersCall(hostServerName, toolName) ||
        isHostAnswerReviewCommentCall(hostServerName, toolName) ||
        // The notify tool, on the render family's reading: a banner the agent
        // asks for is not something a permission card meaningfully guards.
        isHostNotifyCall(hostServerName, toolName) ||
        isHostProjectInstructionsCall(hostServerName, toolName) ||
        // `save_plugin` on the same reading: the call writes nothing, and its
        // card showing the command is the gate.
        isHostPluginCall(hostServerName, toolName) ||
        // The resource tools on the same reading: each write's card is the gate.
        isHostResourceCall(hostServerName, toolName) ||
        // Reading Geniro's MCP list and checking an approved server, whose
        // writes are those resource cards.
        isHostMcpServersCall(hostServerName, toolName) ||
        // The plan tool, on the same reading and one step further from the
        // disk: proposing a plan does not even offer to change a file. Its card
        // is the gate; a permission card in front of it would ask the user to
        // approve the asking.
        isHostPlanCall(hostServerName, toolName) ||
        isHostMetricsCall(hostServerName, toolName) ||
        isHostComparisonCall(hostServerName, toolName) ||
        // The action tools: a published button does nothing until the user
        // presses it, so the press is the gate — see `isHostActionCall`.
        isHostActionCall(hostServerName, toolName) ||
        // A team proposal only raises its card — the file is written behind
        // that card's Approve, never by the call. An ordinary chat's
        // `read_teams` is NOT here, nor below: like the history tools, a read of
        // the user's data outside this chat is the user's to allow.
        isHostTeamProposalCall(hostServerName, toolName) ||
        // The schedule tools, on the same reading: the proposal's card is the
        // gate, and the list is the user's own schedules.
        isHostScheduleCall(hostServerName, toolName) ||
        // A builder chat's own read and check — see
        // `isHostBuilderTeamCall`.
        (run.editsTeamSlug !== null &&
          isHostBuilderTeamCall(hostServerName, toolName)) ||
        ((isProjectChat(run) || isAnalysisRun(run)) &&
          isHostLibraryReadCall(hostServerName, toolName)) ||
        // The manager's own tools, and a project chat's: the user delegated
        // messaging their threads by opening the chat (user decision), each
        // send is a row on both transcripts, and `start_thread`'s Start card is
        // the one approval of a start. Never `message_thread`, in any chat.
        (speaksForUser(run) &&
          isHostCommandCenterCall(hostServerName, toolName)) ||
        // The board tools: a card filed or changed is on the board in front of
        // the user and one click to undo. The writes that would hand an
        // agent's text to unattended work — a card landing in, or edited
        // inside, an armed project's intake column, or a card's approval set
        // to `auto` — are refused by the board itself for any chat not
        // already in `auto` (`TaskBoardToolService.refuseUnattended`), since
        // this gate sees only the tool name. `delete_task` is left out: a
        // deleted card has no undo, so outside `auto` the user decides.
        isHostBoardCall(hostServerName, toolName) ||
        // The analysis chat's own reader and card, installed only on an
        // analysis and scoped to its one source — see `isHostAnalysisReadCall`.
        isHostAnalysisReadCall(hostServerName, toolName) ||
        isHostRecommendationsCall(hostServerName, toolName) ||
        isHostLessonsCall(hostServerName, toolName) ||
        // The shared memory: its limits live in `MemoryService` — see
        // `isHostMemoryCall`.
        isHostMemoryCall(hostServerName, toolName) ||
        // One row the analyses read, capped in `FlagBroker`.
        isHostFlagIssueCall(hostServerName, toolName) ||
        // The knowledge store, on the same terms: `isHostKnowledgeCall`.
        isHostKnowledgeCall(hostServerName, toolName) ||
        // The browser tools, in every mode: calling one is not the decision.
        // The first open of each new host outside `auto` is put to the user on
        // a card of its own (`BrowserBroker`).
        isHostBrowserCall(hostServerName, toolName) ||
        (isUnattendedApproval(mode) &&
          !isUserQuestion(adapter.getConfig().questionToolName, toolName));
      const model = settings.model ?? undefined;
      const effort = settings.effort ?? undefined;
      const contextWindow = settings.contextWindow ?? undefined;
      const modelParameters = readModelParameters(settings.modelParameters);
      // Re-resolved per turn, exactly like `cwd` above: the row holds the
      // canonical path as of creation, and a directory deleted (or a symlink
      // re-pointed) since then would otherwise reach argv, where the CLI
      // SILENTLY ignores it — probe-verified, and the reason
      // `resolveValidConfigDir` exists. Refusing the send is the only thing
      // that can tell the user; running the turn under a directory claude
      // freshly created would fail as "Not logged in" against a profile the
      // user never named.
      const configDir = settings.configDir
        ? resolveValidConfigDir(settings.configDir)
        : undefined;
      const agentCopy = readRunAgentCopy(settings.agentCopy);
      this.assertAllowListHeld(agentKind, agentCopy);
      // The threshold handed to the CLI itself, where it has a control for one
      // — see `turnAutoCompact`. Resolved per turn rather than once per chat,
      // because the window it is a share of is learned from the turn that just
      // settled. After `configDir`: the profile resolves the model.
      const autoCompact = await this.turnAutoCompact(
        settings,
        agentKind,
        model ?? null,
        configDir ?? null,
        contextWindow ?? null,
      );
      // Read off the ROW, not off the app's settings: the value was
      // snapshotted when the chat was created, and re-reading the live setting
      // here is exactly what would respawn this run's CLI process mid-thread
      // (`AgentAdapter.sessionKey` hashes it).
      const customInstructions = settings.customInstructions ?? undefined;
      const replyLanguage = settings.replyLanguage ?? undefined;
      const projectInstructions = settings.projectInstructions ?? undefined;
      const memoryIndex = settings.memoryIndex ?? undefined;
      const knowledgeIndex = settings.knowledgeIndex ?? undefined;
      const nativeMemoryOff = settings.nativeMemoryOff === true;
      // Off the row too; `TaskRunsService` rewrites it before continuing a
      // card's thread, which is the one time it is meant to change.
      const taskInstructions = settings.taskInstructions ?? undefined;
      // Off the row, as `rebriefTeamChat` left it above: rewritten only when
      // the team's brief reads differently now, so an unchanged brief keeps
      // the conversation's CLI process.
      const teamInstructions = settings.teamInstructions ?? undefined;
      // The user's current switches, not the row's: a flip reaches this chat from
      // its next turn and replaces its kept process (`sessionKey`). Only this
      // run's own CLI's slice rides the turn; an id the slice does not carry
      // reads as that option's default.
      const runOptions = readAgentOptions(settings.agentOptions);
      const agentOptions = settings.agentKind
        ? this.agentOptionsLive
          ? this.agentOptionsLive.forTurn(settings.agentKind, runOptions)
          : runOptions[settings.agentKind]
        : undefined;

      // Store the bytes BEFORE persisting the item: the payload records only
      // the attachment rows, so an item written first would reference files
      // that a failed write never created.
      const attachments = images.map((image) =>
        this.attachments.save(runId, image.mediaType, image.data),
      );
      options.beforeHandOff?.();

      // Every write below allocates from the run's ONE allocator rather than
      // from a counter local to this turn. A turn is not the only writer of
      // its run's transcript — a follow-up message handed to it mid-flight
      // (`deliverIntoRunningTurn`) writes a user item on its own request
      // chain — and a local counter cannot see that row, so it reissued the
      // seq the follow-up had just taken. See {@link ItemSeqAllocator}.
      const retryOf =
        options.retryOf === undefined ? {} : { retryOf: options.retryOf };
      const sentWire =
        options.resumeOnly === true
          ? // A retry writes a SYSTEM row where the message would go. It sends
            // no prompt and the agent answers nothing, so this row is the only
            // evidence the recovery happened — without it the press is
            // indistinguishable from a dead button.
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'system',
              null,
              {
                message:
                  'Reopened this conversation. Your next message carries on ' +
                  'from here — nothing was sent again.',
                ...retryOf,
              },
            )
          : options.hostRow !== undefined
            ? await this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                'system',
                null,
                { ...options.hostRow, ...retryOf },
              ).then((wire) => {
                this.holdHostPrompt(runId, wire.seq, text);
                options.onHostRowWritten?.();
                return wire;
              })
            : await this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                'message',
                'user',
                {
                  text: options.storedText ?? text,
                  ...literalMark({ text, storedText: options.storedText }),
                  ...(attachments.length > 0 ? { images: attachments } : {}),
                  ...(options.typedAt === undefined
                    ? {}
                    : { typedAt: options.typedAt }),
                  ...(options.apply === undefined
                    ? {}
                    : { apply: options.apply }),
                  ...(options.review === undefined
                    ? {}
                    : { review: options.review }),
                  ...(options.answersCard === undefined
                    ? {}
                    : { answersCard: options.answersCard }),
                  ...(options.cardIds === undefined
                    ? {}
                    : { cardIds: options.cardIds }),
                  ...(options.byGeniro === true ? { byGeniro: true } : {}),
                  ...withheldMark(options.storedText ?? text, options.withheld),
                  ...retryOf,
                  ...(options.resends === undefined
                    ? {}
                    : { resends: options.resends }),
                },
              );

      openingWire = sentWire;
      const turnMessageId =
        options.messageId ??
        (sentWire.role === 'user' ? sentWire.id : undefined);

      const adapter: AgentAdapter = this.adapterFor(agentKind);
      await adapter.validateModel(model);

      // The mode this turn actually runs under is the ADAPTER's answer, and any
      // degrade is persisted so the user sees it — the same seam the team
      // executor uses for a member, so a fix here cannot miss that path. The
      // probe is awaited only for a mode whose support is empirical, so a turn
      // that never asks for one never pays for it.
      const resolved = adapter.resolveApprovalMode(
        approvalMode,
        // The run's OWN adapter answers for its own binary — its probe is its
        // own, and a probe that cannot run degrades to `unknown` rather than
        // failing the send.
        adapter.getConfig().approval.probedModes.includes(approvalMode)
          ? await adapter.settledApprovalSupport()
          : { supported: {} },
      );
      if (resolved.degradeReason !== null) {
        await this.persist(
          em,
          runId,
          await this.seqs.reserve(runId),
          'system',
          null,
          { message: resolved.degradeReason },
        );
      }
      approvalMode = resolved.mode;

      const threadMessages =
        options.resumeOnly === true ||
        geniroCommand !== null ||
        isSlashCommand(text)
          ? []
          : ((await this.threadInbox?.takeForTurn(runId, em)) ?? []);
      const permissionReminder =
        options.resumeOnly === true ||
        geniroCommand !== null ||
        isSlashCommand(text)
          ? null
          : ((await this.threadInbox?.permissionReminder(
              runId,
              threadMessages,
            )) ?? null);
      const pullRequestNews =
        options.resumeOnly === true ||
        geniroCommand !== null ||
        isSlashCommand(text)
          ? null
          : ((await this.pullRequestNews?.takeForTurn(runId)) ?? null);
      /**
       * What the CLI is actually asked this turn.
       *
       * Three rewrites, in this order. A geniro command REPLACES the text with
       * what its adapter says this CLI needs — the transcript still records the
       * `/compact` the user typed, because the rewrite is what the agent is
       * asked, not what the conversation says was asked. And a run owed a
       * carried summary gets it prepended, once: a geniro compaction drops the
       * agent's session, so without this the next turn opens on an agent that
       * has forgotten the conversation it just summarised. What other threads
       * left waiting follows the text.
       */
      const commandCenterSuffix =
        options.resumeOnly === true ||
        geniroCommand !== null ||
        !speaksForUser(run)
          ? null
          : await this.commandCenterSuffix(runId, {
              openedBy: sentWire.seq,
              retryOf: options.retriedOpener ?? null,
            });
      const promptText =
        commandCenterSuffix === null
          ? text
          : `${text}\n\n${commandCenterSuffix}`;
      const turnPrompt =
        options.resumeOnly === true
          ? // Nothing is composed for a turn that sends no prompt, so a carried
            // summary stays owed to the next real message.
            ''
          : withCarriedContext(
              (carriedContext = await this.runDao.readPendingContext(
                runId,
                em,
              )),
              geniroCommand
                ? geniroCommand.prompt
                : [
                    promptText,
                    ...(threadMessages.length === 0
                      ? []
                      : [threadMessagesPrompt(threadMessages)]),
                    ...(permissionReminder === null
                      ? []
                      : [permissionReminder]),
                    ...(pullRequestNews === null
                      ? []
                      : [pullRequestNews.prompt]),
                  ].join('\n\n'),
            );

      const node = await this.nodeStateDao.getByRunNode(
        runId,
        SINGLE_AGENT_NODE,
        em,
      );
      const storedSessionId = node?.agentSessionId ?? null;
      const resumeSessionId =
        storedSessionId === null || this.sessions.peek(runId) !== null
          ? storedSessionId
          : await reopenableSession(
              { itemDao: this.itemDao, adapter },
              { runId, memberId: null },
              {
                sessionId: storedSessionId,
                configDir: configDir ?? null,
                cwd,
              },
              em,
            );
      const saveSessionId = createSessionIdSaver(
        this.nodeStateDao,
        runId,
        SINGLE_AGENT_NODE,
        resumeSessionId,
        em,
      );
      let sessionAnnounced = resumeSessionId !== null;
      // A real turn takes the run over, so whatever an off-turn continuation
      // was still holding is no longer this method's to settle — including a
      // delegate lease, whose expiry would otherwise fire mid-turn and try to
      // hand a badge back that this turn now owns.
      this.offTurnRuns.delete(runId);
      this.clearDelegateLease(runId);
      // The previous turn's delegates cannot outlive this one's badge, and the
      // set is what would otherwise grow for the life of a long chat.
      this.closedDelegates.delete(runId);
      this.holds.forget(runId);
      // To the CLI this is an ordinary prompt, so it never reports a compaction.
      const turnActivity =
        geniroCommand?.replacesSession === true ? COMPACTING_ACTIVITY : null;
      await this.setRunStatus(em, runId, 'running', { activity: turnActivity });
      shownWorking = true;
      wroteRunning = true;

      let chain: Promise<void> = Promise.resolve();
      let sawTerminal = false;
      /**
       * How this turn ENDED, kept because a geniro compaction may only be
       * committed for a turn that finished.
       *
       * `sawTerminal` alone cannot answer it — a cancelled turn and a failed
       * one both set it — and dropping the agent's session on the strength of a
       * turn the user stopped mid-summary would throw the conversation away in
       * exchange for half a paragraph.
       */
      let settledStatus: RunStatus | null = null;
      /**
       * The last thing the agent SAID this turn — what a settle announcement
       * carries so a client can tell the user what happened rather than merely
       * that something did.
       *
       * Held here rather than read back from the database at the settle: the
       * text is passing through this very handler, and a run's newest `message`
       * row is not reliably the agent's (a queued follow-up drains into the
       * transcript as a user message the moment the turn ends).
       */
      let lastAgentText: string | null = null;
      /**
       * What this turn has PRODUCED, split into the CLI's own compaction and
       * everything else — the two counters behind `RunStatusEvent.housekeeping`.
       *
       * Structural, never a match on the text `/compact`: that string is a
       * thing a user may type as prose, and an AUTOMATIC compaction lands in
       * the middle of a turn doing real work, which must still announce itself.
       * Anything besides the compaction summary — an assistant message, a tool
       * call, a notice of its own — is work and takes the exemption away.
       *
       * TWIN PARSER: `apps/ui/src/renderer/chats/compaction-payload.ts`'s
       * `compactionOnlyTurnEnds` decides the same thing from the persisted
       * items, to drop the redundant `✓ done` row under a compaction. The two
       * readings must agree — a turn the transcript treats as pure
       * housekeeping and the sidebar marks unseen is the app contradicting
       * itself about one turn.
       */
      let compactionRows = 0;
      let workRows = 0;
      const carriedRows =
        geniroCommand?.replacesSession === true
          ? new CarriedCompactionRows()
          : null;
      let carriedCompacted = false;
      const writeCarriedRows = async (completed: boolean): Promise<void> => {
        if (carriedRows === null) {
          return;
        }
        const preTokens =
          this.contexts.read(runId)?.tokens ?? run.contextTokens ?? null;
        for (const row of carriedRows.endingRows(completed, lastAgentText, {
          preTokens,
          trigger: options.autoCompaction === true ? 'auto' : 'manual',
        })) {
          await this.persist(
            em,
            runId,
            await this.seqs.reserve(runId),
            row.kind,
            row.role,
            row.payload,
          );
          if (row.kind === 'system') {
            compactionRows += 1;
            carriedCompacted = true;
          }
        }
      };
      let eventHandlingFailed = false;
      /**
       * The compaction this turn finished, until the row that records it is
       * written — stamped onto the CLI's summary when one follows, else a row
       * of its own ahead of the next one (`CompactionRows`).
       *
       * The two are separate lines on the stream and neither can see the other:
       * the boundary has the numbers and no text, the injected summary has the
       * text and no numbers. Ordering is MEASURED, not assumed — 2.1.228, this
       * daemon's own debug log: the boundary landed at 10:36:13.025 and the
       * summary at 10:36:13.026. Turn-scoped rather than a service field because
       * a compaction belongs to the turn it happened in, and a stale figure must
       * not be able to reach a later turn's summary.
       */
      const compactions = new CompactionRows();
      /**
       * Tool calls this turn has made on the MAIN thread — counted here because
       * no CLI reports a total, and the durable row is what keeps the figure
       * from describing only the transcript a client happens to hold.
       *
       * Per TURN, in this closure, like `compactions` above — so it already
       * starts at zero and the zeroing below is unobservable, verified by
       * mutation: removing it changes no test. It stays because the durable
       * write ADDS, so the day a closure serves two turns an un-zeroed counter
       * would contribute the first turn's tools again on the second settle, and
       * the figure would silently overcount rather than fail.
       */
      let turnToolCalls = 0;
      /**
       * How many units of background work this turn is being HELD for — 0
       * whenever the agent is itself still working.
       *
       * Per TURN, in this closure, like `compactions` above: one turn's
       * hold says nothing about the next.
       *
       * Fed by `turn_held`, which `runCliSession` raises, and NOT by counting
       * `background_work` here. That was the first attempt and it was dead code
       * on the real path: `spawn-cli` consumes those events as turn plumbing
       * and never forwards them, so the tally never moved outside a spec that
       * called this handler directly. It was also the wrong question — a
       * delegate can be running while its parent edits files, and what both
       * consumers need to know is whether the AGENT has stopped.
       *
       * It exists so the run can SAY what it is waiting for. A turn is held
       * open while units are outstanding (`spawn-cli`'s `TurnState.openWork`),
       * which is deliberate — a delegate that reports after the result line
       * would otherwise have its whole output dropped — but the holding was
       * invisible: the row went on showing the last tool name, so a finished
       * answer sat under "running Read" with a climbing timer and no way to
       * tell a live delegate from a dead one. That was the reported "it
       * finished, but it says it's still in process".
       */
      let heldOnBackgroundWork = 0;
      let heldOnUnit: 'command' | undefined;
      /**
       * The MAIN thread's tool calls that have started and not yet returned,
       * `id → { name, label }`, newest last (a `Map` keeps insertion order).
       *
       * A running tool is the most specific thing the run can be said to be
       * doing, so it wins over the background tally: without this a delegate
       * settling mid-`Bash` would rename the row to "waiting on 2 background
       * tasks" while the parent was demonstrably running Bash.
       *
       * A SET of ids rather than the boolean this started as, because a model
       * routinely issues several tool calls in ONE assistant message and their
       * results come back independently. A boolean is taken down by whichever
       * finishes first, so a batch of `Read`+`Edit` stopped naming the Edit the
       * moment the Read returned — the same "the line does not match the work"
       * complaint as the stale phrase, arriving from the other side. Keeping
       * the names is what lets the announce fall back to a tool that IS still
       * running instead of to silence.
       */
      const openMainTools = new Map<string, { name: string; label: string }>();
      /**
       * What to say while the main thread still has tools out: the most
       * recently STARTED one that has not returned.
       *
       * Newest rather than oldest because it is the call the model made last
       * and therefore the one the transcript has just shown the user — an
       * `Edit` issued alongside a slow `Bash` should not report the Bash it was
       * batched with. Null when nothing is out.
       *
       * When every call still out launched a sub-agent the agent waits on (the
       * adapter's `subagents.launchToolNames`), the agent is doing nothing but
       * waiting, and says so: "running Agent" read as work of its own.
       */
      const launchToolNames = new Set(
        adapter.getConfig().subagents.launchToolNames,
      );
      const runningToolActivity = (): string | null => {
        const calls = [...openMainTools.values()];
        if (calls.length === 0) {
          return null;
        }
        if (calls.every(({ name }) => launchToolNames.has(name))) {
          return heldActivity(calls.length);
        }
        return calls[calls.length - 1]?.label ?? null;
      };
      /**
       * What to say when the MAIN thread is not itself running a tool: either
       * the background work being waited on, or nothing.
       *
       * Null leaves the run's own "Working…" standing, which is the honest
       * phrase for an agent that is simply thinking.
       */
      const idleActivity = (): string | null =>
        heldActivity(heldOnBackgroundWork, heldOnUnit) ?? turnActivity;
      const enqueue = (work: () => Promise<void>): void => {
        chain = chain.then(work).catch((err: unknown) => {
          eventHandlingFailed = true;
          this.writeFailures?.note(runId, err);
          this.logger.error(
            `run ${runId} event handling failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      };

      // Asked of the adapter, never inferred from the agent kind: the answer
      // is per-INSTALLED-BINARY (an older claude rejects the flag on argv).
      const liveStream = await untilAborted(
        adapter.liveStreamSupport().catch(() => NO_LIVE_STREAM),
        startStop.signal,
        STOPPED_BEFORE_LAUNCH,
      );
      if (!this.registry.canStart(runId)) {
        throw new ConflictException(
          'RUN_STOPPING',
          'daemon shutdown started before the agent could launch',
        );
      }
      // The last check before this turn acquires a finalizer: spawning now would
      // write a whole turn's rows for a run that no longer exists.
      const gone = await this.goneWhileStarting(runId);
      if (gone !== null) {
        throw gone;
      }
      /**
       * The question CARDS this turn has on screen, keyed by what each ASKS,
       * and every ask parked on one.
       *
       * A card outlives the agent call that raised it — see
       * {@link StandingHostQuestion} for the measurement that forces it — so a
       * re-ask adopts the card already up rather than raising a second one, and
       * an answer given between the two is held for the retry to collect. The
       * map and its four transitions live in {@link StandingQuestions}, which
       * holds no persistence, so the states two racing calls can put one card
       * into are reachable without driving a whole turn.
       *
       * Its sweep is what `ApprovalRegistry.sweepNode` cannot do:
       * that one DROPS a pending card without responding — correct for a
       * CLI-raised question, whose asker dies with the process, and not for
       * this one, where the promise is held by an MCP request that would
       * otherwise wait for its own client timeout with the turn already gone.
       *
       * Per TURN, like the sets beside it: the agent's retry lands inside the
       * same turn (measured — 14 seconds later on the reported run), and a map
       * outliving the turn would offer a card the sweep has already closed.
       */
      const standingQuestions = new StandingQuestions((requestId) => {
        void this.answerOutbox?.handedOver(runId, [requestId]);
        heldAnswers.get(requestId)?.();
      });
      /** What ends the wait on each answer given while no ask was on the line. */
      const heldAnswers = new Map<string, () => void>();
      /** What each of this turn's own cards asks, by request id, for a hand-over at its end. */
      const askedCards = new Map<
        string,
        { questions: HostQuestion[]; title: string | null }
      >();
      /**
       * One set per parking tool rather than one shared set: the sentence each
       * is swept with at turn end is what its agent reads, and "the turn ended
       * before the question was answered" is the wrong thing to tell one that
       * proposed a plan.
       */
      const outstandingPlans = new Set<(outcome: HostPlanOutcome) => boolean>();
      /** And for {@link HOST_PROJECT_INSTRUCTIONS_TOOL}. */
      const outstandingProjectChanges = new Set<
        (outcome: HostProjectInstructionsOutcome) => boolean
      >();
      /** And for {@link HOST_PLUGIN_TOOL}. */
      const outstandingPlugins = new Set<
        (outcome: HostPluginOutcome) => boolean
      >();
      /** And for the resource tools. */
      const outstandingResources = new Set<
        (outcome: HostResourceOutcome) => boolean
      >();
      /**
       * Close a parked host-tool card whose CALLER has given up on it.
       *
       * Every parking tool here waits on a person, and the agent that called it
       * does NOT: an MCP client puts its own deadline on a `tools/call` —
       * cursor-agent's is 60s, measured to the millisecond on run `4829d8ed`
       * (call at 10:35:29.069, `MCP error -32001: Request timed out` at
       * 10:36:29.272) — and when it lapses the model is told the call failed
       * while nothing here learns anything. The card stayed on screen with live
       * buttons, the registry entry stayed parked, and the badge went on saying
       * the run was waiting on a question. REPORTED after the agent re-asked
       * the same question, the user answered the SECOND card, and the first was
       * still sitting above it offering to be answered too.
       *
       * The signal is the cancellation the client sends alongside its own
       * timeout, routed here by `McpServerService`. What is written is the same
       * `unanswerable` row the settle-time sweep writes, so the renderer closes
       * the card through the one path it already has rather than a second one.
       *
       * Ordered so a verdict racing the cancellation WINS: `settle` is the
       * one-shot guard both paths go through, and a card answered in the same
       * tick has already left the registry with its verdict written.
       */
      const abandonOnCancel = <TOutcome>(
        signal: AbortSignal | undefined,
        requestId: string,
        settle: (outcome: TOutcome) => boolean,
        outcome: TOutcome,
      ): void => {
        if (signal === undefined) {
          return;
        }
        const close = (): void => {
          if (!settle(outcome)) {
            return;
          }
          const approval = this.approvals.abandon(runId, requestId);
          if (approval === null) {
            return;
          }
          this.announceAwaiting(runId, runningToolActivity() ?? idleActivity());
          enqueue(async () => {
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'unanswerable',
              null,
              unanswerablePayload(approval, 'withdrawn'),
            );
          });
        };
        if (signal.aborted) {
          close();
          return;
        }
        signal.addEventListener('abort', close, { once: true });
      };
      /**
       * geniro's own question channel (`ask_user_question`), offered to every
       * CLI: the only one a published page can ride (`artifacts`).
       *
       * It puts the SAME card the CLI's own questions put — one
       * `approval_request` item, one entry in the shared `ApprovalRegistry` —
       * because the alternative is a second question surface with its own
       * badge, its own verdict path and its own way of going wrong. What
       * differs is only where the answer goes: there it is folded back into a
       * paused tool call, here it resolves the MCP call the agent is blocked
       * on.
       */
      const askUser = async (
        questions: HostQuestion[],
        title: string | null,
        signal?: AbortSignal,
        artifacts: readonly string[] = [],
        origin?: RowOrigin,
        reply: string | null = null,
      ): Promise<HostQuestionOutcome> => {
        // What IDENTIFIES an ask: every word the card shows. A retry after the
        // client's deadline re-sends exactly this — observed on the reported
        // run, where the agent said "the question timed out — re-firing it" —
        // so the same words are the same question and get the same card. Any
        // rewording is a NEW question, which is the honest reading: the user is
        // being asked something else.
        const key = StandingQuestions.keyFor(title, questions);
        // A CLI whose MCP client will not hold this call open for a person is
        // answered at once and told to wait, and the card outlives the turn —
        // see the deferred-card block near `announceAwaiting`. Everything below
        // is the BLOCKING path, whose whole premise is that the call is still
        // there to be resolved when the user presses a button.
        if (adapter.getConfig().hostQuestionDeferredReason !== null) {
          return await this.askUserDeferred(
            em,
            runId,
            key,
            questions,
            title,
            artifacts,
            origin,
            askingStopped,
            reply,
          );
        }
        const input = hostQuestionCardInput(title, questions);
        return await askThroughStanding(
          standingQuestions,
          key,
          signal,
          async () => {
            const requestId = randomUUID();
            try {
              if (await this.standsAlready(runId, { title, questions })) {
                return { status: 'posted' };
              }
              const attached = await this.questionAttachments?.cardFields(
                runId,
                hostCardQuestions(questions),
                artifacts,
              );
              const askedBack = await askedBackFields(
                this.itemDao,
                runId,
                null,
                questions,
                reply,
                null,
                em,
              );
              if (askingStopped()) {
                return ASKED_AFTER_STOP;
              }
              await this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                'approval_request',
                null,
                {
                  id: requestId,
                  toolName: HOST_QUESTION_TOOL,
                  input,
                  questions: hostCardQuestions(questions),
                  ...attached,
                  ...askedBack,
                  ...originFields(origin),
                },
              );
              // The turn's own sweep may already be over.
              if (askingStopped()) {
                await this.closeUnraisedCard(
                  em,
                  runId,
                  requestId,
                  HOST_QUESTION_TOOL,
                );
                return ASKED_AFTER_STOP;
              }
            } catch (err) {
              // The card is what the user answers through, so a card that was
              // never written is a question nobody can ever see — reported
              // back as unavailable rather than left parked forever on a
              // verdict that cannot arrive.
              return {
                status: 'unavailable',
                reason: err instanceof Error ? err.message : String(err),
              };
            }
            return requestId;
          },
          (requestId, record) => {
            askedCards.set(requestId, { questions, title });
            this.approvals.track({
              runId,
              memberId: SINGLE_AGENT_NODE,
              requestId,
              toolName: HOST_QUESTION_TOOL,
              input,
              // The badge's whole reason for existing: this is the agent
              // asking the user something, not a tool held at a permission
              // gate.
              question: true,
              respond: (allow, answer) => {
                if (record.closed) {
                  return false;
                }
                // Reaches the agent when one is still on the line; otherwise
                // its client gave the call up while the user was answering, and
                // the outcome is HELD: a retry collects it, or the turn's end
                // sends it as the next message ({@link sendHeldAnswers}).
                const heard = standingQuestions.deliver(
                  key,
                  record,
                  hostQuestionOutcomeOf(allow, answer),
                );
                if (!heard && allow) {
                  void this.answerOutbox?.accept(
                    runId,
                    requestId,
                    deferredAnswerMessage(allow, answer),
                  );
                }
                const handedOver = heard
                  ? undefined
                  : new Promise<void>((resolve) => {
                      heldAnswers.set(requestId, resolve);
                    });
                this.announceAwaiting(
                  runId,
                  runningToolActivity() ?? idleActivity(),
                );
                // Recorded whenever it reached the agent, which for this
                // channel is whenever there was one — the answer IS the tool's
                // result, so there is no fold that could silently drop it.
                enqueue(async () => {
                  await this.persist(
                    em,
                    runId,
                    await this.seqs.reserve(runId),
                    'approval_verdict',
                    null,
                    {
                      id: requestId,
                      allow,
                      ...(allow && answer !== undefined ? { answer } : {}),
                    },
                  );
                });
                return handedOver === undefined
                  ? chain
                  : chain.then(() => handedOver);
              },
            });
            this.announceAwaiting(runId);
          },
        );
      };
      const askingStopped = (): boolean => this.userQuestions.stopped(askUser);
      // claude refuses every MCP call in plan mode.
      const asksAgainWith = (): AsksAgainWith =>
        approvalMode !== 'plan' &&
        this.userQuestions.canAsk(runId, SINGLE_AGENT_NODE)
          ? 'geniro'
          : 'cli';
      /**
       * A card whose Apply runs a write: put on screen as an
       * `approval_request`, parked until the press, the write run behind
       * Apply, and the verdict row recording what it did — the
       * project-instructions card. `outstanding` is the tool's own set, so
       * the turn-end sweep tells each agent what actually happened.
       */
      const parkWriteCard = async <TOutcome>(card: {
        toolName: string;
        input: unknown;
        origin: RowOrigin | undefined;
        /** What the card is, for the log line when it cannot be written. */
        what: string;
        outstanding: Set<(outcome: TOutcome) => boolean>;
        /** The press's write, given the card's id and what the verdict carried. */
        write: (press: {
          requestId: string;
          answer?: string;
        }) => Promise<TOutcome>;
        verdictOf: (outcome: TOutcome) => Record<string, unknown>;
        declined: TOutcome;
        unavailable: (reason: string) => TOutcome;
        signal: AbortSignal | undefined;
      }): Promise<TOutcome> => {
        const requestId = randomUUID();
        try {
          await this.persist(
            em,
            runId,
            await this.seqs.reserve(runId),
            'approval_request',
            null,
            {
              id: requestId,
              toolName: card.toolName,
              input: card.input,
              ...originFields(card.origin),
            },
          );
        } catch (err) {
          // The card is what the user answers through, so a card that was never
          // written is a change nobody can accept — said so rather than left
          // parked forever on a verdict that cannot arrive. The reason is
          // logged and NOT returned: a persist failure names an absolute
          // database path.
          this.logger.error(
            `run ${runId} could not persist ${card.what}: ${err instanceof Error ? err.message : String(err)}`,
          );
          return {
            ...card.unavailable('the card could not be written'),
            failure: 'internal',
          };
        }
        return await new Promise<TOutcome>((resolve) => {
          const settle = (outcome: TOutcome): boolean => {
            if (!card.outstanding.delete(settle)) {
              return false;
            }
            resolve(outcome);
            return true;
          };
          card.outstanding.add(settle);
          this.approvals.track({
            runId,
            memberId: SINGLE_AGENT_NODE,
            requestId,
            toolName: card.toolName,
            input: card.input,
            question: false,
            respond: (allow, answer) => {
              // Liveness is answered SYNCHRONOUSLY, because that is what the
              // registry's contract returns — while the write itself is async,
              // so it is queued and the promise settles after it.
              if (!card.outstanding.has(settle)) {
                return false;
              }
              this.announceAwaiting(
                runId,
                runningToolActivity() ?? idleActivity(),
              );
              enqueue(async () => {
                const outcome = allow
                  ? await card.write({
                      requestId,
                      ...(answer === undefined ? {} : { answer }),
                    })
                  : card.declined;
                // Settled first, so the agent is released the moment the write
                // is done rather than behind the row.
                settle(outcome);
                // Written even when the settle found nobody. The turn can be
                // cancelled between the press and the write completing, and in
                // that window the write HAS HAPPENED — a transcript that
                // recorded nothing would leave the user with a change and no
                // row saying who made it.
                await this.persist(
                  em,
                  runId,
                  await this.seqs.reserve(runId),
                  'approval_verdict',
                  null,
                  { id: requestId, allow, ...card.verdictOf(outcome) },
                );
              });
              return true;
            },
          });
          // Nothing is written on the way out, exactly as the settle-time sweep
          // writes nothing: the agent that proposed it has stopped listening,
          // so an Apply here would change the user's files or project for a
          // call nothing will ever be told the result of.
          abandonOnCancel(
            card.signal,
            requestId,
            settle,
            card.unavailable('the agent stopped waiting for an answer'),
          );
        });
      };
      /**
       * An analysis's change to a project's instructions: a card with the old
       * and new text in every approval mode, and the write behind its Apply.
       *
       * The card appears even in `auto` approval mode, deliberately: mode
       * governs `autoApproves`, the path the CLI's request to CALL the tool
       * takes, and calling it writes nothing. A proposal whose whole purpose is
       * the gate would be pointless auto-applied.
       */
      const proposeProjectInstructions = async (
        change: HostProjectInstructions,
        signal?: AbortSignal,
        origin?: RowOrigin,
      ): Promise<HostProjectInstructionsOutcome> => {
        if (adapter.getConfig().hostQuestionDeferredReason !== null) {
          return this.proposeProjectInstructionsDeferred(
            em,
            runId,
            change,
            origin,
          );
        }
        return parkWriteCard({
          toolName: HOST_PROJECT_INSTRUCTIONS_TOOL,
          input: projectInstructionsCardInput(change),
          origin,
          what: 'a project-instructions card',
          outstanding: outstandingProjectChanges,
          write: () => this.writeProjectInstructions(runId, change),
          verdictOf: projectInstructionsVerdict,
          declined: { status: 'declined' },
          unavailable: (reason) => ({ status: 'unavailable', reason }),
          signal,
        });
      };
      /**
       * A chat's new or changed plugin: a card showing its command, folders
       * and buttons in every approval mode, and the write behind Approve —
       * {@link proposeProjectInstructions}'s terms exactly.
       */
      const proposePlugin = async (
        proposal: HostPluginProposal,
        signal?: AbortSignal,
        origin?: RowOrigin,
      ): Promise<HostPluginOutcome> => {
        if (adapter.getConfig().hostQuestionDeferredReason !== null) {
          return this.proposePluginDeferred(em, runId, proposal, origin);
        }
        return parkWriteCard({
          toolName: HOST_PLUGIN_TOOL,
          input: pluginCardInput(proposal),
          origin,
          what: 'a plugin card',
          outstanding: outstandingPlugins,
          write: () => this.writePlugin(proposal),
          verdictOf: pluginVerdict,
          declined: { status: 'declined' },
          unavailable: (reason) => ({ status: 'unavailable', reason }),
          signal,
        });
      };
      /**
       * A resource tool's card (a project, a label instruction, a group, a
       * team, a plugin, app settings) in every approval mode, and the write
       * behind its primary button — {@link proposeProjectInstructions}'s terms.
       */
      const proposeResource = async (
        card: HostResourceCard,
        signal?: AbortSignal,
        origin?: RowOrigin,
      ): Promise<HostResourceOutcome> => {
        if (adapter.getConfig().hostQuestionDeferredReason !== null) {
          return this.proposeResourceDeferred(em, runId, card, origin);
        }
        return parkWriteCard({
          toolName: card.toolName,
          input: card.input,
          origin,
          what: 'a resource card',
          outstanding: outstandingResources,
          write: (press) => this.writeResource(runId, card, press),
          verdictOf: resourceVerdict,
          declined: { status: 'declined' },
          unavailable: (reason) => ({ status: 'unavailable', reason }),
          signal,
        });
      };
      /**
       * geniro's own plan channel: the agent shows how it means to carry a
       * request out, and waits.
       *
       * {@link proposeProjectInstructions}'s twin structurally — an ordinary
       * `approval_request` row, `question: false`, parked until the press — and
       * simpler in the one way that matters: approving performs NO action, so
       * there is nothing to run inside the responder and nothing that can fail
       * between the press and the effect. The verdict IS the answer.
       *
       * What it adds is the NOTE. `respond` already carries the user's words
       * for question cards, so a plan approved with a caveat or refused with a
       * redirection reaches the agent in the same press rather than costing a
       * round trip to ask what they meant. Blank is normalized away here rather
       * than at the card: an empty string travelling as a note would have the
       * agent quoting silence back at the user.
       */
      const proposePlan = async (
        plan: HostPlan,
        signal?: AbortSignal,
        origin?: RowOrigin,
      ): Promise<HostPlanOutcome> => {
        // Same deferral as {@link proposeProjectInstructions}: the call returns `posted`
        // and the verdict arrives as the run's next message.
        if (adapter.getConfig().hostQuestionDeferredReason !== null) {
          return this.proposePlanDeferred(em, runId, plan, origin);
        }
        const requestId = randomUUID();
        const input = { title: plan.title, steps: plan.steps };
        try {
          await this.persist(
            em,
            runId,
            await this.seqs.reserve(runId),
            'approval_request',
            null,
            {
              id: requestId,
              toolName: HOST_PLAN_TOOL,
              input,
              ...originFields(origin),
            },
          );
        } catch (err) {
          // The card is what the user answers through, so a card that was never
          // written is a plan nobody can approve. The reason is logged and NOT
          // returned: a persist failure names an absolute database path, and
          // this string is handed to a model whose provider is off this machine.
          this.logger.error(
            `run ${runId} could not persist a plan proposal: ${err instanceof Error ? err.message : String(err)}`,
          );
          return failedInside('the card could not be written');
        }
        return await new Promise<HostPlanOutcome>((resolve) => {
          const settle = (outcome: HostPlanOutcome): boolean => {
            if (!outstandingPlans.delete(settle)) {
              return false;
            }
            resolve(outcome);
            return true;
          };
          outstandingPlans.add(settle);
          this.approvals.track({
            runId,
            memberId: SINGLE_AGENT_NODE,
            requestId,
            toolName: HOST_PLAN_TOOL,
            input,
            question: false,
            respond: (allow, answer) => {
              const note =
                answer !== undefined && answer.trim().length > 0
                  ? answer.trim()
                  : undefined;
              const delivered = settle({
                status: allow ? 'approved' : 'declined',
                ...(note === undefined ? {} : { note }),
              });
              this.announceAwaiting(
                runId,
                runningToolActivity() ?? idleActivity(),
              );
              if (delivered) {
                enqueue(async () => {
                  await this.persist(
                    em,
                    runId,
                    await this.seqs.reserve(runId),
                    'approval_verdict',
                    null,
                    {
                      id: requestId,
                      allow,
                      // Recorded whenever there was a note, on either verdict:
                      // it reached the agent, so it belongs in the transcript
                      // beside the yes or no it qualified.
                      ...(note === undefined ? {} : { answer: note }),
                    },
                  );
                });
              }
              return delivered;
            },
          });
          abandonOnCancel(signal, requestId, settle, {
            status: 'unavailable',
            reason: 'the agent stopped waiting for an answer',
          });
          this.announceAwaiting(runId);
        });
      };
      // The endpoint is granted for the UNION of reasons a host tool could be
      // wanted here, and the listing itself stays composed per request, so an
      // agent is only ever told about the tools it can actually use.
      //
      // The token is REUSED across a run's turns where one was already minted:
      // it is the run's credential for its own route, and re-minting per turn
      // would leave the previous turn's endpoint refused for no reason.
      // Read before any host tool is registered: a failure past this point
      // must find every registration covered by `disposeHostTools`.
      const builderAnalysisTurn =
        this.runtime.port !== null && run.editsTeamSlug !== null
          ? await this.builderAnalysisTurn(runId, run.editsTeamSlug)
          : null;
      // Only where there is a port to reach: a token nobody can present is a
      // credential registered as a redaction secret and held to run teardown
      // for nothing.
      const port = this.runtime.port;
      const callToken =
        port === null ? null : this.callTokens.ensure(runId, SINGLE_AGENT_NODE);
      const mcpEndpoint =
        port !== null && callToken !== null
          ? {
              url: `http://127.0.0.1:${port}${hostEndpointPath(runId, SINGLE_AGENT_NODE, null)}`,
              token: callToken,
              serverName: hostServerName,
            }
          : null;
      const disposeAsker = mcpEndpoint
        ? this.userQuestions.register(runId, SINGLE_AGENT_NODE, askUser, {
            noteRepeat: async (questions, origin) =>
              this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                'system',
                null,
                repeatedQuestionRow(questions, origin),
              ),
          })
        : null;
      // The listing says whether the call returns at once. Stored with the
      // sink and gone with it, so a later turn of the same run is described
      // from its own adapter.
      const answersAtOnce =
        adapter.getConfig().hostQuestionDeferredReason !== null;
      const disposePlanner = mcpEndpoint
        ? this.plans.register(runId, SINGLE_AGENT_NODE, proposePlan, {
            answersAtOnce,
          })
        : null;
      if (mcpEndpoint) {
        this.keepHostTools(
          runId,
          adapter.getConfig().identity.displayName,
          adapter.getConfig().mcp.toolCallDeadlineMs,
        );
        dropKeptOnFailedStart = () => this.dropKeptHostTools(runId);
      }
      // A monitor's command runs in no sandbox of its own, so the tools are
      // offered only where calling one is put to the user first, or where the
      // turn already runs unattended — see `hostToolCallUngatedReason`. The
      // chip can move while no turn runs, so only the first outlives the turn.
      const disposeMonitors =
        mcpEndpoint &&
        this.monitorSinks !== undefined &&
        offersMonitorTools(adapter.getConfig(), approvalMode)
          ? this.monitorSinks.register(
              runId,
              SINGLE_AGENT_NODE,
              monitorSinkOf(runId, cwd),
            )
          : null;
      const monitorsDieWithTurn =
        adapter.getConfig().hostToolCallUngatedReason !== null;
      if (disposeMonitors !== null && !monitorsDieWithTurn) {
        this.keptHostTools.get(runId)?.push(disposeMonitors);
      }
      // Every chat reads the library and proposes, whatever it was opened on:
      // the gate is the card, and a builder chat's or project chat's sink below
      // only says what a call that names no target means. Never a team member.
      const disposeTeamProposals = mcpEndpoint
        ? this.teamProposals.register(runId, SINGLE_AGENT_NODE, {
            runId,
            ...(isAnalysisRun(run) ||
            run.editsTeamSlug !== null ||
            isProjectChat(run) ||
            isCommandCenterChat(run)
              ? {}
              : {
                  runTeam: 'start' as const,
                  ...(run.startedUnattended || run.scheduleId
                    ? {}
                    : { namesTeams: true as const }),
                }),
          })
        : null;
      const editsTeamSlug = run.editsTeamSlug;
      const disposeTeamBuilder =
        mcpEndpoint && editsTeamSlug !== null
          ? this.teamBuilders.register(runId, SINGLE_AGENT_NODE, {
              slug: editsTeamSlug,
              projectId: run.editsProjectId,
              turnStartedAt: Date.now(),
              savedHash: null,
              acceptsAnyVersion: false,
            })
          : null;
      // An analysis chat reads what it was started on; a builder chat its
      // team's newest runs — see `AnalysisBroker`.
      const analysisTurn = analysisTurnOf(runId, run) ?? builderAnalysisTurn;
      const disposeAnalysis =
        mcpEndpoint && analysisTurn !== null
          ? this.analyses.register(
              runId,
              SINGLE_AGENT_NODE,
              this.analysisReports.sinkFor(
                analysisTurn,
                async (kind, payload) =>
                  this.persist(
                    this.em.fork(),
                    runId,
                    await this.seqs.reserve(runId),
                    kind,
                    null,
                    this.attributeCard(runId, payload),
                  ),
              ),
            )
          : null;
      const analysisPurpose = analysisTurn?.purpose ?? null;
      const lessonsLane = isHiddenLessonsPurpose(analysisPurpose)
        ? analysisPurpose
        : undefined;
      const analysisDiesWithTurn = lessonsLane !== undefined;
      if (disposeAnalysis !== null && !analysisDiesWithTurn) {
        this.keptHostTools.get(runId)?.push(disposeAnalysis);
      }
      // A script's calls are held to the same rule the CLI's own calls are,
      // read at each call so a chip moved mid-run applies to the next one.
      const disposeCodeMode =
        mcpEndpoint && this.codeModeSinks !== undefined
          ? this.codeModeSinks.register(
              runId,
              SINGLE_AGENT_NODE,
              this.codeModeSinkOf(
                runId,
                adapter,
                cwd,
                (toolName, input) =>
                  autoApproves(
                    toolName,
                    this.runPosture.get(runId) ?? approvalMode,
                    input,
                  )
                    ? true
                    : runsReadOnly(run)
                      ? false
                      : null,
                () => ({
                  mode: this.runPosture.get(runId) ?? approvalMode,
                  readOnly: runsReadOnly(run),
                  adapter,
                  place:
                    cwd === null
                      ? null
                      : {
                          cwd,
                          configDir: configDir ?? null,
                          loadedHooks:
                            this.sessions.peek(runId)?.loadedHooks ?? null,
                        },
                }),
              ),
            )
          : null;
      if (disposeCodeMode !== null) {
        this.keptHostTools.get(runId)?.push(disposeCodeMode);
      }
      const disposeProjectChat =
        mcpEndpoint && isProjectChat(run) && this.projectChats !== undefined
          ? this.projectChats.register(runId, SINGLE_AGENT_NODE, {
              projectId: run.editsProjectId,
            })
          : null;
      const disposeCommandCenter =
        mcpEndpoint && speaksForUser(run) && this.commandCenters !== undefined
          ? this.commandCenters.register(runId, SINGLE_AGENT_NODE, {
              managerRunId: runId,
              ...(isProjectChat(run) ? { projectId: run.editsProjectId } : {}),
            })
          : null;
      const disposeProjectCards =
        mcpEndpoint && this.projectInstructionCards !== undefined
          ? this.projectInstructionCards.register(
              runId,
              SINGLE_AGENT_NODE,
              proposeProjectInstructions,
              { answersAtOnce },
            )
          : null;
      const disposePluginCards =
        mcpEndpoint && this.pluginCards !== undefined
          ? this.pluginCards.register(runId, SINGLE_AGENT_NODE, proposePlugin, {
              answersAtOnce,
            })
          : null;
      const disposeResourceCards =
        mcpEndpoint && this.resourceCards !== undefined
          ? this.resourceCards.register(
              runId,
              SINGLE_AGENT_NODE,
              proposeResource,
              { answersAtOnce },
            )
          : null;
      // Idempotent by construction — each disposer only deletes the entry it
      // installed — which is what lets the settle path call it for ORDERING
      // (before the sweep) while the two failure paths call it for COVERAGE,
      // without either having to know about the other.
      disposeHostTools = (): void => {
        disposeAsker?.();
        this.keepAsker(runId);
        disposePlanner?.();
        if (monitorsDieWithTurn) {
          disposeMonitors?.();
        }
        disposeTeamProposals?.();
        disposeTeamBuilder?.();
        if (analysisDiesWithTurn) {
          disposeAnalysis?.();
        }
        disposeProjectCards?.();
        disposePluginCards?.();
        disposeResourceCards?.();
        disposeProjectChat?.();
        disposeCommandCenter?.();
      };
      // ZERO the last turn's running bill before this one's first request can
      // report. It belongs HERE rather than at the settle for the reason the
      // comment below gives about the process: a chat's CLI is kept across
      // turns, so the live plane's state is too — and clearing at the settle
      // would leave the figure blank for the whole gap between turns, which is
      // exactly when a reader is looking at what the last one cost.
      this.partials.startTurn(runId, SINGLE_AGENT_NODE);
      const allowList = await untilAborted(
        mcpAllowListOf(
          {
            names: agentCopy?.mcpAllowed,
            agent: agentKind,
            configDir: configDir ?? null,
            cwd,
            mcp: adapter.getConfig().mcp,
            isOff: (name) =>
              this.mcpGateway?.isOffEverywhere(agentKind, name) ?? false,
          },
          this.agentMcp,
          (message) => this.logger.warn(message),
        ),
        startStop.signal,
        STOPPED_BEFORE_LAUNCH,
      );
      const unreachable = allowList?.unreachable ?? [];
      if (
        unreachable.length > 0 &&
        this.connectorWarnings.get(runId) !== unreachable.join(', ')
      ) {
        this.connectorWarnings.set(runId, unreachable.join(', '));
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'system',
          null,
          {
            message: unreachableConnectorsNotice(unreachable),
            severity: 'warning',
          },
        );
      }
      const codeAccount =
        (await untilAborted(
          Promise.resolve(
            this.codeAccounts?.startTurn(runId, SINGLE_AGENT_NODE),
          ),
          startStop.signal,
          STOPPED_BEFORE_LAUNCH,
        )) ?? null;
      const accountWarning =
        this.codeAccounts?.warningFor(runId, codeAccount) ?? null;
      if (accountWarning !== null) {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'system',
          null,
          accountWarning,
        );
      }
      const gateway =
        mcpEndpoint === null || port === null || callToken === null
          ? null
          : await untilAborted(
              Promise.resolve(
                this.mcpGateway?.forTurn({
                  runId,
                  memberId: SINGLE_AGENT_NODE,
                  projectId: run.projectId ?? null,
                  agent: agentKind,
                  configDir: configDir ?? null,
                  cwd,
                  memberDisabled: agentCopy?.mcpRegistryDisabled ?? [],
                  readOnly: runsReadOnly(run),
                }),
              ),
              startStop.signal,
              STOPPED_BEFORE_LAUNCH,
            );
      const gatewayNotes = gatewayNotesRow(gateway?.notes ?? []);
      if (gatewayNotes !== null) {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'system',
          null,
          gatewayNotes,
        );
      }
      const mcpGateway =
        gateway === null ||
        gateway === undefined ||
        port === null ||
        callToken === null
          ? []
          : gatewayTurnServers({
              port,
              hostEndpoint: hostEndpointPath(runId, SINGLE_AGENT_NODE, null),
              token: callToken,
              names: gateway.servers,
              toolsHidden: (this.geniroToolsMode?.mode ?? 'classic') === 'code',
              sameServers: gateway.sameServers,
            });
      const mcpDisabled = [
        ...new Set([
          ...(agentCopy?.mcpDisabled ?? []),
          ...(gateway?.cliOff ?? []),
        ]),
      ];
      const sameServers = gatewaySameServerPrompt(
        mcpGateway.length > 0 ? (gateway?.sameServers ?? []) : [],
        (this.geniroToolsMode?.mode ?? 'classic') === 'code',
      );
      if (sameServers !== null) {
        this.sessions.oweKeyNote(runId, sameServers);
      }
      // Through the session registry, never `adapter.start`: a chat is the one
      // run kind that sends turn after turn to the same agent in the same
      // folder, so its CLI process is kept between them. That is what stops
      // every message re-booting the user's MCP servers — and whatever one of
      // them owns, up to a browser they are logged into.
      let owningSession: AgentSession | null = null;
      this.turnFolders?.oweMoveNote(runId, runId);
      await this.terminals?.beforeTurn({
        runId,
        key: runId,
        adapter,
        place:
          resumeSessionId === null
            ? null
            : {
                sessionId: resumeSessionId,
                configDir: configDir ?? null,
                cwd,
              },
        turn: terminalWaitOf(sentWire, text, options),
        again: options.terminalWait !== undefined,
        signal: startStop.signal,
        onWait: (waiting) => {
          this.announceAwaiting(runId);
          if (waiting) {
            waitedForTerminal = true;
            if (openingWire !== null) {
              options.onHeld(openingWire);
            }
            heldMessageId = waitingMessageOf(sentWire, options);
            enqueue(async () => {
              await this.persist(
                this.em.fork(),
                runId,
                await this.seqs.reserve(runId),
                'system',
                null,
                {
                  message: WAITS_FOR_TERMINAL,
                  severity: 'info',
                  waitsForTerminal: true,
                },
              );
            });
          }
        },
      });
      if (startStop.signal.aborted) {
        throw new WaitAbortedError(STOPPED_BEFORE_LAUNCH);
      }
      const handle = this.sessions.startTurn(
        runId,
        adapter,
        {
          prompt: turnPrompt,
          ...(turnMessageId === undefined ? {} : { messageId: turnMessageId }),
          cwd,
          model,
          effort,
          contextWindow,
          modelParameters,
          ...(codeAccount === null ? {} : { env: codeAccountEnv(codeAccount) }),
          // Absent rather than null when there is none, so a CLI's own default
          // stands — the same rule every optional field here follows.
          ...(autoCompact === null ? {} : { autoCompact }),
          configDir,
          customInstructions,
          replyLanguage,
          projectInstructions,
          memoryIndex,
          knowledgeIndex,
          nativeMemoryOff,
          taskInstructions,
          teamInstructions,
          agentOptions,
          geniroTools: this.geniroToolsMode?.mode ?? 'classic',
          codeModeBridges: this.geniroToolsMode?.bridges,
          ...(lessonsLane === undefined ? {} : { lessonsLane }),
          resumeSessionId,
          // Only ever set alongside a resume id — `retry` refuses the pairing
          // without one, since a resume-only turn on a fresh session opens a
          // conversation nobody asked for and settles at once.
          ...(options.resumeOnly === true ? { resumeOnly: true } : {}),
          ...(options.trustedFolder !== undefined
            ? { trustedFolder: options.trustedFolder }
            : {}),
          approvalMode,
          ...(runsReadOnly(run) ? { readOnly: true } : {}),
          // A human is watching a chat: let the agent ask, and stream its
          // words as they are written. Each adapter decides what that costs —
          // a CLI without either capability spawns exactly as before.
          allowUserQuestions: true,
          // …and geniro's own endpoint, carrying whichever host tools this
          // turn registered. Null only where the daemon has no bound port to
          // publish.
          ...(mcpEndpoint === null ? {} : { mcpEndpoint }),
          ...(mcpGateway.length > 0 ? { mcpGateway } : {}),
          // The saved agent's own switches, and the CLI's own copies of the
          // servers moved into Geniro, while Geniro's copy is ready (D13, D19).
          ...(mcpDisabled.length > 0 ? { mcpDisabled } : {}),
          ...(gateway?.accountConnectionsOff
            ? { accountConnectionsOff: true }
            : {}),
          ...(allowList === undefined ? {} : { mcpAllowed: allowList.servers }),
          streamPartials: liveStream.partials,
          streamReasoning: liveStream.reasoning,
          images: attachments.map((attachment) => ({
            path: this.attachments.pathOf(runId, attachment.id),
            mediaType: attachment.mediaType,
          })),
          // Tee this turn's raw stdio for the live terminal mirror. Keyed by
          // the same single agent the rest of a chat's per-member state is.
        },
        (event) => {
          if (carriedContext !== null && showsPromptTaken(event)) {
            const read = carriedContext;
            carriedContext = null;
            enqueue(() => this.runDao.clearPendingContext(runId, read, em));
          }
          if (showsPromptTaken(event)) {
            this.terminals?.taken(runId, runId);
          }
          if (event.type === 'session') {
            this.terminals?.opened(runId, {
              runId,
              adapter,
              place: {
                sessionId: event.sessionId,
                configDir: configDir ?? null,
                cwd,
              },
              agent: null,
            });
          }
          // Serialize handling so seq allocation and writes stay ordered even
          // though onEvent is a sync callback firing as stdout arrives.
          enqueue(async () => {
            if (event.type === 'session') {
              await saveSessionId(event.sessionId);
              if (!sessionAnnounced) {
                sessionAnnounced = true;
                this.bus.publishRunStatus({
                  runId,
                  status: null,
                  sessionStarted: true,
                });
              }
              return;
            }
            if (isLiveWordsEvent(event)) {
              // EPHEMERAL: no seq, no row, no replay — just the live tail.
              //
              // MAIN THREAD ONLY. There is exactly ONE tail per run, so two
              // sub-agents writing at once interleave into it character by
              // character and the result is nobody's words. Skipping them loses
              // nothing durable: the completed `text` event still becomes a row,
              // marked as that sub-agent's. Only the live PREVIEW is reserved
              // for the agent the user is addressing.
              if (
                event.parentToolUseId === undefined &&
                !(carriedRows !== null && event.type === 'text_delta')
              ) {
                this.partials.feed(runId, SINGLE_AGENT_NODE, null, event);
              }
              return;
            }
            if (event.type === 'tool_compose') {
              // The third live channel: the model is serializing a tool call,
              // which is the one stretch of a turn neither of the two above can
              // see. Main-thread-only like them, and enforced one layer up —
              // `mapClaudeStreamEvent` drops a delegate's frames outright,
              // because this one drives a placeholder in the MAIN transcript.
              this.partials.composing(runId, SINGLE_AGENT_NODE, null, event);
              return;
            }
            if (event.type === 'delegate_progress') {
              this.partials.delegate(runId, SINGLE_AGENT_NODE, null, event);
              return;
            }
            if (event.type === 'usage_progress') {
              // The IN-TURN site, and the one that matters: its off-turn twin
              // above only ever sees a CLI carrying on by itself after a turn
              // settled. Wiring only that one was measured to draw nothing at
              // all through a whole live turn.
              this.partials.spend(runId, SINGLE_AGENT_NODE, null, event);
              return;
            }
            if (event.type === 'cost_progress') {
              // The dollars this turn has spent that its `turn_complete` has
              // not recorded yet — what the header adds to the thread's
              // recorded total while the turn runs.
              this.partials.cost(
                runId,
                SINGLE_AGENT_NODE,
                null,
                event.costUsd,
                event.estimatedCostUsd ?? null,
              );
              return;
            }
            if (event.type === 'context_progress') {
              // BEFORE the figure it scales, so the delta this publishes
              // already carries both halves: `context` publishes, and a window
              // remembered after it would not reach the client until the NEXT
              // reading — which for a CLI reporting one figure per turn is a
              // whole turn of a ring with a numerator and no denominator.
              const ownWindow =
                event.contextWindowTokens !== undefined &&
                event.contextWindowTokens !== null &&
                this.partials.rememberWindow(
                  runId,
                  SINGLE_AGENT_NODE,
                  event.contextWindowTokens,
                  event.contextModel ?? null,
                  contextWindow,
                  true,
                );
              // The live plane is what lets the meter move DURING the turn
              // instead of only when it ends — and it is EPHEMERAL, so the same
              // reading is filed on the run row beside it.
              this.partials.context(
                runId,
                SINGLE_AGENT_NODE,
                null,
                event.contextTokens,
              );
              void this.rememberContext(runId, SINGLE_AGENT_NODE, {
                contextTokens: event.contextTokens,
                contextWindowTokens: ownWindow
                  ? (event.contextWindowTokens ?? null)
                  : null,
              });
              return;
            }
            if (event.type === 'turn_model') {
              // Named at session start, before any usage exists — this is what
              // lets a run's FIRST request be scaled against the real window
              // rather than an assumed one, provided some turn of that model
              // has finished at least once this session.
              this.partials.useModel(
                runId,
                SINGLE_AGENT_NODE,
                adapter.getConfig().kind,
                event.model,
                contextWindow,
              );
              return;
            }
            if (event.type === 'turn_complete') {
              // The ONLY line carrying the model's window. Remembered so the
              // next turn's live context figure has something to scale
              // against from its very first request — under the model that
              // REPORTED it, so a turn that fell back to a second model
              // cannot file that model's window under the requested one, nor
              // take it as this chat's own.
              const ownWindow = this.partials.rememberWindow(
                runId,
                SINGLE_AGENT_NODE,
                event.usage?.contextWindowTokens ?? null,
                event.usage?.contextModel ?? null,
                contextWindow,
                event.usage?.contextCarried,
              );
              // …and the DURABLE copy of the same pair. It is the same write
              // the live readings above make, taken here because this is the
              // one line that carries a WINDOW: claude names it on its result
              // and on no assistant line, so a chat's very first turn would
              // otherwise leave the row a numerator with no denominator, and
              // the ring is withheld rather than drawn against an assumed size.
              // From the second turn on the row already holds one — the write
              // never clears it — so this is what gets a new chat its ring.
              void this.rememberContext(runId, SINGLE_AGENT_NODE, {
                contextTokens: event.usage?.contextTokens ?? null,
                contextWindowTokens: ownWindow
                  ? (event.usage?.contextWindowTokens ?? null)
                  : null,
                contextEstimated: event.usage?.contextEstimated === true,
              });
              // This turn's worked time and tool count, ADDED to the chat's
              // running totals. Read out and zeroed synchronously, for the
              // reason the window above is resolved eagerly: the write is
              // fire-and-forget, and by the time it runs the next turn's calls
              // could already have moved the counter.
              const workedMs = event.usage?.durationMs ?? null;
              const toolCalls = turnToolCalls;
              turnToolCalls = 0;
              void this.runDao
                .rememberWork(runId, workedMs, toolCalls)
                // A failed bookkeeping write must not fail the turn — the same
                // rule every durable write on this path follows.
                .catch(() => {});
              // AWAITED, unlike the two writes above: the settle announce reads
              // the expiry back, and this callback runs on the event chain the
              // finalizer drains before it settles — so the announce can never
              // carry the PREVIOUS turn's expiry, which by now would be in the
              // past and put a false "cache expired" warning on the composer.
              await this.rememberPromptCache(runId, event.usage);
            }
            if (event.type === 'turn_cancelled' || event.type === 'error') {
              // A turn the user STOPPED, or one that failed, still called the
              // tools it called: that work happened, and the column answers how
              // much this agent has done rather than how much of it finished.
              // Counting it only on `turn_complete` left a delegate-heavy chat
              // — the long kind these columns exist for — permanently short by
              // every turn that ended any other way, since the per-turn counter
              // dies with this closure.
              //
              // The TOOLS alone: neither terminal carries a `usage`, so there is
              // no duration to add, and `rememberWork` takes the two
              // independently precisely so a figure nobody measured stays null
              // rather than being written as a zero.
              const stoppedToolCalls = turnToolCalls;
              turnToolCalls = 0;
              void this.runDao
                .rememberWork(runId, null, stoppedToolCalls)
                .catch(() => {});
              // Its requests kept the cache warm too; no usage says for how
              // long, so the lifetime the chat last stated is used.
              await this.rememberPromptCache(runId, null);
            }
            if (event.type === 'approval_withdrawn') {
              // The CLI took its own request back (claude's
              // `control_cancel_request`), so the card on screen asks about
              // something nothing is waiting on any more. Retired here, as its
              // own row, rather than at the turn's end — until then its buttons
              // would answer into nothing and the badge would say the run is
              // waiting on the user.
              await this.retireWithdrawnCard(runId, event.id);
              return;
            }
            if (endsOffTurnStretch(event)) {
              // The late calls a previous turn left behind have ended, but this
              // turn owns the badge now: there is no off-turn stretch to end.
              return;
            }
            if (event.type === 'slash_commands') {
              // The CLI's own invokable set for this cwd — feeds the
              // composer's `/` autocomplete, never the transcript.
              this.skillHarvest.record(
                adapter.getConfig().kind,
                cwd,
                configDir ?? null,
                event.commands,
              );
              return;
            }
            if (event.type === 'mcp_servers') {
              // What this turn actually loaded here — feeds the MCP panel so
              // it need not re-dial every server to answer, never the
              // transcript.
              //
              // Filed under the turn's OWN profile. This passed `null` on the
              // reasoning that "a chat turn carries no config directory (only a
              // team member does)", which stopped being true when chats gained
              // the profile chip — and a profile is a separate ACCOUNT with a
              // different set of servers, so the null was wrong in both
              // directions: the profile's own panel found no harvest and paid
              // the full cold dial, while the DEFAULT profile's panel was
              // painted with another account's servers. Measured on this
              // machine — a panel listing 15 servers belonging to
              // `.claude-work-personal` where the default profile's own
              // dial found 10.
              // An allow-listed turn reports only its list, not the folder's servers.
              if (allowList === undefined) {
                this.mcpHarvest.record(
                  adapter.getConfig().kind,
                  cwd,
                  configDir ?? null,
                  event.servers,
                );
              }
              this.noteMcpMismatch(
                runId,
                adapter.getConfig().kind,
                cwd,
                configDir ?? null,
                event.servers,
                {
                  allowListed: allowList !== undefined,
                  disabled: mcpDisabled,
                },
              );
              return;
            }
            if (event.type === 'context_compacted') {
              // Announced rather than persisted, because what it explains is
              // momentary: a long pause with nothing happening on screen. A
              // compaction measured 46s in the probe behind
              // `CLAUDE_COMPACTING_STATUS`, and for that whole time the row said
              // only "Working…" with a climbing timer — the reported defect the
              // `started` phrase answers.
              //
              // BOTH endings announce NULL, which is what takes the phrase back
              // down; see below for why `finished` joined `failed` there.
              // Saying nothing is right rather than "compaction failed" or
              // "compacted the conversation": the durable `system` row carries
              // the CLI's own reason or its own summary, and the activity
              // channel describes what the run is DOING — afterwards it is back
              // to whatever it was doing before.
              //
              // MAIN THREAD ONLY, like the `tool_call` announce below and for
              // the same measured reason: a sub-agent's events arrive on this
              // same stream, and letting one rename the parent's activity was
              // already fixed once there.
              if (event.parentToolUseId !== undefined) {
                return;
              }
              if (event.phase === 'started') {
                this.partials.retire(runId, SINGLE_AGENT_NODE, null);
              }
              // Held for the summary line that may follow (see `compactions`);
              // what comes back is an EARLIER compaction that none followed.
              for (const row of compactions.rowsBefore(event, null)) {
                await this.persist(
                  em,
                  runId,
                  await this.seqs.reserve(runId),
                  row.kind,
                  row.role,
                  row.payload,
                );
                compactionRows += 1;
              }
              if (event.phase === 'finished') {
                this.compactionBaselines.set(runId, 'pending');
                // A compaction that said what it left behind has already
                // published it (the driver synthesizes a `context_progress`
                // from `postTokens`, which files itself on the row above). One
                // that did NOT has emptied the window and told nobody how far
                // — so the figure on the row now describes a conversation that
                // no longer exists, and the ring goes on showing it full.
                if (event.postTokens === null || event.postTokens <= 0) {
                  void this.forgetContext(runId);
                }
              }
              // ONE phrase, and it is the present-tense one. A `finished`
              // announce used to word itself by trigger ("compacted the
              // conversation", or "… to free up context") — a PAST-TENSE
              // sentence on a channel that means "what this run is doing right
              // now", and which the transcript draws as a spinning row with a
              // climbing clock. Reported against a `/compact` whose whole turn
              // is the compaction, so nothing came along to replace it: the row
              // read `⟳ compacted the conversation · 54s` directly under the
              // durable summary that already said it was over — "it's still
              // saying that the compact keeps working".
              //
              // Null is what `failed` already does, for the reason that applies
              // here too: afterwards the run is back to whatever it was doing,
              // and "Working…" is the honest standing phrase for that. Nothing
              // is lost with it — the CLI's own summary lands as a durable row
              // carrying the figures the phrase never had (`compactions`
              // below), which is both a better sentence and one that survives a
              // reload. Measured on the author's own database: 14 compactions,
              // 14 summary rows.
              this.announceActivity(
                runId,
                event.phase === 'started' ? COMPACTING_ACTIVITY : null,
              );
              return;
            }
            // Before the persist, so the row stops saying "Thinking…" as the
            // tool row lands rather than a write later.
            if (endsReasoningStretch(event)) {
              this.partials.endThinking(runId, SINGLE_AGENT_NODE, null);
            }
            if (event.type === 'turn_held') {
              // ABOVE the `mapEventToItem` gate below, and it has to stay
              // there: this event yields no ROW, so the `if (!mapped) return`
              // is exactly what it falls into. Placed after it, the tally never
              // counts anything and the phrase never appears — which is how the
              // first version of this branch was written.
              heldOnBackgroundWork = event.open;
              heldOnUnit = event.unit;
              // The agent has stopped talking, so nothing it was doing is still
              // true — a tool left open by a turn that ended is not running.
              openMainTools.clear();
              this.announceRunHold(
                runId,
                event.open,
                idleActivity(),
                event.unit,
              );
              return;
            }
            // Above the row gate for the same reason `turn_held` is: this is
            // bookkeeping the OFF-turn plane reads later, and a delegate whose
            // whole life fits inside its turn is bracketed only here.
            this.recordDelegateBracket(runId, event);
            this.recordShellBracket(runId, event);
            const kept = await this.withoutReturnedMessages(runId, event);
            const mapped = kept === null ? null : mapEventToItem(kept);
            if (!mapped) {
              return;
            }
            // The held compaction's row: stamped onto `mapped` when this is the
            // CLI's summary, else written on its own ahead of it — an automatic
            // compaction puts no summary on the stream at all, and used to leave
            // no trace in the transcript.
            for (const row of compactions.rowsBefore(event, mapped)) {
              await this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                row.kind,
                row.role,
                row.payload,
              );
              compactionRows += 1;
            }
            if (
              event.type === 'tool_call' &&
              event.parentToolUseId === undefined
            ) {
              // This chat's OWN tools. The `parentToolUseId` guard this branch
              // already applies is the delegate exclusion the durable count
              // needs too — a sub-agent has its own card, so folding its
              // toolbelt in here would report a fan-out's total as the chat's.
              turnToolCalls += 1;
              // What "running" actually means right now, for a badge the user
              // is not looking at.
              //
              // MAIN THREAD ONLY. A sub-agent's tool calls arrive on this same
              // stream, and announcing them renamed the parent run's activity
              // after work that is not the parent's — measured on a real
              // delegating turn, eight consecutive `running Bash` announces
              // that all belonged to two sub-agents. The transcript already
              // keeps their rows in their own blocks; this is the one channel
              // that still leaked them upward.
              //
              // What the badge shows instead is the phrase this same branch
              // announced when the delegating tool call started — waiting on
              // its sub-agents — which stands until the parent itself does
              // something else.
              openMainTools.set(event.id, {
                name: event.name,
                label: toolActivityLabel(
                  event.name,
                  event.input,
                  hostServerName,
                ),
              });
              if (isHostExecuteCall(hostServerName, event.name)) {
                this.openExecuteCalls.open(runId, event.id, event.input);
              }
              this.announceActivity(runId, runningToolActivity());
            }
            if (
              event.type === 'tool_result' &&
              event.parentToolUseId === undefined
            ) {
              // The tool is DONE, so stop saying it is running.
              //
              // Without this the phrase set above is never taken down: it is
              // only ever replaced by the NEXT tool call, so the last tool of a
              // turn keeps its present tense for as long as the turn lasts.
              // That is what put "running Read · 7m 57s" under a finished
              // answer on a turn held open by background work — a claim that
              // was false twice over, since the read had returned minutes
              // earlier and nothing was reading anything.
              //
              // Null rather than a phrase of its own: what the agent does
              // between tools is think, which is exactly what the run's own
              // "Working…" already says. Inventing "thinking" here would also
              // be a guess — the turn may equally be waiting on background work
              // it started.
              //
              // MAIN THREAD ONLY, on the same measured reason as the announce
              // above: a delegate's tool results arrive on this stream too, and
              // clearing on one would take down the parent's "running Agent"
              // while the delegation is still running.
              //
              // ...and only once this call's SIBLINGS have returned too. A
              // batch issued in one assistant message returns one result at a
              // time, so retiring the phrase on the first of them reports a
              // still-running `Edit` as idle — see `openMainTools`.
              openMainTools.delete(event.id);
              this.forgetExecuteCall(runId, event.id);
              this.announceActivity(
                runId,
                runningToolActivity() ?? idleActivity(),
              );
            }
            if (event.type === 'approval_request') {
              const isQuestion = isUserQuestion(
                adapter.getConfig().questionToolName,
                event.toolName,
              );
              if (!isQuestion && event.requiresUserInteraction === true) {
                // Flag-only drift: a tool we don't recognize as THE question
                // tool claims it needs the user. It stays on the approval path
                // (card, or the auto-approve below) so a future interactive
                // tool can never silently acquire a human gate it shouldn't
                // have — but the drift is loud. Mirrors the executor's warning.
                this.logger.warn(
                  `interactive control_request for unrecognized tool '${event.toolName}' on run ${runId} — kept on the approval path`,
                );
              }
              if (autoApproves(event.toolName, approvalMode, event.input)) {
                // The daemon-side stand-in for --dangerously-skip-permissions.
                // An auto chat spawns on the stdio dialogue ONLY so the
                // question channel survives (buildArgs), so every plain
                // permission is approved here with its input unchanged and no
                // transcript item — auto stays exactly as unattended as before.
                //
                // This reply is QUEUED, unlike the user-verdict path below: it
                // sits behind every pending DB write on the same `enqueue`
                // chain. `delivered` is false when the turn settled underneath
                // it, which is worth a line — a silent false here would look
                // like the agent ignoring its own approval.
                const delivered = handle.respondApproval(
                  event.id,
                  true,
                  event.input,
                );
                if (!delivered) {
                  this.logger.warn(
                    `run ${runId} auto-approval for '${event.toolName}' was not delivered — the turn had already settled`,
                  );
                }
                return;
              }
              if (runsReadOnly(run)) {
                handle.respondApproval(event.id, false, undefined);
                return;
              }
              const refusal = isQuestion
                ? await this.questionAttachments?.cliQuestionRefusal(runId, {
                    questions: event.questions,
                    hostQuestionToolReason:
                      adapter.getConfig().hostQuestionToolReason,
                    hostToolCallable: asksAgainWith() === 'geniro',
                  })
                : null;
              if (typeof refusal === 'string') {
                handle.respondApproval(
                  event.id,
                  false,
                  undefined,
                  undefined,
                  refusal,
                );
                return;
              }
              if (isQuestion && askingStopped()) {
                handle.respondApproval(event.id, false, undefined);
                return;
              }
              // The CLI is now parked waiting for a verdict. Persist the card
              // first (persist-then-emit, so the user sees it), then track it
              // under the chat's one synthetic member so the WS verdict
              // round-trip resolves it. If persisting the card FAILS the user
              // will never see it — so deny to unblock the parked CLI, letting
              // handle.done resolve and the finalizer record a clean failure
              // rather than hang forever on a verdict that can never arrive
              // (a parked ask-mode turn never exits on its own).
              //
              // The row, the entry and the verdict go by a CARD id rather than
              // `event.id`, which restarts with every process (cursor numbers
              // `n:0`, `n:1`, … per connection) and repeats when a settled
              // turn's request is re-offered to the next one. The renderer
              // keys verdicts and `unanswerable` rows by id across the whole
              // transcript, so a repeat drew the new card already answered or
              // already expired (`ApprovalRegistry.mintCardId`).
              const cardId = this.approvals.mintCardId(event.id);
              this.rememberCardId(runId, event.id, cardId);
              try {
                await this.persist(
                  em,
                  runId,
                  await this.seqs.reserve(runId),
                  mapped.kind,
                  mapped.role,
                  {
                    ...mapped.payload,
                    id: cardId,
                    ...(await threadCardFields(
                      this.runDao,
                      em,
                      hostServerName,
                      event.toolName,
                      event.input,
                    )),
                    ...(await this.questionAttachments?.cardFields(
                      runId,
                      mapped.payload.questions,
                    )),
                  },
                );
              } catch (err) {
                this.abandonRaising(cardId);
                handle.respondApproval(event.id, false, undefined);
                throw err;
              }
              if (isQuestion && askingStopped()) {
                this.withdrawnWhileRaising.add(cardId);
                handle.respondApproval(event.id, false, undefined);
              }
              if (await this.finishRaising(runId, cardId, event.toolName)) {
                return;
              }
              this.approvals.track({
                runId,
                memberId: SINGLE_AGENT_NODE,
                requestId: cardId,
                toolName: event.toolName,
                input: event.input,
                question: isQuestion,
                agentCall: true,
                respond: (allow, answer, pickedOptionId) => {
                  // A gateway grant is Geniro's to keep, not the CLI's: the
                  // CLI is answered with a one-time allow.
                  const optionId =
                    allow &&
                    this.mcpGrants?.grant(
                      runId,
                      event.toolName,
                      pickedOptionId,
                      undefined,
                      event.input,
                    ) === true
                      ? undefined
                      : pickedOptionId;
                  const { delivered, record } = deliverApprovalAnswer(
                    adapter,
                    event,
                    allow,
                    answer,
                    // Arity-preserving: a one-time verdict keeps the
                    // three-argument call it always made.
                    (input, option) =>
                      option === undefined
                        ? handle.respondApproval(event.id, allow, input)
                        : handle.respondApproval(
                            event.id,
                            allow,
                            input,
                            option,
                          ),
                    optionId,
                    asksAgainWith(),
                  );
                  // The entry is already out of the registry by the time this
                  // runs (resolve() deletes before responding), so re-reading it
                  // reports what is STILL open — nothing, unless this turn holds
                  // another card. Announced whether or not the verdict was
                  // delivered: an undeliverable one means the turn settled
                  // underneath the card, which is equally not-parked.
                  //
                  // …and it carries what the run goes BACK to doing, because
                  // the tool the user just approved announced itself before the
                  // card went up and will not announce itself again.
                  this.announceAwaiting(
                    runId,
                    runningToolActivity() ?? idleActivity(),
                  );
                  void this.noteUserActivity(runId);
                  if (delivered) {
                    enqueue(async () => {
                      await this.persist(
                        em,
                        runId,
                        await this.seqs.reserve(runId),
                        'approval_verdict',
                        null,
                        {
                          id: cardId,
                          allow,
                          ...record,
                        },
                      );
                    });
                  }
                  return delivered && chain;
                },
              });
              // Parked on the user — announced AFTER the track, so the registry
              // it reads already holds this card. Two things at once, and both
              // matter: the badge stops saying "running" (nothing will move
              // without the user, and a spinner in the sidebar of a chat they
              // are not looking at is the reported complaint), and the line
              // under it says which kind of answer is wanted.
              this.announceAwaiting(runId);
              // An approval_request is never terminal — nothing else to do.
              return;
            }
            const ending = terminalStatus(event);
            if (ending !== null) {
              await writeCarriedRows(ending === 'completed');
            }
            if (ending !== null && ending !== 'completed') {
              // Ahead of the ending's own row: the words came first.
              await this.fileUnfinishedMessage(em, runId);
            }
            if (ending !== null) {
              // Consumed by whichever terminal this turn ends on, so a Stop
              // can never outlive the turn it was pressed at.
              const stoppedByUser = this.stopsRequested.delete(runId);
              if (
                event.type === 'turn_cancelled' &&
                this.shuttingDown &&
                !stoppedByUser
              ) {
                // The DAEMON is going away, and that is what cancelled this
                // turn — not a Stop (see {@link shuttingDown}). So neither the
                // `turn_cancelled` row, which the transcript reads as the
                // user's Stop, nor the `cancelled` status is written: the run
                // stays `running`, and the next boot closes it as interrupted.
                // What the turn spent is the exception: no later row carries it.
                //
                // Counted as this turn's ending all the same, or the finalizer
                // would write the synthetic completion it keeps for a turn
                // that ended with no terminal event at all.
                sawTerminal = true;
                if (event.usage) {
                  await this.persist(
                    em,
                    runId,
                    await this.seqs.reserve(runId),
                    'turn_cancelled',
                    null,
                    interruptedSpendPayload(event.usage, {
                      memberId: null,
                      callId: null,
                    }),
                  );
                }
                this.logger.log(
                  `run ${runId}: turn ended by the daemon shutting down — left running for the next boot to close as interrupted`,
                );
                return;
              }
            }
            const heldForSummary = carriedRows?.holds(event, mapped) === true;
            if (!heldForSummary) {
              await this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                mapped.kind,
                mapped.role,
                {
                  ...mapped.payload,
                  ...this.partials.thoughtFields(
                    runId,
                    SINGLE_AGENT_NODE,
                    mapped.kind,
                    endsReasoningStretch(event),
                  ),
                },
              );
            }
            // ONLY a message retires the tail: it is the durable copy of the
            // very words being streamed. Retiring on any item would let a
            // terminal one (turn_cancelled/error) erase the tail a moment
            // before the finalizer flushes it — the text the user watched
            // would vanish from the replayed transcript.
            //
            // …and only the MAIN thread's message, which is the same rule
            // `text_delta` follows above. There is one tail per run and it
            // holds the words the user is watching appear; a DELEGATE's
            // message is the durable copy of text that was never in it, so
            // retiring on one threw away the head of a sentence the main
            // agent was still writing. That is the reported "it started
            // streaming messages, then cut off the first part and streamed
            // out the second one" — the bubble restarted mid-word, and the
            // whole message only appeared when its own durable row landed at
            // the end. The screenshot's turn had a sub-agent producing rows
            // throughout, which is exactly when it bites.
            if (
              mapped.kind === 'message' &&
              event.parentToolUseId === undefined
            ) {
              this.partials.retire(runId, SINGLE_AGENT_NODE, null);
              if (mapped.role === 'assistant') {
                // Straight off the mapped payload, which is the shape the row
                // is written from — no re-read, no second reading of what a
                // message IS.
                const text = (mapped.payload as { text?: unknown }).text;
                lastAgentText =
                  typeof text === 'string' && text.trim() !== ''
                    ? text
                    : lastAgentText;
              }
            }
            const status = terminalStatus(event);
            if (status === null) {
              // The row this turn just produced, tallied for `housekeeping`.
              // The compaction summary is identified by the MARKER stamped
              // above and never by its text: a CLI free to reword "This
              // session is being continued…" would silently stop matching.
              if (
                (mapped.payload as { compaction?: unknown }).compaction !==
                undefined
              ) {
                compactionRows += 1;
              } else if (
                !heldForSummary &&
                (mapped.kind !== 'message' || mapped.role !== 'user')
              ) {
                // The prompt that ASKED for the compaction is not work — it is
                // the user talking. Everything else the agent produced is.
                workRows += 1;
              }
            }
            // The turn's own time, read off rows written by now and read back by
            // the settle's announce: the wall clock for a turn the CLI did not
            // time (every ACP agent), the card time inside one it did.
            const measureTurn = async (): Promise<void> => {
              if (
                event.type === 'turn_complete' &&
                cliTurnDurationMs({ usage: event.usage }) === null
              ) {
                await this.catchUpWallWork(runId);
              } else if (endsCliTimedTurn(event)) {
                await this.catchUpHeldWork(runId);
              }
            };
            if (!status) {
              await measureTurn();
            } else {
              // What the settle SAYS, for whoever is not looking at this chat.
              // A failure speaks for itself; a completion is summarised by the
              // thread's answer, as its card shows it, which is the only text
              // that says "what happened" without opening the thread.
              const ending =
                status === 'completed'
                  ? await this.threadAnswers?.endingOf(runId)
                  : undefined;
              const said =
                status === 'cancelled' ||
                lastAgentText === null ||
                carriedCompacted
                  ? null
                  : (ending?.text ?? lastAgentText);
              const announce: RunStatusAnnounce = {
                summary: event.type === 'error' ? event.message : said,
                housekeeping:
                  ending?.quiet === true ||
                  carriedCompacted ||
                  (compactionRows > 0 && workRows === 0),
                answered: ending?.answered === true,
                hostTurn:
                  options.hostRow !== undefined &&
                  wakesOnMonitorProgress(options.hostRow) &&
                  (this.monitors?.stillRunning(runId).length ?? 0) > 0,
              };
              await this.setRunStatus(em, runId, status, announce, measureTurn);
              // Spent — the tally describes ONE turn, so anything arriving
              // after this ending is counted from zero rather than inheriting
              // a compaction that belonged to the turn before it.
              compactionRows = 0;
              workRows = 0;
              // Set only after the write succeeds: if it throws, the finalizer
              // still writes a synthetic completion rather than leaving 'running'.
              sawTerminal = true;
              settledStatus = status;
            }
          });
        },
        // This turn's answer for a request that arrives after it settles —
        // literally the same predicate the in-turn branch uses, so a tool call
        // cannot be judged one way inside the turn and the other way a moment
        // later. The registry installs it on EVERY turn, spawn or reuse, so the
        // posture is the one the user most recently chose rather than the one
        // the session was opened with.
        //
        // Everything else returns null, which HOLDS the request for the next
        // turn to adopt as an ordinary card, rather than refusing it. A refusal
        // reached the agent as the user's own "no" for a card nobody rendered —
        // which is how an `auto` chat came to report that it had lost write
        // access to the worktree.
        ({ toolName, input }) =>
          autoApproves(toolName, this.runPosture.get(runId), input)
            ? true
            : runsReadOnly(run)
              ? false
              : null,
        (event) => {
          const inFlight = this.offTurnInFlight.get(runId) ?? new Set();
          this.offTurnInFlight.set(runId, inFlight);
          const handle = (): Promise<void> =>
            this.handleBetweenTurnEvent(
              runId,
              adapter.getConfig().kind,
              cwd,
              configDir ?? null,
              event,
              owningSession,
            );
          if (startsLateWork(event)) {
            this.offTurnLateCalls.set(
              runId,
              (this.offTurnLateCalls.get(runId) ?? 0) + 1,
            );
          }
          const seen = this.offTurnLateCalls.get(runId) ?? 0;
          // Every other event starts at once: the handler takes some of its
          // ordering synchronously, in the order events arrive.
          const handled = (
            endsOffTurnStretch(event)
              ? Promise.allSettled([...inFlight]).then(() =>
                  (this.offTurnLateCalls.get(runId) ?? 0) === seen
                    ? handle()
                    : undefined,
                )
              : handle()
          ).catch((err: unknown) => {
            this.logger.error(
              `run ${runId} between-turn event failed: ${String(err)}`,
            );
          });
          inFlight.add(handled);
          void handled.finally(() => {
            inFlight.delete(handled);
            if (inFlight.size === 0) {
              this.offTurnInFlight.delete(runId);
              this.offTurnLateCalls.delete(runId);
            }
          });
        },
        // A chat HAS a card surface, so a request the posture above will not
        // decide is shown rather than held — see {@link raiseHeldApproval} for
        // the run that was lost to holding one.
        (event, respond) =>
          this.raiseHeldApproval(
            runId,
            adapter,
            event,
            respond,
            () => this.ownsSession(runId, owningSession),
            asksAgainWith,
          ),
        (session) => {
          owningSession = session;
        },
      );
      owningSession = this.sessions.peek(runId);
      this.registry.register(runId, handle);
      this.hostCallWaits?.turnStarted(runId, SINGLE_AGENT_NODE, handle);
      this.startStops.delete(runId);
      this.commandEndWakes?.turnStarted(chatWakeOwner(runId));
      // A Stop can arrive during the claim→register window, before there is
      // a session to close. The registry interrupts the newly registered turn;
      // retire its process as well so delegates cannot restart it afterwards.
      if (this.stopsRequested.has(runId)) {
        this.closeStoppedSession(runId);
      }
      // Only a session that came up has an agent to read them: after a failed
      // spawn they stay waiting for the next turn.
      if (threadMessages.length > 0 && owningSession !== null) {
        enqueue(async () => {
          await this.threadInbox?.markDelivered(
            runId,
            threadMessages.map((message) => message.id),
          );
          await this.persist(
            em,
            runId,
            await this.seqs.reserve(runId),
            'system',
            null,
            threadMessagesRow(threadMessages),
          );
        });
      }
      if (pullRequestNews !== null && owningSession !== null) {
        enqueue(async () => {
          await this.persist(
            em,
            runId,
            await this.seqs.reserve(runId),
            'system',
            null,
            pullRequestNews.row,
          );
          await this.pullRequestNews?.markTold(runId, pullRequestNews);
        });
      }
      // How a mid-turn approval change reaches THIS turn's own seam. The
      // closure variable above is what the auto-approve branch reads on every
      // `approval_request`, so telling the CLI alone would leave the daemon
      // half of the posture on the mode the turn started with — an `auto`
      // turn switched to `ask` would keep auto-approving even though the CLI
      // had begun asking.
      this.liveApproval.set(runId, (mode) => {
        // The CLI FIRST, and only adopt the mode it accepted. The reverse
        // order would move the daemon's own gate for a change the running
        // turn never received.
        if (!handle.setApprovalMode(mode)) {
          return false;
        }
        approvalMode = mode;
        // The run's posture moves with the turn's, so a mode changed mid-turn
        // still governs a request that arrives once this turn has settled.
        this.runPosture.set(runId, mode);
        return true;
      });

      /**
       * A holding CLI can end its turn while calls still wait on their cards:
       * its script or code mode yields the call back to the model, which was
       * told the answer arrives later. On a completed turn no such card is
       * closed with it: each becomes a deferred question of the run under its
       * own id, and the user's verdict starts a turn of its own.
       */
      const handOverQuestions = async (): Promise<void> => {
        if (settledStatus !== 'completed') {
          return;
        }
        for (const open of standingQuestions.unanswered()) {
          if (askingStopped()) {
            return;
          }
          await handOverQuestion(open);
        }
      };
      const handOverQuestion = async ({
        key,
        requestId,
      }: {
        key: string;
        requestId: string;
      }): Promise<void> => {
        const asked = askedCards.get(requestId);
        if (asked === undefined) {
          return;
        }
        const approval = this.approvals.abandon(runId, requestId);
        if (approval === null) {
          return;
        }
        const parked = standingQuestions.handOver(key);
        const outcome = await this.keepQuestionStanding(
          em,
          runId,
          asked,
          requestId,
        ).catch((err: unknown): HostQuestionOutcome => {
          this.logger.error(
            `run ${runId} could not keep its question standing: ${err instanceof Error ? err.message : String(err)}`,
          );
          return { status: 'unavailable', reason: TURN_ENDED_UNANSWERED };
        });
        if (outcome.status !== 'posted') {
          try {
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'unanswerable',
              null,
              unanswerablePayload(approval),
            );
          } catch (err) {
            this.logger.error(
              `run ${runId} unanswerable item write failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
        parked?.(
          outcome.status === 'posted'
            ? outcome
            : { status: 'unavailable', reason: TURN_ENDED_UNANSWERED },
        );
      };
      /** The answers no retry collected: with no ask left to take them, they go as the next message. */
      const sendHeldAnswers = (): void => {
        for (const { requestId, outcome } of standingQuestions.takeHeld()) {
          this.holdReply(runId, {
            text: deferredAnswerMessage(
              outcome.status === 'answered',
              outcome.status === 'answered' ? outcome.answer : undefined,
            ),
            answers: [requestId],
            settled: heldAnswers.get(requestId),
          });
        }
      };
      let endingWritten = (): void => undefined;
      const written = new Promise<void>((resolve) => {
        endingWritten = resolve;
      });
      const finalized = handle.done
        .then(async () => {
          await chain; // drain pending persists before finalizing
          if (sawTerminal && !eventHandlingFailed) {
            endingWritten();
          }
          // The turn that could put a question on screen is over: take the
          // asker down FIRST, so a call arriving during the rest of this
          // finalizer is refused outright rather than parked on a card the
          // sweep below is in the middle of closing. The reporter goes with
          // it, and for the same reason on its own terms — the persist chain
          // has just been drained, so a report landing after this point would
          // reserve a seq against a turn that has finished writing.
          disposeHostTools();
          sendHeldAnswers();
          await handOverQuestions();
          standingQuestions.sweep({
            status: 'unavailable',
            reason: TURN_ENDED_UNANSWERED,
          });
          for (const settle of [...outstandingPlans]) {
            settle({
              status: 'unavailable',
              reason: 'the turn ended before the plan was answered',
            });
          }
          for (const settle of [...outstandingProjectChanges]) {
            settle({
              status: 'unavailable',
              reason: 'the turn ended before the change was answered',
            });
          }
          for (const settle of [...outstandingPlugins]) {
            settle({
              status: 'unavailable',
              reason: 'the turn ended before the plugin was answered',
            });
          }
          for (const settle of [...outstandingResources]) {
            settle({
              status: 'unavailable',
              reason: 'the turn ended before the card was answered',
            });
          }
          // Sweep BEFORE the branches below — the failure path early-returns,
          // and a settled turn must never leave a pending card that no
          // verdict can ever reach. Each swept request is SAID so in the
          // transcript: dropping it silently is what left the card on screen
          // with live buttons that answer into nothing.
          const swept = this.approvals.sweepNode(runId, SINGLE_AGENT_NODE);
          if (swept.length > 0) {
            this.announceAwaiting(runId);
          }
          for (const approval of swept) {
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'unanswerable',
              null,
              unanswerablePayload(approval),
            ).catch((err: unknown) => {
              this.logger.error(
                `run ${runId} unanswerable item write failed: ${err instanceof Error ? err.message : String(err)}`,
              );
            });
          }
          // A turn that died mid-block leaves text the user WATCHED being
          // written but that no durable item covers. Persist it once, flagged,
          // so an afterSeq replay shows the same transcript they saw. The only
          // item row the live plane is ever allowed to create.
          await this.persistPartialTail(
            em,
            runId,
            this.partials.takeTail(runId, SINGLE_AGENT_NODE, null),
          );
          this.partials.clearRun(runId);
          // The turn is over, so nothing is being held for anything. Cleared
          // on EVERY settle path (the finalizer runs for a failure and a cancel
          // too), or a run that was held when it died would keep telling every
          // window that opens afterwards that its agent is idle and waiting.
          //
          // ANNOUNCED, not merely deleted, and that is the other half of the
          // same sentence. The map is what a later `GET /v1/chats` reads, so
          // deleting it fixed the SNAPSHOT and left every window already open
          // to learn the release from an event that was never sent — the hold
          // is only ever announced on its two transitions, so a client's copy
          // latches until something else happens to refetch the list.
          // REPORTED with a screenshot: a chat reading `⌛ working · waiting on
          // background work` while the daemon answered `holdingFor: 0`,
          // `shellsOpen: 0` for it, with no sub-agent and no command anywhere
          // on screen to account for the phrase. It also costs more than a
          // word: `held` is not settled, so the stale reading suppressed that
          // chat's turn-end notification and told the composer the agent was
          // idle.
          //
          // Only when there WAS a hold, on `recordShellBracket`'s rule: a
          // settle is the commonest event in the app, and a `holdingFor: 0` on
          // every one of them is a broadcast to every window restating what it
          // already believes.
          if (this.heldRuns.has(runId)) {
            this.announceRunHold(runId, 0, null);
          }
          this.heldRuns.delete(runId);
          if (eventHandlingFailed) {
            await writeCarriedRows(false).catch((err: unknown) => {
              this.logger.error(
                `run ${runId} held compaction messages write failed: ${err instanceof Error ? err.message : String(err)}`,
              );
            });
            const message = 'run event persistence failed';
            await this.setRunStatus(em, runId, 'failed').catch(
              (err: unknown) => {
                this.logger.error(
                  `run ${runId} failure-status write failed: ${err instanceof Error ? err.message : String(err)}`,
                );
              },
            );
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'error',
              null,
              { message },
            ).catch((err: unknown) => {
              this.logger.error(
                `run ${runId} terminal failure item write failed: ${err instanceof Error ? err.message : String(err)}`,
              );
            });
            this.restoreDeferredAwaiting(runId);
            return;
          }
          if (!sawTerminal) {
            // The turn ended with no terminal event (e.g. a clean exit with no
            // result line). Persist+emit a synthetic turn_complete so the client
            // always receives a terminal item and never wedges waiting for one.
            await writeCarriedRows(true);
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'turn_complete',
              null,
              { usage: null, stopReason: null },
            );
            await this.setRunStatus(
              em,
              runId,
              'completed',
              carriedCompacted ? { housekeeping: true } : undefined,
            ).catch((err: unknown) => {
              this.logger.error(
                `run ${runId} synthetic-completion status write failed: ${err instanceof Error ? err.message : String(err)}`,
              );
            });
            // A turn end no CLI timed, measured like any other — AFTER the
            // status write, which a cancel landing in between must not lose.
            await this.catchUpWallWork(runId);
            settledStatus = 'completed';
          }
          // Only a compaction that FINISHED re-bases the auto-compact rule. One
          // that was stopped or failed shrank nothing, and arming the baseline
          // anyway would measure the next turn at the same size and switch
          // auto-compaction off for exactly the conversation that needs it.
          if (geniroCommand && settledStatus === 'completed') {
            this.compactionBaselines.set(runId, 'pending');
          }
          // LAST, once the transcript is drained and the run's status is
          // final: this is the only step that destroys something (the CLI's
          // own conversation), so it must not run beside writes that could
          // still fail the turn.
          if (geniroCommand?.replacesSession === true) {
            await this.commitCarriedCompaction(
              em,
              runId,
              geniroCommand.name,
              settledStatus,
              lastAgentText,
            );
          }
          this.restoreDeferredAwaiting(runId);
        })
        .catch((err: unknown) => {
          this.logger.error(
            `run ${runId} turn finalize failed: ${String(err)}`,
          );
        });
      // Published so `delete` can wait for this turn's LAST write rather than
      // for its child's exit. Dropped on settle, and only if this exact turn is
      // still the tracked one — a fast follow-up turn must not have its
      // finalizer cleared by its predecessor's.
      this.finalizing.set(runId, finalized);
      const ending = Promise.race([written, finalized]);
      this.endings.set(runId, ending);
      void finalized.finally(() => {
        if (this.finalizing.get(runId) === finalized) {
          this.finalizing.delete(runId);
        }
        if (this.endings.get(runId) === ending) {
          this.endings.delete(runId);
        }
      });
      // On the TURN's end for a compaction done in place, so a later turn's
      // follow-ups are never refused on its account — but on the FINALIZER's
      // for one that replaces the session, which is not over until the summary
      // is committed and the process retired.
      void (
        geniroCommand?.replacesSession === true ? finalized : handle.done
      ).finally(releaseCompaction);
      // Every ending of the turn, failed finalizers included, and after the
      // compaction claim is gone: a verdict held behind this turn starts the
      // next one (`deliverOwnedCardVerdict`).
      void finalized.finally(() => {
        this.releaseHeldReplies(runId, settledStatus === 'cancelled');
        this.notifyTurnSettled(runId);
      });
      // After the finalizer rather than inside it: the claim this turn held
      // must be gone before `/compact` can take the run. A compaction turn
      // never re-arms it, or a conversation that stays over the threshold
      // would compact itself in a loop.
      if (!geniroCommand && options.resumeOnly !== true) {
        void finalized.then(() => this.autoCompactIfDue(runId));
      }
      // Dropped on the same settle, so a PATCH arriving after the turn ends
      // takes the plain persist-only path instead of writing into a dead
      // closure and reporting the change as live.
      void handle.done.finally(() => this.liveApproval.delete(runId));
      void handle.done.finally(() => this.terminals?.ended(runId, runId));
      // Attached to the FINALIZER, not to `handle.done`: the finalizer disposes
      // them itself, in order, after the persist chain drains — hanging this off
      // `handle.done` would run it first and move that teardown moment earlier
      // for every ordinary settle. What it covers is the finalizer failing
      // partway (`await chain` rejecting), where the registrations would
      // otherwise outlive the turn and leave the tools listed on the run's
      // endpoint with nothing able to serve them. `handle.done` itself never
      // rejects, per `AgentTurnHandle.done`.
      void finalized.finally(disposeHostTools);

      return sentWire;
    } catch (err) {
      // Failed before the handle took over the slot's lifecycle — drop the claim
      // so the run is not wedged as permanently busy, and take the host tools
      // down with it: `startTurn` can throw synchronously, and nothing else
      // would ever unregister them.
      disposeHostTools();
      dropKeptOnFailedStart();
      let gone: ConflictException | null = null;
      if (openingWire !== null && err instanceof WaitAbortedError) {
        try {
          gone = await this.goneWhileStarting(runId);
          // Its sender was answered as the wait began, so an archive ends it as a Stop does.
          if (
            gone === null ||
            (waitedForTerminal && gone.errorCode === 'RUN_ARCHIVED')
          ) {
            const notSent =
              heldMessageId === null
                ? null
                : mapEventToItem({
                    type: 'follow_up_dropped',
                    deliveryIds: [heldMessageId],
                  });
            if (heldMessageId !== null && notSent !== null) {
              await this.itemDao.markUndelivered(runId, heldMessageId);
              await this.persist(
                em,
                runId,
                await this.seqs.reserve(runId),
                notSent.kind,
                notSent.role,
                notSent.payload,
              );
            }
            await this.persist(
              em,
              runId,
              await this.seqs.reserve(runId),
              'turn_cancelled',
              null,
              { reason: 'stopped before the agent started' },
            );
            await this.setRunStatus(em, runId, 'cancelled');
            endFailedStart(true);
            return openingWire;
          }
        } catch (stopErr) {
          this.logger.error(
            `run ${runId} stop-before-start write failed: ${stopErr instanceof Error ? stopErr.message : String(stopErr)}`,
          );
        }
      }
      // No terminal row stands behind this settle. While a window shows the
      // run working, the flag is what ends that state in every window, not
      // only the one that sent; a send refused over a settled run changed no
      // window's state and is answered by its own error.
      // A host turn that never started leaves the run as it found it: its
      // delivery tries again, and says in the transcript if it gives up.
      const hostTurn = options.hostRow !== undefined;
      const withdrawn =
        err instanceof ConflictException && err.errorCode === SEND_WITHDRAWN;
      const settleTo =
        !hostTurn && !withdrawn
          ? 'failed'
          : !wroteRunning
            ? null
            : isTerminalRunStatus(statusBefore)
              ? statusBefore
              : 'failed';
      if (settleTo !== null) {
        await this.setRunStatus(em, runId, settleTo, {
          ...(shownWorking ? { noTerminalItem: true } : {}),
          ...(hostTurn ? { hostTurn: true } : {}),
        }).catch((statusErr: unknown) => {
          this.logger.error(
            `run ${runId} start-failure status write failed: ${statusErr instanceof Error ? statusErr.message : String(statusErr)}`,
          );
        });
      }
      endFailedStart();
      throw gone ?? err;
    }
  }

  /**
   * The refusal for a turn whose chat was deleted or archived while it was
   * starting, or null. The row is read FIRST: the sets catch an act still in
   * flight and are read after the last await, the row one already finished.
   */
  private async goneWhileStarting(
    runId: string,
  ): Promise<ConflictException | null> {
    const current = await this.runDao.getById(runId, this.em.fork());
    if (this.deleting.has(runId) || current === null) {
      return new ConflictException(
        'RUN_DELETING',
        'this chat was deleted while the turn was starting',
      );
    }
    if (this.archiving.has(runId) || current.archivedAt !== null) {
      return new ConflictException(
        'RUN_ARCHIVED',
        'this chat was archived while the turn was starting',
      );
    }
    return null;
  }

  /**
   * This chat's threshold as a TURN carries it — what the CLI is told so it
   * compacts itself before the window fills, rather than waiting for the turn
   * to end (see `AdapterConfig.autoCompact`).
   *
   * The window is this conversation's own last reading, live first and the row
   * behind it — the same pair {@link autoCompactIfDue} judges on, so the two
   * rules can never disagree about how full the window is. Before any turn has
   * reported one, the model's known window stands in (`firstTurnWindow`), or
   * null when nothing knows it.
   */
  private async turnAutoCompact(
    run: Run,
    agent: AgentKind,
    model: string | null,
    configDir: string | null,
    contextWindow: string | null,
  ): Promise<TurnAutoCompact | null> {
    if (run.autoCompactPercent === null) {
      return null;
    }
    const window =
      this.contexts.read(run.id)?.window ??
      run.contextWindowTokens ??
      (await firstTurnWindow(
        this.adapterFor(agent),
        this.partials,
        model,
        configDir,
        contextWindow,
      ));
    return {
      percent: run.autoCompactPercent,
      windowTokens: window !== null && window > 0 ? window : null,
    };
  }

  /**
   * Compact a chat whose settled turn left its context at or over the run's
   * auto-compact threshold.
   *
   * It sends the adapter's own `/compact` through {@link sendMessage}, exactly
   * as if the user had typed it, so the compaction commits, reports and
   * refuses the same way a typed one does — including losing the race to a
   * message the user sent first, which is fine: the next settle checks again.
   * Never while a card waits that its turn would retire unanswered.
   */
  private async autoCompactIfDue(runId: string): Promise<void> {
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      if (
        !run ||
        run.status !== 'completed' ||
        run.archivedAt !== null ||
        run.autoCompactPercent === null ||
        !run.agentKind ||
        this.registry.has(runId) ||
        this.awaitsCardAnswer(runId) ||
        this.adapterFor(run.agentKind).geniroCommandFor(
          AUTO_COMPACT_COMMAND,
        ) === null
      ) {
        return;
      }
      const live = this.contexts.read(runId);
      const reading = {
        tokens: live?.tokens ?? run.contextTokens,
        window: live?.window ?? run.contextWindowTokens,
      };
      const baseline = this.compactionBaselines.get(runId);
      if (baseline === 'pending') {
        // Only a turn that reported no reading of its own reaches this — the
        // baseline is normally taken by the first reading after a compaction
        // (see `compactionBaselines`). With nothing measured since, the last
        // known size is the best answer, and nothing has shown regrowth.
        if (reading.tokens !== null) {
          this.compactionBaselines.set(runId, reading.tokens);
        }
        return;
      }
      if (!autoCompactDue(run.autoCompactPercent, reading, baseline ?? null)) {
        return;
      }
      // Sent FIRST: a message the user sent a moment earlier can still win the
      // claim, and a note written ahead of that refusal would announce a
      // compaction that never ran.
      await this.sendMessage(runId, AUTO_COMPACT_COMMAND, [], {
        autoCompaction: true,
      });
      // Its own catch: the compaction is already running by now, so a failed
      // note must not be reported as a compaction that never started.
      const notice = autoCompactNotice(run.autoCompactPercent, reading);
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'system',
        null,
        { message: notice, severity: 'info' },
      ).catch((err: unknown) => {
        this.logger.warn(
          `run ${runId} auto-compaction note write failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    } catch (err) {
      this.logger.warn(
        `run ${runId} auto-compaction did not start: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Finish a compaction geniro performed ITSELF: drop the CLI's conversation
   * and put the summary aside for the turn that replaces it.
   *
   * Two writes and they are ordered, because only one order is recoverable. The
   * summary is stored FIRST: a daemon that dies between them leaves a run whose
   * session is intact and whose next turn carries the summary as well — a
   * conversation that repeats itself, which is untidy. The reverse leaves a
   * dropped session with nothing to carry, which is the conversation gone.
   *
   * A turn that did not COMPLETE, or completed saying nothing, commits neither
   * and says so. That covers the cases that matter: the user pressed Stop
   * partway through the summary, the CLI failed, the agent answered with
   * whitespace. Destroying the conversation on the strength of any of those
   * buys the user nothing and costs them everything they were working on — so
   * the compaction is ABANDONED, in a transcript row rather than silently,
   * because the user asked for something and is entitled to know it did not
   * happen. A compaction that commits is told by the summary's own row, written
   * as its turn ended (`CarriedCompactionRows`).
   */
  private async commitCarriedCompaction(
    em: EntityManager,
    runId: string,
    commandName: string,
    settledStatus: RunStatus | null,
    summary: string | null,
  ): Promise<void> {
    const carried = summary?.trim() ?? '';
    if (settledStatus !== 'completed' || carried === '') {
      await this.persist(
        em,
        runId,
        await this.seqs.reserve(runId),
        'system',
        null,
        {
          message: abandonedCompactionNotice(
            commandName,
            settledStatus === 'completed',
          ),
          // A WARNING, and the one of the pair that is: the user asked for
          // something and it did not happen.
          severity: 'warning',
        },
      ).catch((err: unknown) => {
        this.logger.error(
          `run ${runId} abandoned-compaction note failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
      return;
    }
    await this.runDao.setPendingContext(runId, carried, em);
    await this.nodeStateDao.clearSessionId(runId, SINGLE_AGENT_NODE, em);
    this.bus.publishRunStatus({ runId, status: null, sessionStarted: false });
    // Clearing the id is not enough on a KEPT process: a later turn is opened
    // on the session it already holds, so the summary would be sent into the
    // very conversation it replaced and the window would never shrink.
    this.sessions.retire(runId, 'its conversation was compacted');
    // The conversation this run's context figure was measured on has just been
    // DISCARDED — the next turn opens a fresh session carrying the summary
    // above. REPORTED as "после компакта кружочек не обновляется, он всё ещё
    // так же заполнен": nothing reports a smaller window here, because there
    // is nothing yet to report on, so the pre-compaction reading stood as the
    // newest thing the run knew. There is no replacement figure to write —
    // see {@link RunDao.forgetContext}. The registry's count goes with the
    // stored one: it is what the status announce stamps onto the row, so a
    // count left there put the pre-compaction figure back on the ring one event
    // later. The CLI path (`forgetContext` above) clears both for the same reason.
    this.contexts.forgetTokens(runId);
    await this.runDao.forgetContext(runId, em);
  }

  /**
   * Hand a message to the turn that is ALREADY running, or refuse so the
   * caller can queue it.
   *
   * The order is deliberate and is the whole safety of this path: the CLI gets
   * the message FIRST, and only a delivery it confirmed is written to the
   * transcript. Persisting first and then failing to deliver would leave a user
   * message on screen that no agent ever received — the silent failure this is
   * meant to replace — while the reverse loses at worst a transcript row for a
   * message the agent is demonstrably answering.
   *
   * A refusal is a plain RUN_BUSY, identical to the one the claim used to
   * throw, so a CLI with no mid-turn channel needs no special handling
   * anywhere above: the renderer queues it and drains on settle exactly as
   * before.
   */
  private async deliverIntoRunningTurn(
    runId: string,
    text: string,
    images: SendMessageImage[],
    backgroundWork?: FollowUpBackgroundWork,
    joined?: { row: HostRowWire; deliveryId: string },
    storedText?: string,
    {
      withheld,
      resends,
      beforeHandOff,
      typedAt,
      byGeniro,
    }: SendExtras & { withheld?: boolean } = {},
  ): Promise<ItemWire> {
    const busy = new ConflictException(
      'RUN_BUSY',
      "the agent can't take a message in this turn right now — it goes out when the turn ends",
    );
    // Null for a run that is only CLAIMED — reserved microseconds ago by a
    // concurrent send, with no process to write to yet.
    const handle = this.registry.runningHandle(runId);
    if (!handle) {
      throw busy;
    }
    const cancels = handle.subagentsAFollowUpCancels?.() ?? 0;
    if (backgroundWork === 'ask' && cancels > 0) {
      throw subagentsWouldBeCancelled(cancels);
    }
    // Written before the send because the payload the adapter builds reads
    // these files. A delivery that then fails leaves them unreferenced under
    // the run's own attachments directory, which its teardown removes wholesale
    // — the same place a failed first-turn send already leaves them.
    const attachments = images.map((image) =>
      this.attachments.save(runId, image.mediaType, image.data),
    );
    // Names this row to the turn: a driver that accepts the message but never
    // gets it to the agent reports it by this id (`follow_up_dropped`), and the
    // renderer pairs that report back to the row through the same key.
    // TWIN PARSER: `apps/ui/src/renderer/chats/not-sent-messages.ts` reads the
    // row's `deliveryId`; rename it on both sides.
    const deliveryId = joined?.deliveryId ?? randomUUID();
    beforeHandOff?.();
    const delivered = handle.sendUserMessage({
      text,
      images: attachments.map((attachment) => ({
        path: this.attachments.pathOf(runId, attachment.id),
        mediaType: attachment.mediaType,
      })),
      deliveryId,
      fromUser: joined === undefined,
      ...(backgroundWork === 'cancel' ? { cancelBackgroundWork: true } : {}),
    });
    if (!delivered) {
      throw busy;
    }
    if (joined === undefined) {
      this.userQuestions.forgetAnswers(runId, SINGLE_AGENT_NODE);
    }
    if (joined !== undefined) {
      return this.persist(
        this.em.fork(),
        runId,
        await this.seqs.reserve(runId),
        'system',
        null,
        joined.row,
      );
    }
    // The other write that changes no status: a follow-up joins a turn that is
    // already `running`, so without this the row keeps the timestamp of when
    // that turn began and the thread the user is typing in sinks past ones they
    // have not touched.
    void this.noteUserActivity(runId);
    const em = this.em.fork();
    // Its OWN seq, allocated now: the follow-up belongs after everything the
    // turn has already written, not at the position it would have had when the
    // user pressed send.
    //
    // From the run's ALLOCATOR, never from `maxSeq`. This is the exact seam
    // the duplicate-seq defect lived in: the turn running underneath this call
    // holds reservations the table cannot show, so a database read handed this
    // message the number the turn had already claimed for its next item — and
    // the renderer, which de-dupes by seq, then dropped whichever arrived
    // second. That was reliably the agent's reply, which is why the reported
    // symptom was "it deletes its last message".
    const seq = await this.seqs.reserve(runId);
    return this.persist(em, runId, seq, 'message', 'user', {
      text: storedText ?? text,
      ...literalMark({ text, storedText }),
      ...(attachments.length > 0 ? { images: attachments } : {}),
      ...withheldMark(storedText ?? text, withheld),
      ...(typedAt === undefined ? {} : { typedAt }),
      ...(byGeniro === true ? { byGeniro: true } : {}),
      ...(resends === undefined ? {} : { resends }),
      deliveryId,
      readReported: true,
      // NOT stamped with how it was sent. A `midTurn: true` flag used to ride
      // here so the renderer could caption the row ("Sent into the turn already
      // running — the agent picks this up when its current step finishes"),
      // explaining why a message written behind a long tool call sits there
      // while the live row goes on naming the tool that was already running.
      // The caption was reported as noise under every such message and removed,
      // and the flag went with it rather than staying as a key nothing reads —
      // a payload key with no reader is indistinguishable from one whose reader
      // was lost. Bringing the explanation back means bringing both back.
    });
  }

  /**
   * Offer `ask_user_question` once the turn is over, for what the CLI does by
   * itself: no turn holds the call, so the card stands and the answer starts
   * the next one. Kept beside {@link keptHostTools}, whose end is its own.
   */
  private keepAsker(runId: string): void {
    const kept = this.keptHostTools.get(runId);
    if (
      kept === undefined ||
      this.userQuestions.canAsk(runId, SINGLE_AGENT_NODE)
    ) {
      return;
    }
    const asker: HostQuestionAsker = async (
      questions,
      title,
      _signal,
      artifacts = [],
      origin,
      reply = null,
    ) =>
      this.sessions.peek(runId) === null
        ? { status: 'unavailable', reason: 'this chat was stopped' }
        : this.askUserDeferred(
            this.em.fork(),
            runId,
            StandingQuestions.keyFor(title, questions),
            questions,
            title,
            artifacts,
            origin,
            () => this.userQuestions.stopped(asker),
            reply,
          );
    kept.push(this.userQuestions.register(runId, SINGLE_AGENT_NODE, asker));
  }

  /** Take a chat's kept host tools down — see {@link keptHostTools}. */
  private dropKeptHostTools(runId: string): void {
    for (const dispose of this.keptHostTools.get(runId) ?? []) {
      dispose();
    }
    this.keptHostTools.delete(runId);
    this.openExecuteCalls.forget((key) => key === runId);
    this.joinedLateResults.delete(runId);
  }

  private forgetExecuteCall(runId: string, callId: string): void {
    this.openExecuteCalls.close(runId, callId);
  }

  /**
   * What a chat lends a code-mode script (`CodeModeSink`): its CLI's limits,
   * `decide` — the run's own approval rule — its row writer, and its next
   * message for a call the script stopped waiting on.
   */
  private codeModeSinkOf(
    runId: string,
    adapter: AgentAdapter,
    cwd: string | null,
    decide: (toolName: string, input: unknown) => boolean | null,
    policy: () => CodeModeCallerPolicy,
  ): CodeModeSink {
    return {
      toolCallDeadlineMs: () => adapter.getConfig().mcp.toolCallDeadlineMs,
      toolOutputLimitChars: () => adapter.getConfig().mcp.toolOutputLimitChars,
      decide: (_caller, toolName, input) => decide(toolName, input),
      persist: async (_caller, kind, role, payload) =>
        (
          await this.persist(
            this.em.fork(),
            runId,
            await this.seqs.reserve(runId),
            kind,
            role,
            payload,
          )
        ).seq,
      announceAwaiting: () => this.announceAwaiting(runId),
      openExecuteCall: (_caller, code) =>
        this.openExecuteCalls.claim(runId, code),
      awaitExecuteCall: (_caller, code) =>
        this.openExecuteCalls.claimWithin(
          runId,
          code,
          adapter.getConfig().mcp.callAnnouncedWithinMs ?? 0,
        ),
      deliverLater: async (caller, text, tool) => {
        const hostWakes = this.hostWakes;
        if (hostWakes === undefined) {
          await this.sendMessage(runId, text);
          return;
        }
        const wake = (): void => {
          hostWakes.publish(
            lateResultWake(
              {
                runId,
                memberId: SINGLE_AGENT_NODE,
                conversationId: null,
                caller,
                target: 'chat',
              },
              text,
              tool,
            ),
          );
        };
        if (!joinsRunningTurn(adapter.getConfig().followUp)) {
          wake();
          return;
        }
        const deliveryId = randomUUID();
        const joined =
          this.joinedLateResults.get(runId) ?? new Map<string, () => void>();
        joined.set(deliveryId, wake);
        this.joinedLateResults.set(runId, joined);
        try {
          await this.sendMessage(runId, text, [], {
            joinOnly: true,
            hostRow: lateResultRow(tool, text, false),
            deliveryId,
          });
        } catch (err) {
          joined.delete(deliveryId);
          if (
            !(err instanceof ConflictException) ||
            (err.errorCode !== 'RUN_NOT_RUNNING' &&
              err.errorCode !== 'RUN_BUSY')
          ) {
            throw err;
          }
          wake();
        }
      },
      lateResultJoinsTurn: () => joinsRunningTurn(adapter.getConfig().followUp),
      betweenTurns: () => !this.registry.has(runId),
      turnOf: () => this.registry.runningHandle(runId),
      folder: () => cwd,
      scratchpad: () => this.sessions.peek(runId)?.scratchpad ?? null,
      policy,
    };
  }

  /**
   * Install a chat's host tools that hold nothing of the turn — see
   * {@link keptHostTools}. Out here, off the turn's own scope, so a sink kept
   * past it cannot close over anything of it: each row is written on a fork of
   * its own.
   */
  private keepHostTools(
    runId: string,
    agentName: string,
    toolCallDeadlineMs: number,
  ): void {
    this.dropKeptHostTools(runId);
    /**
     * geniro's own chart channel: the tool hands over an already-parsed chart,
     * this writes the one row the card is drawn from. Nothing is parked — the
     * agent waits only on the row being durable, which is also what keeps the
     * receipt honest. What the render tools share is the SINK contract,
     * {@link HostSinkBroker}; the item kind, payload and receipt counts are
     * each tool's own.
     */
    const drawChart = async (
      chart: HostChart,
      origin?: RowOrigin,
    ): Promise<HostChartOutcome> => {
      try {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'show_chart',
          null,
          this.attributeCard(runId, chart, origin),
        );
      } catch (err) {
        // Logged here and kept here, for the reason spelled out above: a
        // persist failure names an absolute database path, and the string
        // this returns is handed to a model whose provider is off this
        // machine.
        this.logger.error(
          `run ${runId} could not persist a chart: ${err instanceof Error ? err.message : String(err)}`,
        );
        return failedInside('the transcript row could not be written');
      }
      return {
        status: 'drawn',
        series: chart.series.length,
        // The labels ARE the points: every series was aligned to them at the
        // reader, so this is the x-axis length rather than any one series'.
        points: chart.labels.length,
      };
    };
    /**
     * geniro's own scorecard channel — {@link drawChart}'s twin, and its
     * structural copy for the reason spelled out there: what the drawing
     * tools share is the SINK contract, which `HostSinkBroker` already holds,
     * while the item kind, the payload and the receipt's count belong to each
     * tool alone.
     */
    const drawMetrics = async (
      metrics: HostMetrics,
      origin?: RowOrigin,
    ): Promise<HostMetricsOutcome> => {
      try {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'show_metrics',
          null,
          this.attributeCard(runId, metrics, origin),
        );
      } catch (err) {
        // Logged here and kept here, like its siblings: a persist failure
        // names an absolute database path, and the string this returns is
        // handed to a model whose provider is off this machine.
        this.logger.error(
          `run ${runId} could not persist a scorecard: ${err instanceof Error ? err.message : String(err)}`,
        );
        return failedInside('the transcript row could not be written');
      }
      return { status: 'drawn', count: metrics.metrics.length };
    };
    /**
     * geniro's own comparison channel — the third of the drawing twins, and
     * its structural copy for the reason spelled out at {@link drawChart}.
     */
    const drawComparison = async (
      comparison: HostComparison,
      origin?: RowOrigin,
    ): Promise<HostComparisonOutcome> => {
      try {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'show_comparison',
          null,
          this.attributeCard(runId, comparison, origin),
        );
      } catch (err) {
        // Logged here and kept here, like its siblings: a persist failure
        // names an absolute database path, and the string this returns is
        // handed to a model whose provider is off this machine.
        this.logger.error(
          `run ${runId} could not persist a comparison: ${err instanceof Error ? err.message : String(err)}`,
        );
        return failedInside('the transcript row could not be written');
      }
      return {
        status: 'drawn',
        options: comparison.options.length,
        criteria: comparison.criteria.length,
      };
    };
    /**
     * geniro's own gallery channel — the fourth drawing twin, and its
     * structural copy for the reason spelled out at {@link drawChart}.
     *
     * What is NOT copied is any reading of the files: this stores the paths
     * the gallery names — the agent's, or the files a URL was downloaded to
     * before the call reached here — and nothing else. The renderer fetches
     * each one over
     * the image route, which owns the guards, so a picture that has since
     * moved or was never there costs one broken tile rather than a failed
     * call — and the agent is told the row landed, which is the only thing
     * this step actually did.
     */
    const drawGallery = async (
      gallery: HostGallery,
      origin?: RowOrigin,
    ): Promise<HostGalleryOutcome> => {
      try {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'show_gallery',
          null,
          this.attributeCard(runId, gallery, origin),
        );
      } catch (err) {
        // Logged here and kept here, like its siblings: a persist failure
        // names an absolute database path, and the string this returns is
        // handed to a model whose provider is off this machine.
        this.logger.error(
          `run ${runId} could not persist a gallery: ${err instanceof Error ? err.message : String(err)}`,
        );
        return failedInside('the transcript row could not be written');
      }
      return { status: 'drawn', images: gallery.images.length };
    };
    /**
     * geniro's own artifact channel — the agent publishing a page it wrote.
     *
     * Unlike its five drawing siblings this one STORES before it persists,
     * and the order is load-bearing in the same direction persist-then-emit
     * is: the row advertises a page, so the page has to exist before any
     * reader can be told about it. A store failure therefore returns without
     * writing a row at all, where a row written first would name a document
     * the artifact route answers 404 for, permanently, in the scrollback.
     *
     * The row carries the DESCRIPTOR and never the html — the same split the
     * gallery makes, for a sharper version of the same reason. A transcript
     * is replayed whole on every reopen, and a conversation that published a
     * handful of 512KB pages would otherwise pay for all of them on every
     * load, forever.
     */
    const publishArtifact = async (
      artifact: HostArtifact,
      _caller: string,
      origin?: RowOrigin,
    ): Promise<HostArtifactOutcome> => {
      const stored = await this.artifactStore.publish(runId, artifact);
      if (!stored.ok) {
        return {
          status: 'rejected',
          reason: stored.reason,
          ...(stored.failure === undefined ? {} : { failure: stored.failure }),
        };
      }
      const row = hostArtifactRowOf(stored.stored, artifact);
      try {
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'show_artifact',
          null,
          this.attributeCard(runId, row, origin),
        );
      } catch (err) {
        // Logged here and kept here, like its siblings: a persist failure
        // names an absolute database path, and the string this returns is
        // handed to a model whose provider is off this machine.
        this.logger.error(
          `run ${runId} could not persist an artifact: ${err instanceof Error ? err.message : String(err)}`,
        );
        return failedInside('the transcript row could not be written');
      }
      return publishedOutcomeOf(stored.stored);
    };
    const actionContext = {
      runId,
      rowNodeId: null,
      publisher: { nodeId: SINGLE_AGENT_NODE, conversationId: '' },
    };
    const recording = {
      persistItem: async (
        _memberId: string | null,
        kind: ItemKind,
        role: string | null,
        payload: unknown,
      ) =>
        this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          kind,
          role,
          payload,
        ),
      recorder: () => ({
        memberId: SINGLE_AGENT_NODE,
        conversationId: null,
        callId: null,
      }),
      compacting: () => this.compactingRuns.has(runId),
    };
    const surfaces = this.surfaces;
    const drawUi: SurfaceDrawer | null =
      surfaces === undefined
        ? null
        : (call, _caller, stop, origin) =>
            surfaces.draw(
              runId,
              {
                memberId: SINGLE_AGENT_NODE,
                conversationId: null,
                callId: null,
                agentLabel: null,
              },
              call,
              async (payload) =>
                (
                  await this.persist(
                    this.em.fork(),
                    runId,
                    await this.seqs.reserve(runId),
                    'show_ui',
                    null,
                    this.attributeCard(runId, payload, origin),
                  )
                ).seq,
              stop,
            );
    this.keptHostTools.set(runId, [
      ...(this.surfaceSinks === undefined || drawUi === null
        ? []
        : [this.surfaceSinks.register(runId, SINGLE_AGENT_NODE, drawUi)]),
      this.charts.register(runId, SINGLE_AGENT_NODE, drawChart),
      this.metrics.register(runId, SINGLE_AGENT_NODE, drawMetrics),
      this.comparisons.register(runId, SINGLE_AGENT_NODE, drawComparison),
      this.galleries.register(runId, SINGLE_AGENT_NODE, drawGallery),
      this.artifacts.register(runId, SINGLE_AGENT_NODE, publishArtifact),
      this.notices.register(runId, SINGLE_AGENT_NODE, recording),
      ...(this.browser === undefined
        ? []
        : [
            this.browser.register(
              runId,
              SINGLE_AGENT_NODE,
              this.browserSinkOf(
                this.browser,
                runId,
                agentName,
                toolCallDeadlineMs,
              ),
            ),
          ]),
      this.actionSinks.register(runId, SINGLE_AGENT_NODE, {
        publish: (input, _caller, origin) =>
          this.actionPublisher.publish(actionContext, input, origin),
        remove: (actionId) =>
          this.actionPublisher.remove(actionContext, actionId),
      }),
      ...[this.runOutcomes, this.milestones]
        .filter((broker) => broker !== undefined)
        .map((broker) => broker.register(runId, SINGLE_AGENT_NODE, recording)),
      ...(this.flags === undefined
        ? []
        : [
            this.flags.register(runId, SINGLE_AGENT_NODE, {
              raiser: () => ({
                memberId: SINGLE_AGENT_NODE,
                conversationId: null,
                callId: null,
                agentKind: null,
                model: null,
              }),
            }),
          ]),
    ]);
  }

  /**
   * A dropped follow-up that was a late script result wakes the agent for it
   * instead, and one that was a message from another thread goes back to the
   * mailbox under one info row; the event is left with what the user wrote
   * themselves: null when nothing is left to report as not sent.
   */
  private async withoutReturnedMessages(
    runId: string,
    event: AgentEvent,
  ): Promise<AgentEvent | null> {
    if (event.type !== 'follow_up_dropped') {
      return event;
    }
    const lateResults = this.joinedLateResults.get(runId);
    const rewoken = event.deliveryIds.filter(
      (id) => lateResults?.has(id) === true,
    );
    for (const id of rewoken) {
      lateResults?.get(id)?.();
      lateResults?.delete(id);
    }
    const dropped =
      rewoken.length === 0
        ? event
        : {
            ...event,
            deliveryIds: event.deliveryIds.filter(
              (id) => !rewoken.includes(id),
            ),
          };
    if (dropped.deliveryIds.length === 0) {
      return null;
    }
    if (!this.threadInbox) {
      return dropped;
    }
    const returned = await this.threadInbox.returnDropped(dropped.deliveryIds);
    if (returned.deliveryIds.length === 0) {
      return dropped;
    }
    await this.persist(
      this.em.fork(),
      runId,
      await this.seqs.reserve(runId),
      'system',
      null,
      threadMessageReturnedRow(returned.titles),
    );
    const left = dropped.deliveryIds.filter(
      (id) => !returned.deliveryIds.includes(id),
    );
    return left.length === 0 ? null : { ...dropped, deliveryIds: left };
  }

  /**
   * Stamp a render-family card with the delegate that drew it, whenever the
   * turn can say which one that is.
   *
   * These rows are written by the host-tool sinks rather than by
   * `mapEventToItem`, which is where every OTHER row gets its
   * `parentToolUseId` — so without this they arrive attributed to the main
   * thread.
   *
   * WHETHER a delegate can be named is the turn's judgment and not this
   * service's: {@link AgentTurnHandle.attributableDelegate} owns the conditions
   * and answers null the moment any of them fails.
   *
   * TWIN PARSER: the renderer reads this key back in
   * `apps/ui/src/renderer/chats/subagent-payload.ts` (`subagentIdOf`), which
   * files the card under that thread. The payload crosses the wire as
   * `z.unknown()`, so nothing generated spans the seam and a rename on either
   * side compiles clean.
   */
  private attributeCard<T extends object>(
    runId: string,
    payload: T,
    origin?: RowOrigin,
  ): T & { parentToolUseId?: string; scriptCallId?: string } {
    const delegate =
      this.registry.runningHandle(runId)?.attributableDelegate() ?? null;
    const tagged = { ...payload, ...originFields(origin) };
    return delegate === null
      ? tagged
      : { ...tagged, parentToolUseId: delegate };
  }

  /**
   * Say in the transcript when a turn started without servers geniro's own
   * reading says are connected — and clear the record that held them back
   * (`AgentMcpService.observeTurnServers`). Unawaited: the report is the turn's
   * own housekeeping, and the note may land a row or two after it.
   */
  private noteMcpMismatch(
    runId: string,
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
    servers: readonly AgentMcpServer[],
    loadout: McpTurnLoadout | null,
  ): void {
    if (this.agentMcp === undefined) {
      return;
    }
    void this.agentMcp
      .turnMismatchNotice(agent, cwd, configDir, servers, loadout)
      .then(async (message) => {
        if (message === null || this.deleting.has(runId)) {
          return;
        }
        await this.persist(
          this.em.fork(),
          runId,
          await this.seqs.reserve(runId),
          'system',
          null,
          { message, severity: 'info' },
        );
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `run ${runId}: could not note the MCP servers its turn started without: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  private async persist(
    em: EntityManager,
    runId: string,
    seq: number,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
    /**
     * Which member the row belongs to. Null — the chat path's own answer — for
     * everything but a row this service writes ON BEHALF of a team member,
     * which today is a stranded delegate's close.
     */
    memberId: string | null = null,
    createdAt?: Date,
  ): Promise<ItemWire> {
    return persistItemAndEmit(
      {
        itemDao: this.itemDao,
        bus: this.bus,
        calls: this.calls,
        seqs: this.seqs,
      },
      em,
      {
        runId,
        memberId,
        seq,
        kind,
        role,
        payload: this.compactingRuns.has(runId)
          ? withCompactionTurnMark(kind, role, payload)
          : this.approvals.verdictRow(runId, kind, payload),
        createdAt,
      },
    );
  }

  /**
   * Record this chat's settled turns its CLI did not time
   * (`WallWorkService.catchUpChat`). Bookkeeping, so a failure is logged and
   * never fails the turn — any later catch-up, or the boot sweep, records the
   * turn still missing.
   */
  private async catchUpWallWork(runId: string): Promise<void> {
    await this.wallWork.catchUpChat(runId).catch((err: unknown) => {
      this.logger.warn(
        `run ${runId}: wall work not measured: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /**
   * Record how long cards held this chat's CLI-timed turns
   * (`HeldWorkService.catchUpRun`). Bookkeeping, logged and never thrown, as
   * {@link catchUpWallWork} is.
   */
  private async catchUpHeldWork(runId: string): Promise<void> {
    await this.heldWork?.catchUpRun(runId).catch((err: unknown) => {
      this.logger.warn(
        `run ${runId}: card-held time not measured: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /**
   * The run row for the wire, with its live "parked on the user" reading folded
   * in from the registry.
   *
   * Every chat route projects through here, so the snapshot a reconnecting
   * window loads agrees with the `run_status` broadcasts it will then receive —
   * a run parked on a question emits nothing further by definition, so a client
   * that missed the transition has only this to learn it from.
   */
  private toRunWire(run: Run, reads: RunWireRead): RunWire {
    const team =
      run.teamId === null ? null : (this.teamRunFacts?.(run.id) ?? null);
    return runToWire(
      run,
      reads.preview,
      this.awaitingOf(run.id),
      this.heldRuns.get(run.id)?.open ?? 0,
      this.configDirPins.forRun(run.agentKind, run.cwd),
      team?.shellsOpen ?? this.backgroundWork.shellsOpen(run.id),
      team?.subagentsOut ?? this.backgroundWork.subagentsOut(run.id),
      team?.awaitingCalls ?? 0,
      team?.rootsWorking ?? 0,
      reads.wallMs,
      this.monitors?.stillRunning(run.id).length ?? 0,
      reads.projectName,
      reads.sessionStarted,
      this.heldRuns.get(run.id)?.unit ?? null,
      this.bus.activityOf(run.id),
      team === null
        ? this.backgroundWork.newestShellOpenedAt(run.id)
        : team.newestShellOpenedAt,
      team?.callsWaiting ?? null,
      this.monitorStops?.count(run.id) ?? 0,
      this.scriptWaits?.toolsOf(run.id) ?? [],
      this.pullRequestNews?.chatFix(run),
    );
  }

  private async wireOf(run: Run, em: EntityManager): Promise<RunWire> {
    const previews = await this.wireReads([run], em);
    return this.toRunWire(run, previews.of(run.id));
  }

  /**
   * What {@link toRunWire} needs read for these runs beyond the row: each
   * one's newest transcript rows, its wall-measured worked time — the turns
   * its CLI did not time (`WallWorkService`), served on top of the
   * CLI-reported `Run.workedMs` — and whether it holds a CLI session. Three
   * queries however many runs.
   */
  private async wireReads(
    runs: readonly Pick<Run, 'id' | 'projectId'>[],
    em: EntityManager,
  ): Promise<{ of: (runId: string) => RunWireRead }> {
    const runIds = runs.map((run) => run.id);
    const projectOfRun = new Map(runs.map((run) => [run.id, run.projectId]));
    const [previews, wall, projectNames, withSession] = await Promise.all([
      this.itemDao.runPreviews(runIds, em),
      this.wallTurns.chatSums(runIds, em),
      this.projectScope.liveNamesOf(runs.map((run) => run.projectId)),
      this.nodeStateDao.runsWithSession(runIds, SINGLE_AGENT_NODE, em),
    ]);
    return {
      of: (runId) => ({
        preview: previews.get(runId) ?? null,
        wallMs: wall.get(runId) ?? null,
        projectName: projectNames.get(projectOfRun.get(runId) ?? '') ?? null,
        sessionStarted: withSession.has(runId),
      }),
    };
  }
}
