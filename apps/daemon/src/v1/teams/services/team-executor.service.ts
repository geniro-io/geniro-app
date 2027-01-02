import { randomUUID } from 'node:crypto';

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
import { environment } from '../../../environments';
import {
  continuesUnattended,
  type InterruptCause,
  interruptCauseClause,
  peekStopCause,
  resumesUnattended,
} from '../../../utils/stop-cause';
import { untilAborted } from '../../../utils/until-aborted';
import {
  type AgentEvent,
  type AgentGeniroCommand,
  type AgentMcpServer,
  type AgentSession,
  type AgentTurnHandle,
  type AgentTurnInput,
  type AgentUsage,
  type ApprovalOption,
  type ApprovalResolution,
  type InstalledApprovalSupport,
  NO_LIVE_STREAM,
  type SessionCloseCause,
  type TurnImage,
  type UntrustedFolder,
} from '../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import {
  type AttachmentWire,
  type BrowserHostCardInput,
  type ChatApprovalMode,
  type ChatListScope,
  type ChatTotalsWire,
  type FollowUpBackgroundWork,
  HOST_BROWSER_HOST_CARD,
  HOST_QUESTION_TOOL,
  HOST_TEAM_NOTES_TOOL,
  type HostArtifact,
  type HostArtifactOutcome,
  type HostPluginOutcome,
  type HostPluginProposal,
  type HostProjectInstructions,
  type HostProjectInstructionsOutcome,
  type HostQuestion,
  type HostQuestionOutcome,
  type HostResourceCard,
  type HostResourceOutcome,
  type HostRowWire,
  type HostWakeOpener,
  type ItemWire,
  type McpTurnLoadout,
  type PersistedResetWake,
  type PressTrace,
  type RestartContinuation,
  type RestartContinuationCall,
  type ReviewPayload,
  type RowOrigin,
  type RunCallSeed,
  type RunListPage,
  type RunWire,
  type SendExtras,
  type SendMessageImage,
  SINGLE_AGENT_NODE,
  type StandingHostQuestion,
  type TeamRunFacts,
  type TerminalWait,
  type UnanswerableWire,
} from '../../agents/chat.types';
import {
  CALL_CONTEXT_SNAPSHOT_LIMIT,
  CallContextDao,
} from '../../agents/dao/call-context.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { WallTurnDao } from '../../agents/dao/wall-turn.dao';
import {
  AccountSignIns,
  awaitsSignIn,
} from '../../agents/services/account-sign-ins.service';
import { ActionBroker } from '../../agents/services/action.broker';
import {
  type ActionPublishContext,
  ActionPublishService,
} from '../../agents/services/action-publish.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AgentMcpService } from '../../agents/services/agent-mcp.service';
import { AgentOptionsService } from '../../agents/services/agent-options.service';
import { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ArtifactBroker } from '../../agents/services/artifact.broker';
import {
  ArtifactStoreService,
  hostArtifactRowOf,
  publishedOutcomeOf,
} from '../../agents/services/artifact-store.service';
import { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import {
  BROWSER_SESSION_OPTION,
  BROWSER_SESSION_VERDICT_OPTION,
  BrowserBroker,
  type BrowserSink,
} from '../../agents/services/browser.broker';
import { ChatGrants } from '../../agents/services/chat-grants';
import { CodeAccountService } from '../../agents/services/code-account.service';
import { CodeModeBroker } from '../../agents/services/code-mode.broker';
import {
  CommandEndWakeService,
  memberWakeOwner,
} from '../../agents/services/command-end-wake.service';
import { CommitAttributionService } from '../../agents/services/commit-attribution.service';
import { FlagBroker } from '../../agents/services/flag.broker';
import { FreshSessionContextRecorder } from '../../agents/services/fresh-session-context.recorder';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { GoalCheckService } from '../../agents/services/goal-check.service';
import { GoalWritersBroker } from '../../agents/services/goal-writers.broker';
import { GoalsService } from '../../agents/services/goals.service';
import { HeldWorkService } from '../../agents/services/held-work.service';
import { HostCallWaits } from '../../agents/services/host-call-waits';
import { failedInside } from '../../agents/services/host-sink.broker';
import {
  HostWakeBus,
  lateResultRow,
  lateResultWake,
} from '../../agents/services/host-wake.bus';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { McpGatewayDirectory } from '../../agents/services/mcp-gateway-directory';
import { McpHarvestStore } from '../../agents/services/mcp-harvest.store';
import {
  MessageSendService,
  type ThreadRead,
} from '../../agents/services/message-send.service';
import { MilestoneBroker } from '../../agents/services/milestone.broker';
import { MonitorBroker } from '../../agents/services/monitor.broker';
import { MonitorRegistry } from '../../agents/services/monitor.registry';
import { MonitorStopNotes } from '../../agents/services/monitor-stop-notes.service';
import { NotifyBroker } from '../../agents/services/notify.broker';
import {
  partialOwnerKey,
  PartialStreamService,
} from '../../agents/services/partial-stream.service';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { ProjectInstructionsBroker } from '../../agents/services/project-instructions.broker';
import { PromptCacheKeepAliveService } from '../../agents/services/prompt-cache-keep-alive.service';
import { PullRequestCaptureService } from '../../agents/services/pull-request-capture.service';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import { QuestionAttachmentsService } from '../../agents/services/question-attachments.service';
import { ResourceCardBroker } from '../../agents/services/resource-card.broker';
import { RunGroupsService } from '../../agents/services/run-groups.service';
import { RunKindRowsCache } from '../../agents/services/run-kind-rows.cache';
import { RunOutcomeBroker } from '../../agents/services/run-outcome.broker';
import { RunTeardownService } from '../../agents/services/run-teardown.service';
import { ScriptWaits } from '../../agents/services/script-waits.registry';
import { SkillHarvestStore } from '../../agents/services/skill-harvest.store';
import { SurfaceBroker } from '../../agents/services/surface.broker';
import { SurfaceService } from '../../agents/services/surface.service';
import { TaskListCaptureService } from '../../agents/services/task-list-capture.service';
import { TeamNoteBroker } from '../../agents/services/team-note.broker';
import { TeamProposalBroker } from '../../agents/services/team-proposal.broker';
import {
  TerminalConversations,
  WAITS_FOR_TERMINAL,
} from '../../agents/services/terminal-conversations.service';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { TurnFolderService } from '../../agents/services/turn-folder.service';
import {
  ASKED_AFTER_STOP,
  type HostQuestionAsker,
  UserQuestionBroker,
} from '../../agents/services/user-question.broker';
import { WallWorkService } from '../../agents/services/wall-work.service';
import { WriteFailureNotices } from '../../agents/services/write-failure.notices';
import { SPAN_ROW_KINDS } from '../../agents/utils/active-spans';
import {
  autoFlagCause,
  minutesLostBetween,
} from '../../agents/utils/agent-flags';
import { joinTurnInstructionParts } from '../../agents/utils/agent-instructions';
import {
  type AgentOptionsSnapshot,
  readAgentOptions,
  writeAgentOptions,
} from '../../agents/utils/agent-options';
import { cardIdsOf } from '../../agents/utils/answered-cards';
import {
  deliverApprovalAnswer,
  isUserQuestion,
} from '../../agents/utils/approval-answer';
import { askedBackFields } from '../../agents/utils/asked-back';
import {
  AUTO_COMPACT_COMMAND,
  autoCompactDue,
  autoCompactNotice,
  type AutoCompactReading,
} from '../../agents/utils/auto-compact';
import { BackgroundWorkCounts } from '../../agents/utils/background-work-counts';
import { callClocksFrom } from '../../agents/utils/call-clock';
import {
  CALL_RECORDS,
  callConversation,
  callNumber,
  LATER_REPORT_KEY,
  readCallSeed,
} from '../../agents/utils/call-seed';
import { callStartedTitle } from '../../agents/utils/call-title';
import {
  adapterQuestionOf,
  asksForSecret,
} from '../../agents/utils/card-questions';
import {
  abandonedCompactionNotice,
  CarriedCompactionRows,
  withCompactionTurnMark,
} from '../../agents/utils/carried-compaction-rows';
import { withCarriedContext } from '../../agents/utils/carried-context';
import {
  readAgentStarts,
  readJoinedAgents,
  readTeamDepartures,
  type RunJoinedAgent,
} from '../../agents/utils/chat-team';
import { codeAccountEnv } from '../../agents/utils/code-account-env';
import { CompactionRows } from '../../agents/utils/compaction-rows';
import { foldConversationTotals } from '../../agents/utils/conversation-totals';
import { effortListed } from '../../agents/utils/effort-listed';
import { mapInSlices } from '../../agents/utils/event-loop-slices';
import {
  COMPACTING_ACTIVITY,
  endsOffTurnStretch,
  mapEventToItem,
  type MappedItem,
  restatesRunAsWorking,
  terminalStatus,
} from '../../agents/utils/event-to-item';
import {
  assertNothingWithheld,
  failedTurn,
} from '../../agents/utils/failed-turn';
import { firstTurnWindow } from '../../agents/utils/first-turn-window';
import {
  folderNotRefused,
  folderTrustStale,
  readUntrustedFolder,
  refusedFolderAt,
} from '../../agents/utils/folder-trust';
import { subagentsWouldBeCancelled } from '../../agents/utils/follow-up-background-work';
import { joinsRunningTurn } from '../../agents/utils/follow-up-joins';
import { hostEndpointPath } from '../../agents/utils/host-endpoint';
import { isHostExecuteCall } from '../../agents/utils/host-execute';
import {
  deferredAnswerMessage,
  HOST_MCP_SERVER_NAME,
  hostCardQuestions,
  hostQuestionCardInput,
  repeatedQuestionRow,
} from '../../agents/utils/host-question';
import { standingProposalCardId } from '../../agents/utils/host-teams';
import { threadCardFields } from '../../agents/utils/host-thread-message';
import { isHostToolCall } from '../../agents/utils/host-tool';
import {
  asRecord,
  asString,
  parseJsonColumn,
} from '../../agents/utils/json-util';
import { literalMark, type SentWords } from '../../agents/utils/literal-answer';
import {
  endsReasoningStretch,
  isLiveWordsEvent,
} from '../../agents/utils/live-words';
import {
  mcpAllowListOf,
  unreachableConnectorsNotice,
} from '../../agents/utils/mcp-allow-list';
import {
  gatewayNotesRow,
  gatewaySameServerPrompt,
  gatewayTurnServers,
} from '../../agents/utils/mcp-gateway';
import {
  messageToResend,
  resendContent,
} from '../../agents/utils/message-to-resend';
import { sanitizeModelParameters } from '../../agents/utils/model-parameters';
import { offersMonitorTools } from '../../agents/utils/monitor-offer';
import {
  stoppedMonitorsText,
  wakesOnMonitorProgress,
} from '../../agents/utils/monitor-text';
import {
  readNodePoolMembers,
  readNodePoolPins,
} from '../../agents/utils/node-pool-members';
import {
  delegateCloseEvent,
  ownerFields,
  processEndedCloseEvent,
  strandedDelegates,
} from '../../agents/utils/open-delegates';
import { OpenExecuteCalls } from '../../agents/utils/open-execute-calls';
import {
  launchingCallOf,
  shellCloseEvent,
  shellCommandOf,
  type StrandedShell,
  strandedShells,
} from '../../agents/utils/open-shells';
import { persistItemAndEmit, runToWire } from '../../agents/utils/persist-item';
import {
  pollsSpendFor,
  withNodePolledSpend,
} from '../../agents/utils/polled-spend';
import {
  conversationsBill,
  type ConversationSpend,
  readPolledSpendLedger,
} from '../../agents/utils/polled-spend-ledger';
import { showsPromptTaken } from '../../agents/utils/prompt-taken';
import { reopenableSession } from '../../agents/utils/reopenable-session';
import { resolveValidConfigDir } from '../../agents/utils/resolve-config-dir';
import { resolveValidCwd } from '../../agents/utils/resolve-cwd';
import { originFields } from '../../agents/utils/row-origin';
import { messagesArrived } from '../../agents/utils/run-arrivals';
import {
  awaitsAnswer,
  commandNeedsIdle,
  runBusy,
  waitsForTerminal,
} from '../../agents/utils/run-busy';
import {
  AGENT_ORIGIN,
  agentTeamIdOf,
  assertTeamRun,
  CHAT_TEAM_ORIGIN,
  chatTeamIdOf,
  isChatRun,
  librarySlugOf,
  type TeamRun,
} from '../../agents/utils/run-kind';
import { runPullRequestRows } from '../../agents/utils/run-pull-request-rows';
import {
  readPersistedResetWakes,
  resetWakesWire,
} from '../../agents/utils/run-reset-wakes';
import {
  callerAnswersOf,
  failedCallsText,
  isEmptyContinuation,
  mergeRestartContinuations,
  readRestartContinuation,
  restartContinuationColumn,
  restartContinuationPrompt,
  untakenMessageNote,
} from '../../agents/utils/run-restart-continuation';
import { CALLEE_INTERRUPTED_ERROR } from '../../agents/utils/run-state-folds';
import {
  type RunStatusAnnounce,
  writeRunStatus,
} from '../../agents/utils/run-status';
import {
  callConversationOf,
  callSessionKey,
  nodeSessionKey,
  runSessionKeyPrefix,
} from '../../agents/utils/session-keys';
import {
  isSlashCommand,
  stoppedCommandsText,
} from '../../agents/utils/session-replacement-notes';
import { createSessionIdSaver } from '../../agents/utils/session-saver';
import {
  snapshotAgentKinds,
  snapshotNodePoolProfiles,
  snapshotPoolKinds,
} from '../../agents/utils/snapshot-config-dirs';
import type {
  ApprovalRequestEvent,
  CliSessionOptions,
} from '../../agents/utils/spawn-cli';
import {
  askThroughStanding,
  hostQuestionOutcomeOf,
  StandingQuestions,
  TURN_ENDED_UNANSWERED,
} from '../../agents/utils/standing-questions';
import {
  DATED_BY_STOP,
  lastSignOfWork,
} from '../../agents/utils/stop-dated-row';
import { readMemberQuestions } from '../../agents/utils/team-member-questions';
import { teamNotesBriefText } from '../../agents/utils/team-note-text';
import { teamProjectCardId } from '../../agents/utils/team-project-card';
import {
  readTerminalWaits,
  terminalWaitsColumn,
} from '../../agents/utils/terminal-waits';
import {
  threadMessagesPrompt,
  threadMessagesRow,
} from '../../agents/utils/thread-message-text';
import {
  TURN_ACCOUNT_KEY,
  type TurnAccount,
} from '../../agents/utils/turn-account';
import { isFolderGone } from '../../agents/utils/turn-folder';
import { turnKindReader } from '../../agents/utils/turn-kinds';
import { retypedAt } from '../../agents/utils/typed-words';
import {
  ANSWERABILITY_KINDS,
  unanswerablePayload,
  unansweredRequests,
} from '../../agents/utils/unanswerable';
import { unsentOwner } from '../../agents/utils/unsent-answer-asker';
import {
  messageGivenAgain,
  type UntakenMessage,
  untakenMessage,
} from '../../agents/utils/untaken-message';
import {
  addUsage,
  carriesUsage,
  emptyTotals,
  reportedModelOf,
  turnMemberOf,
  USAGE_ITEM_KINDS,
  type UsageFigures,
  usageFiguresFrom,
} from '../../agents/utils/usage-figures';
import {
  cliTurnDurationMs,
  endsCliTimedTurn,
  servedWorkedMs,
} from '../../agents/utils/wall-worked';
import { refuseWithheldCommand } from '../../agents/utils/withheld-commands';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { MemoryService } from '../../memory/services/memory.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { placedFacts } from '../../projects/utils/placed-facts';
import type { Item } from '../../runs/entity/item.entity';
import type { Run } from '../../runs/entity/run.entity';
import {
  AgentKind,
  type ItemKind,
  type RunStatus,
  type TaskRunPlace,
} from '../../runs/runs.types';
import type { TriggerSource } from '../../triggers/triggers.types';
import {
  CALL_MODES,
  type CalleePoolPlan,
  type CalleeTurnOutcome,
  type CallHoldRelease,
  type CallMode,
  type CallPublishedPage,
  type HostWord,
  type MemberQuestionCards,
  type NodeStateWire,
  type PoolSkip,
  type ResetWakesCancelled,
  type SetPoolMemberResult,
  type ShellStillOut,
  type Team,
  type TeamAgentPoolMember,
  type TeamMember,
  type TeamOverlayMemberSettings,
  type WakeResults,
} from '../teams.types';
import {
  callBriefsOf,
  callPoolHandOffPrompt,
  conversationStartMember,
  fallsThroughPool,
  nodePoolHandOffPrompt,
  nodePoolHandOffRow,
  poolAttempts,
  poolHandOffNotice,
  poolHandOffPrompt,
  poolMemberNode,
  poolMembersOf,
  poolMoveNotice,
  poolSize,
  poolSwitchNotice,
  RESTART_TRANSCRIPT_LEAD,
} from '../utils/agent-pool';
import { CALLEE_TURN_SILENCE_MS, openToolLabel } from '../utils/call-activity';
import { probeCallEndpoint } from '../utils/call-endpoint-self-check';
import { callFolderPath, callTurnFolder } from '../utils/call-folder';
import {
  calleeFailedEnvelopeError,
  geniroSideFailure,
  readCalleeFailure,
} from '../utils/callee-failure';
import { joinedCalleesLine, UNANSWERED_BY_CALLER } from '../utils/callee-text';
import {
  callerConversationOf,
  callerKey,
  callerNodeOf,
} from '../utils/caller-key';
import {
  changedInstructionsNote,
  readConversationInstructions,
  teamInstructionsHashOf,
} from '../utils/conversation-instructions';
import {
  accountOf,
  canonicalAccount,
  type MemberAccount,
  sameAccount,
} from '../utils/member-account';
import {
  callToolsAdmitted,
  instructionBlocksByMember,
  memberInstructionFields,
} from '../utils/member-instructions';
import {
  OPEN_WORK_KINDS,
  type OpenCall,
  openCalls,
  type OpenNodeTurn,
  openNodeTurns,
  turnsLeftForContinuation,
} from '../utils/open-call-work';
import { MAX_PARALLEL_AGENTS } from '../utils/parallelism';
import {
  advanceCacheClock,
  cacheExpiryOf,
  type ConversationCacheFacts,
  statedTtlOf,
  type TurnCacheClock,
} from '../utils/prompt-cache-standing';
import { resetClock } from '../utils/reset-instant';
import { resetWakePrompt, resetWakeSubject } from '../utils/reset-wake-prompt';
import {
  cliSettingsChanged,
  cliSettingsLabel,
  cliSettingsOf,
  memberAccountJson,
  memberSettingsNotice,
  poolSettingsNotice,
  readMemberAccount,
  sessionCarryFailedNotice,
  sessionMoveOf,
  SETTINGS_MOVE_TRANSCRIPT_LEAD,
  windowChoiceOf,
} from '../utils/run-member-settings';
import { initialStageProgress } from '../utils/stage-fold';
import { stageLabel, stageMapOf, stageNotice } from '../utils/stage-text';
import { teamApprovesHostTool } from '../utils/team-host-approvals';
import {
  callMapOf,
  type CallScope,
  onDemandMemberIds,
  triggerMemberId,
} from '../utils/team-roster';
import {
  readTeamSnapshot,
  runTeamHashOf,
  teamSnapshotOf,
} from '../utils/team-snapshot';
import { assertValidTeam } from '../utils/team-validate';
import { createTurnSemaphore, type TurnSlot } from '../utils/turn-semaphore';
import {
  everyMemberInAuto,
  isUnattendedApproval,
  membersThatAsk,
} from '../utils/unattended';
import { CallBroker } from './call-broker.service';
import { CliProfilesService } from './cli-profiles.service';
import { RunTeamService } from './run-team.service';
import { StageService } from './stage.service';
import { TeamHealthService } from './team-health.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

/** How one member's turn ended (the run-level rollup derives from these). */
type NodeOutcome = 'completed' | 'failed' | 'cancelled' | 'skipped';

const STOPPED_BEFORE_LAUNCH = 'Team stopped before the agent could launch.';

/** The user's message a turn of a member's own conversation opens with, once its row is written. */
type UserOpening = Pick<UntakenMessage, 'id' | 'seq' | 'deliveryId'>;

/** A user's row as a "not sent" row names it. */
type UserRow = Pick<UntakenMessage, 'id' | 'deliveryId'>;

/** A user's message to a callee that has no turn to take it yet: given to its turn as soon as that starts. */
interface HeldCallMessage {
  text: string;
  /** What the callee's history shows of it. */
  storedText: string;
  images: TurnImage[];
  deliveryId: string;
  row: Promise<UserRow>;
  /** Null until its row is written. */
  seq: number | null;
}

/** What a call whose turn has not started holds for it. */
interface HeldCall {
  calleeId: string;
  sessionKey: string;
  messages: HeldCallMessage[];
  /** The rows of the messages its prompt already holds. */
  inPrompt: readonly Promise<UserRow>[];
}

/** How a turn opened for a message fared, told once: did its CLI get the message. */
interface TurnOpening {
  /** The CLI was handed the message. */
  onStarted: () => void;
  /** The turn is over and its CLI never was; why, unless it was stopped. */
  onNotStarted: (reason?: string) => void;
}

function toldOnce(opening: TurnOpening): TurnOpening {
  let told = false;
  const once = (tell: () => void): void => {
    if (!told) {
      told = true;
      tell();
    }
  };
  return {
    onStarted: () => once(opening.onStarted),
    onNotStarted: (reason) => once(() => opening.onNotStarted(reason)),
  };
}

/** What the end of the lead's turn tells whoever is not looking at the run. */
type LeadEnding = Pick<
  RunStatusAnnounce,
  'summary' | 'housekeeping' | 'answered'
>;

function quietly(quiet: boolean): LeadEnding {
  return quiet ? { housekeeping: true } : {};
}

/**
 * The statuses a member's turn ENDS on — the ones an off-turn stretch may take
 * the badge from, and hand it back to.
 *
 * `pending` and `running` are deliberately absent and are not an oversight: a
 * member that has yet to start has no turn to carry on from, and one already
 * running is drawn as working by the turn that is running it. Restating either
 * would write a `running` row that nothing balances, and the renderer counts
 * those rows (`computeAgentActivity`) rather than reading a level.
 */
const NODE_OUTCOMES: ReadonlySet<string> = new Set<NodeOutcome>([
  'completed',
  'failed',
  'cancelled',
  'skipped',
]);

/** What a callee produces that becomes no row of its own until it is whole. */
const SPEAKS_WITHOUT_A_ROW: ReadonlySet<AgentEvent['type']> = new Set<
  AgentEvent['type']
>(['text_delta', 'reasoning_delta', 'thinking_progress', 'tool_compose']);

/**
 * How many times one call may be continued inside itself after its callee
 * ended a turn waiting on calls of its own (`CallBroker.holdCall`). Past it
 * the call settles on the answer it has, telling its caller what is still
 * running — a callee that keeps delegating and waiting is bounded here the way
 * a cursor turn's delegate wakes are (`MAX_DELEGATE_WAKES`).
 */
const MAX_CALL_WAKES = 10;

/** A wake's prompt with the finished calls' results after it, when it hands any over. */
async function withWakeResults(
  prompt: string,
  results: WakeResults | undefined,
): Promise<string> {
  return results === undefined ? prompt : `${prompt}\n\n${await results.text}`;
}

/**
 * How many times one call may be continued inside itself with its callee's
 * monitor output — a budget of its own, so a CI watch reporting step after
 * step does not spend the waits its delegations are owed. Past it the
 * callee's monitors are stopped and the call settles on the answer it has.
 */
const MAX_MONITOR_WAKES = 50;

/**
 * How long a member's live words wait before asking for its badge again after
 * an ask found nothing to take. Words arrive many times a second, each ask
 * reads node state, and a member busy in another conversation declines until
 * that turn ends.
 */
const OFF_TURN_BADGE_REASK_MS = 1_000;

/** How a team conversation took a monitor's output. */
export type MonitorWake = 'woken' | 'busy' | 'refused';

/** Stands where a library team would while a saved agent's own is put together. */
const NOBODY: Team = {
  name: '',
  members: [],
  triggers: [],
  instructionBlocks: [],
};

export interface StartTeamRunInput {
  /** The id the run takes; absent, one is generated. */
  runId?: string;
  /** Library slug — persisted as `Run.teamId`, or its base's when it is based on another. */
  slug: string;
  team: Team;
  /** The saved agent this chat is with, instead of a library team. */
  agent?: { id: string; settings?: TeamOverlayMemberSettings };
  /** The autopilot or a schedule opened it, not the user. See `Run.startedUnattended`. */
  startedUnattended?: boolean;
  /** The messenger its first message came from. */
  startedFrom?: TriggerSource;
  /** Shared working folder every member runs in. */
  cwd: string;
  /** The user's task — seeds every member's prompt. */
  prompt: string;
  /** What the user's row keeps when it must not hold `prompt` itself. */
  storedPrompt?: string;
  /** {@link SendExtras.typedAt} of `prompt`. */
  typedAt?: string;
  /** Pictures pasted with the task, for the agents the trigger feeds. */
  images?: SendMessageImage[];
  /**
   * The app's global custom instructions, snapshotted onto the run like a
   * chat's. Every member composes it BEHIND its own `instructions`.
   */
  customInstructions?: string;
  /** The app's reply language, snapshotted onto the run like a chat's. */
  replyLanguage?: string;
  /**
   * What the board card this run works asks of it — its label instructions and
   * the report ask, already composed. Absent for a run started from the
   * library; every member composes it right after the user's own text.
   */
  taskInstructions?: string;
  /**
   * The user's per-CLI switches, snapshotted onto the run like the
   * instructions above; each member's turn carries its own CLI's slice.
   */
  agentOptions?: AgentOptionsSnapshot;
  /** The folder's commit and dirty flag when the run started (`Run.startSha`). */
  startSha?: string;
  startDirty?: boolean;
  /**
   * The board card this run was started for, when one was.
   *
   * Absent for every run started from the team library, which is the case
   * `Run.taskId` describes as "a run nobody started from a card". A task run
   * sets it because it is one half of the run↔task edge — `Task.runId` is the
   * other, written by `TaskRunsService` in the same operation — and without it
   * `TaskSettleService` cannot move the card when the run finishes.
   */
  taskId?: string;
  /**
   * That card's identifier (`GEN-12`), on `taskId`'s own terms and passed in
   * for the same reason it is on the chat path: see `Run.taskIdentifier`.
   */
  taskIdentifier?: string;
  /** Where that card's run was put to work. See `Run.workplace`. */
  workplace?: TaskRunPlace;
  /**
   * A name for the run, overriding the deliberate `title: null` below.
   *
   * Only a caller that has a better name than the seed prompt passes one, and
   * today that is a task run, whose card already carries the title a person
   * wrote. Nothing else should: see the block at the `title` field for why a
   * run of a team must not be stamped with that team's own name.
   */
  title?: string;
  /**
   * The sidebar group to file this run under, overriding the team's own
   * auto-file rule.
   *
   * A task run belongs to its PROJECT's group — the same answer the chat arm of
   * `TaskRunsService` gives — because the run works in a worktree, a path no
   * folder rule has ever seen. Absent means resolve the rule as usual.
   */
  groupId?: string | null;
  /**
   * Every member and pool member runs in `auto`, whatever its own mode: set
   * for a board card's run, which nobody is expected to watch.
   */
  membersInAuto?: boolean;
  /**
   * The project this run was started under by choice — a run configuration's
   * or the composer's pick, reaching every member: an id binds it, null means
   * none, absent leaves it to the card and the folder (`ProjectScopeService`).
   */
  projectId?: string | null;
}

/**
 * What each of the team's CLIs has proved about its approval modes, keyed
 * by agent kind.
 *
 * Awaited only for a CLI some member asks a PROBED mode of — a team that
 * asks for none never pays for a probe turn — and each CLI's answer is its own
 * adapter's, so no member is ever judged against another CLI's binary.
 */
async function approvalSupportByKind(
  team: Team,
  adapterFor: (kind: AgentKind) => AgentAdapter,
): Promise<Map<AgentKind, InstalledApprovalSupport>> {
  const needsProbe = new Map<AgentKind, boolean>();
  for (const node of team.members) {
    // A pool member runs its own approval mode — else the member's — on its
    // OWN CLI.
    for (const { agent, approval } of poolMembersOf(node)) {
      const probed = adapterFor(agent)
        .getConfig()
        .approval.probedModes.includes(approval ?? node.approval);
      needsProbe.set(agent, (needsProbe.get(agent) ?? false) || probed);
    }
  }
  const support = new Map<AgentKind, InstalledApprovalSupport>();
  for (const [kind, probed] of needsProbe) {
    const adapter = adapterFor(kind);
    support.set(
      kind,
      probed
        ? await adapter.settledApprovalSupport()
        : adapter.currentApprovalSupport(),
    );
  }
  return support;
}

/**
 * One member setting that was dropped because its CLI cannot honour it — a
 * `configDir` on a CLI with no such mechanism, an `effort` level the CLI does
 * not list.
 *
 * ONE type for both, and one system-item template, because the two are the
 * same event: a value the team editor would have refused, arriving on a team
 * that came in as YAML, dropped rather than passed to a CLI that would either
 * ignore it or fail on it. A second parallel struct and loop is how the two
 * would drift into wording only one of them explains.
 *
 * Private to this file (only `withResolvedNodeSettings` produces it and only
 * `driveResolved` reads it), so it stays here rather than in `teams.types.ts`
 * — it is not part of the module's shared vocabulary and nothing on the wire
 * carries it.
 */
/**
 * The run-scoped facts every member of one walk shares.
 *
 * Bundled rather than appended as positionals, because the three are all
 * strings-or-null and sit adjacent: `string` is assignable to `string | null`,
 * so a transposition of `cwd`, `seedPrompt` and `customInstructions` is caught
 * in only one direction and the compiler would wave the other through. Each
 * new run-scoped snapshot is the same shape, so the next one goes in here
 * instead of widening two signatures again.
 */
/**
 * What a call's opening message carries after its brief, and the notes it
 * quotes, which count as read once a CLI took the message.
 */
interface CallOpeningContext {
  text: string;
  noteSeqs: number[];
  /** Whether `text` holds the sheet of where things are. */
  sheet: boolean;
}

interface ParkedLeadTurn {
  adapter: AgentAdapter;
  input: AgentTurnInput;
  sessionId: string;
  endedAt: number;
  promptCacheTtlMs: number | null;
  contextTokens: number | null;
}

/**
 * What one member turn ended with, read once its events have drained — see
 * `beginAgentTurn`'s `finish`.
 */
interface NodeTurnResult {
  outcome: NodeOutcome;
  finalText: string | null;
  sessionId: string | null;
  /** The last context reading the turn reported — what auto-compaction judges. */
  reading: AutoCompactReading;
  /**
   * The FIRST positive context reading the turn reported — its opening size,
   * which after a compaction is what that compaction left behind.
   */
  firstTokens: number | null;
  /** The registry key the turn ran under — the conversation it belongs to. */
  sessionKey: string;
  /**
   * The last failure the CLI itself reported this turn, verbatim — what a CALLER
   * is told instead of the constant this field replaced. Null when the turn
   * reported none, which for a `failed` outcome means the failure was geniro's
   * own. See `utils/callee-failure.ts`.
   */
  error: string | null;
  /** The folder that failure says the CLI refused until the user trusts it. */
  untrustedFolder: UntrustedFolder | null;
  /** Whether that failure was the CLI refusing to start the turn for a cause that passes. */
  startRefused: boolean;
  /** Whether the turn called any tool of its own — whether it did any work. */
  madeToolCalls: boolean;
  /** The account its process ran on, or null when none started. */
  ranOn: TurnAccount | null;
  /**
   * The prompt-cache lifetime the turn's CLI reported, or null when it stated
   * none — what a caller is later told about this conversation's cache.
   */
  promptCacheTtlMs: number | null;
  /** The `/compact` the user sent, when this turn carried it out. */
  typed: (TypedCompaction & { compacted: boolean }) | null;
}

/** A compaction the user asked for, as the turn carrying it out knows it. */
interface TypedCompaction {
  command: AgentGeniroCommand;
  /** Pays off what the summary now carries: history a session-less conversation was owed. */
  summarised: () => Promise<void>;
}

interface RunCallScope {
  kind: CallScope['kind'];
  joined: readonly RunJoinedAgent[];
}

interface RunContext {
  /** Shared working folder every member runs in, already canonicalized. */
  cwd: string;
  /** The user's task — seeds every member's prompt. */
  seedPrompt: string;
  /** {@link StartTeamRunInput.storedPrompt}, when this pass writes the seed row. */
  storedSeed?: string;
  /** {@link SendExtras.typedAt} of the seed. */
  seedTypedAt?: string;
  /** The member this pass starts and a message goes to: the run's lead as the pass begins. */
  lead: string | null;
  /** The run's snapshotted global instructions; every member composes it. */
  customInstructions: string | null;
  /** The run's snapshotted reply language; every member composes it. */
  replyLanguage: string | null;
  /** The run's snapshotted project instructions; every member composes them. */
  projectInstructions: string | null;
  /** The run's snapshotted memory index; every member composes it. */
  memoryIndex: string | null;
  /** The run's snapshotted knowledge index; every member composes it. */
  knowledgeIndex: string | null;
  /** Whether the run switches each CLI's own memory off (`Run.nativeMemoryOff`). */
  nativeMemoryOff: boolean;
  /** How the run's members mark their commits (`Run.commitIdentity`). */
  commitIdentity: string | null;
  /** The team its commits name (`CommitAttributionService.teamOf`). */
  commitTeam: { name: string; slug: string } | null;
  /** The card's instructions for a task run; every member composes them too. */
  taskInstructions: string | null;
  /** The run's snapshotted per-CLI switches; each member reads its CLI's slice. */
  agentOptions: AgentOptionsSnapshot;
  /**
   * Each member's CLI session from an earlier pass of this run, so a follow-up
   * carries every agent's conversation on instead of starting it over. Empty
   * on a run's first pass.
   */
  resumeSessions: ReadonlyMap<string, string>;
  /** The pool member holding each member's own conversation after a hand-off. */
  nodePoolMembers: ReadonlyMap<string, number>;
  /**
   * Members moved to another CLI or profile for this run, each with where its
   * session lives, until its next own turn takes the move
   * (`NodeState.sessionMovedFrom`).
   */
  sessionMoves?: ReadonlyMap<string, MemberAccount>;
  /**
   * Members whose own conversation the user pinned to its pool member, each
   * with whether the pin moved it off another member.
   */
  nodePoolPins: ReadonlyMap<string, boolean>;
  /**
   * Each member's context window as an earlier pass recorded it. Every user
   * message starts a pass and nearly every trigger-member turn is a pass's FIRST, so
   * without this those turns never carried the member's `--autocompact` threshold.
   */
  nodeWindows: ReadonlyMap<string, number>;
  /**
   * The calls an earlier pass of this run made, read back off the transcript
   * so this pass's call ids continue past them and their conversations can be
   * continued — see `RunCallSeed`. Null on a run's first pass.
   */
  callSeed: RunCallSeed | null;
  /**
   * The seed row is already written: a follow-up persists its message before
   * the walk starts, because the route answers with that row.
   */
  seedPersisted: boolean;
  /** {@link AgentTurnInput.messageId} of the seed; absent when no message of the user's opens the pass. */
  seedMessageId?: string;
  /** Every user message the seed gives the lead, oldest first. */
  seedMessages?: readonly UserOpening[];
  /** Pictures that came with the seed — for the agents a trigger feeds. */
  seedImages: TurnImage[];
  /** The same pictures as the seed row's attachments, when this pass writes it. */
  seedAttachments: readonly AttachmentWire[];
  /** Set on a pass the daemon starts to continue a run a restart cut off. */
  restart?: RestartPass;
}

/**
 * What a pass started by {@link TeamExecutorService.continueAfterRestart} or
 * by the user's trust in a refused folder picks back up beside, or instead of,
 * the lead's turn.
 */
interface RestartPass {
  /** False starts no lead turn: only the work `afterRegister` re-opens runs. */
  leadTurn: boolean;
  /**
   * Re-opens the cut-off calls and wakes the cut-off members, once the pass's
   * call surface is registered and before its lead is scheduled, so the pass
   * counts them live before it could find itself settled.
   */
  afterRegister?: (seedImages: readonly TurnImage[]) => void;
  /** {@link AgentTurnInput.trustedFolder}, for the lead's turn. */
  trustedFolder?: string;
  /** {@link TurnOpening} of the lead's turn. */
  opening?: TurnOpening;
  /** Messages given to the lead again, their pictures kept off the pass's own row. */
  again?: readonly UntakenMessage[];
  /** Geniro's own words the seed gives the lead beside them, which waited for a terminal. */
  unsent?: string | null;
}

/** A user's message into a run a crash holds, carried by the pass that continues it. */
export interface HeldRunMessage {
  text: string;
  images: SendMessageImage[];
  storedText?: string;
  review?: ReviewPayload;
  resends?: readonly string[];
}

/** How a continuation's start went, and the user's row when a message started it. */
export interface RestartContinued {
  outcome: 'continued' | 'busy' | 'gone';
  /** The user's message row, when the pass that continues the run wrote it. */
  item: ItemWire | null;
}

/** A review sent to a team run: kept on the user's row, and refused `RUN_BUSY` while a lead's turn runs. */
interface ReviewDelivery {
  payload: ReviewPayload;
  ownTurn: true;
}

/** How a follow-up reaches a team run that is still being walked. */
interface LiveRunControl {
  /** Follow the user's limit of agents working at once, moved while the run is live. */
  resizeTurnCap(): void;
  /**
   * Hand the message to the agents the trigger feeds. Null once the run has
   * finished, which leaves the caller to walk it again from the trigger.
   */
  deliver(
    text: string,
    images: SendMessageImage[],
    backgroundWork?: FollowUpBackgroundWork,
    storedText?: string,
    review?: ReviewDelivery,
    extras?: SendExtras,
  ): Promise<ItemWire | null>;
  /** Hand the message to the callee of ONE running call — see `deliverToCall`. */
  deliverToCall(
    memberId: string,
    callId: string,
    text: string,
    images: SendMessageImage[],
    storedText?: string,
    resends?: readonly string[],
  ): Promise<ItemWire>;
  /** Hand a message from another thread to the lead's running turn. */
  joinThreadMessage(join: ThreadMessageJoin): Promise<ThreadMessageJoinAnswer>;
  /**
   * Hand geniro's own message to the turn `caller`'s conversation is in,
   * opened by `row` rather than a user message. False when that conversation
   * has no turn that can take it.
   */
  joinConversation(
    caller: string,
    join: Pick<ThreadMessageJoin, 'prompt' | 'row' | 'onDropped'>,
  ): boolean;
  /**
   * Pin the member's own conversation to pool member `member` on the pass's
   * write chain, so no turn of it starts halfway through: `busy` while a turn
   * of it runs, `unchanged` when it is already pinned there, else `now` with
   * `row(from, previousSessionId, moved)` written. A move leaves the session,
   * so the next turn starts on `member` from a transcript excerpt.
   */
  pinPoolMember(
    memberId: string,
    member: number,
    row: (
      from: number,
      previousSessionId: string | null,
      moved: boolean,
    ) => Record<string, unknown>,
  ): Promise<'now' | 'unchanged' | 'busy'>;
}

/**
 * A message from another thread going into the lead's running turn. `row` is
 * what the run shows for it; `onDropped` runs when the turn gave it back.
 * `overBudget`: the thread has taken its joins for this hour.
 */
export interface ThreadMessageJoin {
  prompt: string;
  row: HostRowWire;
  deliveryId: string;
  overBudget: boolean;
  onDropped: () => void;
}

/**
 * `idle`: no turn of the lead to join. `busy`: one that cannot take it now.
 * `question`: one parked on the user's question, which reads nothing until they answer.
 * `over_budget`: one that could, and the thread has taken its joins this hour.
 */
export type ThreadMessageJoinAnswer =
  'joined' | 'busy' | 'idle' | 'question' | 'over_budget';

/** The refusal for a message addressed to a call that is not running. */
function callNotRunning(): ConflictException {
  return new ConflictException(
    'CALL_NOT_RUNNING',
    'this call is no longer running — message the team instead',
  );
}

/** The refusal for an answer whose question nobody can be named for. */
function answerAskerUnknown(): ConflictException {
  return new ConflictException(
    'ANSWER_ASKER_UNKNOWN',
    'Not sent: Geniro cannot tell which agent asked this question. Write to the team and say which question you are answering.',
  );
}

/** A user message row's payload — pictures only when there are any. */
function messagePayload(
  words: SentWords,
  stored: readonly AttachmentWire[],
  review?: ReviewPayload,
  resends?: readonly string[],
  typedAt?: string,
): {
  text: string;
  typedAt?: string;
  literal?: true;
  images?: AttachmentWire[];
  review?: ReviewPayload;
  resends?: readonly string[];
} {
  return {
    text: words.storedText ?? words.text,
    ...(typedAt === undefined ? {} : { typedAt }),
    ...literalMark(words),
    ...(stored.length > 0 ? { images: [...stored] } : {}),
    ...(review === undefined ? {} : { review }),
    ...(resends === undefined ? {} : { resends }),
  };
}

/** A card up for the user, and what it blocks until they answer. */
interface OpenCard {
  /** What the broker knows this card by ({@link CallBroker.noteCallerBlocked}). */
  blockerId: string;
  /** Raised with no turn in flight, so the turn before it does not close it. */
  betweenTurns: boolean;
}

/** Cards by card id. */
type OpenCards = Map<string, OpenCard>;

interface DroppedNodeSetting {
  memberId: string;
  /** The member's own name, or its id when unnamed — the same fallback every
   * other user-facing mention of a member uses. */
  name: string;
  /** What the setting is called in the sentence, e.g. `a config directory`. */
  setting: string;
  /** What the member asked for, quoted back so the user can find it. */
  value: string;
  /** The adapter's own sentence, shown to the user unchanged. */
  reason: string;
}

/**
 * A copy of `team` whose members carry the CANONICAL form of their
 * config directory, refusing any that cannot be used.
 *
 * Two things at once, deliberately: the refusal (a bad path fails the run
 * once, up front, rather than one member halfway through the run) and the
 * canonicalization (what a turn spawns with must be what was actually
 * checked — `resolveValidCwd` one line above has always worked this way, and
 * a `configDir` that stayed raw could reach argv as a symlink re-pointed
 * after the check).
 *
 * A member whose CLI declares no plugin mechanism has the field STRIPPED — not
 * validated, not refused, not passed on. Refusing a whole run over a path that
 * adapter would ignore would be geniro inventing a failure, and handing it to
 * the turn anyway would be geniro going silent, which is the very thing this
 * field exists to prevent. Only the in-memory run copy is stripped; the
 * team on disk keeps whatever the user wrote.
 *
 * Every strip is REPORTED back, because "stripped quietly" is its own version
 * of going silent: a team imported from YAML can carry a `configDir` on a
 * CLI that has no such mechanism — the team editor never offered the field, so the
 * user never saw it refused — and the run would otherwise proceed as though
 * the member had never named one. The caller turns each entry into a run-level
 * system item carrying the adapter's own reason.
 */
function withResolvedNodeSettings(
  team: Team,
  adapterFor: (kind: AgentKind) => AgentAdapter,
): { team: Team; dropped: DroppedNodeSetting[] } {
  const dropped: DroppedNodeSetting[] = [];
  const members = team.members.map((node) => {
    const drop =
      (member: number) =>
      (setting: string, value: string, reason: string): void => {
        dropped.push({
          memberId: node.id,
          name: node.name,
          setting:
            node.pool && node.pool.length > 0
              ? `${setting} (pool member ${member})`
              : setting,
          value,
          reason,
        });
      };
    // Every pool member is checked as the member itself is: each runs
    // under its own CLI, which is the one whose vocabulary decides.
    const resolved = resolveMemberSettings(node, adapterFor, drop(1));
    return resolved.pool
      ? {
          ...resolved,
          pool: resolved.pool.map((member, index) =>
            resolveMemberSettings(member, adapterFor, drop(index + 2)),
          ),
        }
      : resolved;
  });
  return { team: { ...team, members }, dropped };
}

/**
 * One configuration's CLI settings — a member's own, or one pool member's —
 * checked against that configuration's CLI: an unusable value is reported
 * through `drop` and removed, a usable path canonicalized.
 */
function resolveMemberSettings<T extends TeamAgentPoolMember>(
  settings: T,
  adapterFor: (kind: AgentKind) => AgentAdapter,
  drop: (setting: string, value: string, reason: string) => void,
): T {
  let resolved = settings;
  if (resolved.configDir) {
    const reason = adapterFor(resolved.agent).getConfig().configDir
      .unavailableReason;
    if (reason === null) {
      resolved = {
        ...resolved,
        configDir: resolveValidConfigDir(resolved.configDir),
      };
    } else {
      drop('a config directory', resolved.configDir, reason);
      resolved = { ...resolved, configDir: undefined };
    }
  }
  if (resolved.effort) {
    // Asked of the ADAPTER, never of a list here: the levels are the CLI's
    // own, and `listEfforts` is already the one answer the composer's picker
    // and this run agree on.
    //
    // Only for a CLI whose list is COMPLETE, which is the same rule
    // `EffortsService.accepts` follows. A CLI whose levels belong to the
    // MODEL has only a union here, and `gpt-5.2`'s `extra-high` is absent
    // from it — dropping against that stripped a level a chat accepts, so the
    // same value ran at the CLI's default on a member while the app reported it
    // as unsupported. There the turn's own driver checks the value against
    // the model that runs it and reports what does not apply.
    const adapter = adapterFor(resolved.agent);
    const levels = adapter.listEfforts();
    const effort = resolved.effort;
    if (effortListed(adapter, effort) === false) {
      drop(
        'a reasoning effort',
        effort,
        adapter.getConfig().effortsUnavailableReason ??
          (levels.length === 0
            ? `${resolved.agent} lists no reasoning-effort levels`
            : `${resolved.agent} accepts only ${levels.map((level) => level.id).join(', ')}`),
      );
      resolved = { ...resolved, effort: undefined };
    }
  }
  if (resolved.modelParameters) {
    // Bounded in count and value length through the SAME sanitizer the chat
    // path applies to a run's stored settings — an imported team arrives
    // as YAML the user could have hand-edited, and without this its member
    // parameters reached the turn with no cap at all.
    resolved = {
      ...resolved,
      modelParameters: sanitizeModelParameters(resolved.modelParameters),
    };
  }
  return resolved;
}

/**
 * The team executor: a pass starts the member the trigger names, and every
 * other member runs when a member calls it (`CallBroker`), all in the shared
 * cwd. Built on the chat path's execution substrate — the adapters,
 * `ProcessRegistry` (via one aggregate handle per run, so cancel/shutdown
 * reaps every live CLI group), and persist-then-emit ordering: all of a run's
 * writes serialize through one promise chain, so `seq` stays monotonic even
 * while N members stream at once. The run rolls up to
 * completed / failed / cancelled once the pass's turns and calls settle.
 */

/** Why a callee's question to its caller is closed when its call cannot be held open for the answer. */
const CALL_ENDS_UNANSWERED =
  'your turn ended before the agent that called you answered, and this call cannot be continued with an answer (no saved session to resume, or its continuations are used up), so the call ends here with the question unanswered';

@Injectable()
export class TeamExecutorService
  implements OnModuleInit, BeforeApplicationShutdown
{
  private readonly logger = new Logger(TeamExecutorService.name);

  /**
   * Set once the daemon has begun shutting down, BEFORE anything reaps a
   * turn — the executor twin of `ChatService`'s flag, and for its reason.
   *
   * The reap happens in `onApplicationShutdown`, which Nest runs only after
   * every `beforeApplicationShutdown`: `ProcessRegistry` cancels each run's
   * aggregate handle and `AgentSessionRegistry` closes each member's kept
   * process. Either way the walk rolled up `cancelled` (or `failed`, when a
   * process was closed under its turn first), and the task board read quitting
   * the app as the user stopping the card. A pass that ends that way without
   * anyone having pressed Stop is left `running`, for the next boot's
   * {@link reconcileOrphanedRuns} to close as interrupted.
   */
  private shuttingDown = false;

  /** Whether the stop under way is one whose work the next boot continues. */
  private shutdownContinues = false;

  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
    this.shutdownContinues = resumesUnattended(
      peekStopCause(environment.userDataDir),
    );
  }

  /**
   * Runs whose delete is in progress — the team twin of ChatService's
   * `deleting` Set, covering the same window.
   *
   * `startRun` claims the run, then `drive` awaits the capability probes before
   * `driveResolved` registers the aggregate handle. A delete landing in there
   * finds no handle to wait on, destroys the rows, and the walk would then
   * register and write a whole run's items for a run that no longer exists.
   */
  private readonly deleting = new Set<string>();

  /**
   * The runs being walked right now, each with the one way a follow-up can
   * reach its agents while they are live — see {@link sendMessage}.
   */
  private readonly liveRuns = new Map<string, LiveRunControl>();
  /** A walk's `drive` not yet registered: `ready` ends it, `stopped` is a Stop that landed in it. */
  private readonly drivesStarting = new Map<
    string,
    { ready: Promise<void>; stopped: boolean }
  >();
  /**
   * The pool member the user picked for a member's own conversation while a
   * turn of it ran, by run then member — applied when its next turn starts.
   */
  private readonly poolChoices = new Map<string, Map<string, number>>();
  /** The unreachable account connectors already told of, by run then lane. */
  private readonly connectorWarnings = new Map<string, Map<string, string>>();
  private readonly stopListeners = new Set<(runId: string) => void>();

  private readonly runSettledListeners = new Set<(runId: string) => void>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly pullRequests: PullRequestCaptureService,
    private readonly itemDao: ItemDao,
    private readonly messageSends: MessageSendService,
    private readonly nodeStateDao: NodeStateDao,
    private readonly callContextDao: CallContextDao,
    private readonly bus: AgentEventBus,
    private readonly registry: ProcessRegistry,
    private readonly sessions: AgentSessionRegistry,
    private readonly approvals: ApprovalRegistry,
    private readonly adapters: AgentAdapterRegistry,
    private readonly callTokens: CallTokenRegistry,
    private readonly callBroker: CallBroker,
    private readonly skillHarvest: SkillHarvestStore,
    private readonly mcpHarvest: McpHarvestStore,
    private readonly store: TeamStoreService,
    private readonly runTeams: RunTeamService,
    private readonly teardown: RunTeardownService,
    private readonly groups: RunGroupsService,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
    private readonly partials: PartialStreamService,
    private readonly attachments: AttachmentStoreService,
    private readonly seqs: ItemSeqAllocator,
    private readonly calls: ItemCallIndexService,
    private readonly wallWork: WallWorkService,
    private readonly wallTurns: WallTurnDao,
    private readonly kindRows: RunKindRowsCache,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
    private readonly projectScope: ProjectScopeService,
    private readonly overlays: TeamOverlayService,
    /**
     * The page tool (`show_artifact`) for team agents. Optional only so the
     * executor's specs, which construct it positionally, need not supply it.
     */
    @Optional() private readonly artifacts?: ArtifactBroker,
    @Optional() private readonly artifactStore?: ArtifactStoreService,
    @Optional() parallelism?: number,
    @Optional() private readonly agentMcp?: AgentMcpService,
    /** The button tools (`publish_action`), optional on `artifacts`' terms. */
    @Optional() private readonly actionSinks?: ActionBroker,
    @Optional() private readonly actionPublisher?: ActionPublishService,
    /** The monitor tools, optional on `artifacts`' terms. */
    @Optional() private readonly monitors?: MonitorRegistry,
    @Optional() private readonly monitorSinks?: MonitorBroker,
    /** The team-note tools, optional on `artifacts`' terms. */
    @Optional() private readonly teamNotes?: TeamNoteBroker,
    /** `record_outcome`, optional on `artifacts`' terms. */
    @Optional() private readonly runOutcomes?: RunOutcomeBroker,
    @Optional() private readonly stages?: StageService,
    @Optional() private readonly health?: TeamHealthService,
    /** Messages from other threads, drained at a lead's turn. Optional on `artifacts`' terms. */
    @Optional() private readonly threadInbox?: ThreadInboxService,
    /** The in-app browser's tools, optional on `artifacts`' terms. */
    @Optional() private readonly browser?: BrowserBroker,
    /** The lead's `read_teams` / `propose_team`, optional on `artifacts`' terms. */
    @Optional() private readonly teamProposals?: TeamProposalBroker,
    /** The lead's `save_project_instructions`, optional on `artifacts`' terms. */
    @Optional()
    private readonly projectInstructionCards?: ProjectInstructionsBroker,
    /** Who writes the run's goals (the lead alone), optional on `artifacts`' terms. */
    @Optional() private readonly goalWriters?: GoalWritersBroker,
    /** Wakes for members' commands that end between turns, optional on `artifacts`' terms. */
    @Optional() private readonly commandEndWakes?: CommandEndWakeService,
    /** geniro's own `ask_user_question`, optional on `artifacts`' terms. */
    @Optional() private readonly userQuestions?: UserQuestionBroker,
    /** Tells the thread when its events were not saved, optional on `artifacts`' terms. */
    @Optional() private readonly writeFailures?: WriteFailureNotices,
    /** Where a turn starts once the run's folder is gone, optional on `artifacts`' terms. */
    @Optional() private readonly turnFolders?: TurnFolderService,
    @Optional() private readonly cacheKeepAlive?: PromptCacheKeepAliveService,
    /** `flag_issue`, optional on `artifacts`' terms. */
    @Optional() private readonly flags?: FlagBroker,
    /** `milestone`, optional on `artifacts`' terms. */
    @Optional() private readonly milestones?: MilestoneBroker,
    /** `show_ui`, optional on `artifacts`' terms. */
    @Optional() private readonly surfaceSinks?: SurfaceBroker,
    @Optional() private readonly surfaces?: SurfaceService,
    /** The lead's `save_plugin`, optional on `artifacts`' terms. */
    @Optional() private readonly pluginCards?: PluginProposalBroker,
    @Optional() private readonly contextRecorder?: FreshSessionContextRecorder,
    /** The pages a question card is about, optional on `artifacts`' terms. */
    @Optional()
    private readonly questionAttachments?: QuestionAttachmentsService,
    @Optional() private readonly heldWork?: HeldWorkService,
    // Optional for the positional specs.
    @Optional() private readonly agentOptionsLive?: AgentOptionsService,
    /** The lead's resource tools, optional on `artifacts`' terms. */
    @Optional() private readonly resourceCards?: ResourceCardBroker,
    /** `execute`'s sink, optional on `artifacts`' terms. */
    @Optional() private readonly codeModeSinks?: CodeModeBroker,
    /** Code mode or the classic tools; absent (the positional specs) reads classic. */
    @Optional() private readonly geniroToolsMode?: GeniroToolsModeService,
    /** The registry servers a turn gets. Optional for the positional specs. */
    @Optional() private readonly mcpGateway?: McpGatewayDirectory,
    /** "Allow in this chat" for gateway calls. Optional for the positional specs. */
    @Optional() private readonly mcpGrants?: ChatGrants,
    /** Where a late script result wakes the member. Optional for the positional specs. */
    @Optional() private readonly hostWakes?: HostWakeBus,
    /** Which runs are this profile's own; absent (the positional specs) owns every run. */
    @Optional() private readonly profiles?: ProfileIdentityService,
    /** The lead's `notify_user`, optional on `artifacts`' terms. */
    @Optional() private readonly notices?: NotifyBroker,
    /** Which accounts are known signed out. Optional for the positional specs. */
    @Optional() private readonly signIns?: AccountSignIns,
    /** What the run answered, for its ending's words and whether it was news. */
    @Optional() private readonly threadAnswers?: ThreadAnswerService,
    /** Stopped monitors no agent was told about. Optional for the positional specs. */
    @Optional() private readonly monitorStops?: MonitorStopNotes,
    /** What each conversation's own task list holds. Optional for the positional specs. */
    @Optional() private readonly taskLists?: TaskListCaptureService,
    /** Its handed-back script calls still running. Optional for the positional specs. */
    @Optional() private readonly scriptWaits?: ScriptWaits,
    /** Names a member's profile in the transcript. Optional for the positional specs. */
    @Optional() private readonly cliProfiles?: CliProfilesService,
    /** How members mark their commits. Optional for the positional specs. */
    @Optional() private readonly commitAttribution?: CommitAttributionService,
    /** The turn a call to geniro's tools keeps waiting. Optional for the positional specs. */
    @Optional() private readonly hostCallWaits?: HostCallWaits,
    /** The answers no agent has been handed yet. Optional for the positional specs. */
    @Optional() private readonly answerOutbox?: AnswerOutbox,
    /** The checks of the run's goals, and the cards they stand on. Optional for the positional specs. */
    @Optional() private readonly goalChecks?: GoalCheckService,
    @Optional() private readonly goals?: GoalsService,
    /** News of the thread's pull requests, drained at a lead's turn. Optional for the positional specs. */
    @Optional() private readonly pullRequestNews?: PullRequestNewsService,
    /** The user's limit of agents working at once. Optional for the positional specs. */
    @Optional() private readonly appSettings?: AppSettingsSnapshotService,
    /** The GitHub account the run's project acts as. Optional for the positional specs. */
    @Optional() private readonly codeAccounts?: CodeAccountService,
    /** Whether the user has a conversation of it open in a terminal. Optional for the positional specs. */
    @Optional() private readonly terminals?: TerminalConversations,
  ) {
    this.parallelism = parallelism ?? MAX_PARALLEL_AGENTS;
    this.appSettings?.onValues(() => {
      for (const run of this.liveRuns.values()) {
        run.resizeTurnCap();
      }
    });
  }

  /** How many callee turns of one run work at once: `Settings.agentsAtOnce`, never above this machine's ceiling. */
  private turnCap(): number {
    return Math.min(
      this.appSettings?.read()?.settings.agentsAtOnce ?? this.parallelism,
      this.parallelism,
    );
  }

  /**
   * Say in the transcript which allowed account connectors a turn goes
   * without — once per lane until the set changes, so a member is never left
   * without a server it was told to keep and nobody knowing.
   */
  private async warnUnreachableConnectors(
    runId: string,
    memberId: string,
    poolMember: number | null,
    names: readonly string[],
    write: (message: string) => Promise<unknown>,
  ): Promise<void> {
    const lane = `${memberId}\u0000${poolMember ?? 1}`;
    const said = names.join(', ');
    const warned =
      this.connectorWarnings.get(runId) ?? new Map<string, string>();
    if (warned.get(lane) === said) {
      return;
    }
    warned.set(lane, said);
    this.connectorWarnings.set(runId, warned);
    await write(unreachableConnectorsNotice(names)).catch((err: unknown) => {
      this.logger.warn(
        `run ${runId}: could not note the account connectors member ${memberId} goes without: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  private recordPromptCacheWarmup(
    runId: string,
    caller: string,
    parked: ParkedLeadTurn,
    usage: AgentUsage,
  ): void {
    const memberId = callerNodeOf(caller);
    void this.nodeStateDao
      .addPromptCacheWarmup(runId, memberId, usage.costUsd)
      .catch((err: unknown) => {
        this.logger.warn(
          `run ${runId}: could not add a prompt-cache warm-up to ${memberId}'s spend: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    this.bus.publishSideSpend({
      purpose: 'cache_warmup',
      runId,
      memberId,
      agentKind: parked.adapter.getConfig().kind,
      model: usage.contextModel ?? parked.input.model ?? null,
      cwd: parked.input.cwd ?? null,
      occurredAt: new Date(),
      usage,
    });
  }

  /** The folder a turn of `runId` starts in — see {@link TurnFolderService}. */
  private turnFolderOf(runId: string, cwd: string): Promise<string> {
    return this.turnFolders === undefined
      ? Promise.resolve(resolveValidCwd(cwd))
      : this.turnFolders.folderFor(runId, cwd);
  }

  /**
   * The size of the pool a pass starts its members from and the ceiling of
   * its active-turn cap, defaulting to what the machine affords
   * ({@link MAX_PARALLEL_AGENTS}).
   *
   * - Pass members: those past the cap stay queued, and each settling member
   *   re-enters schedule(), which launches them as slots free up.
   * - Callee turns: a gate SEPARATE from the pass's pool (`activeTurns`, at
   *   most {@link turnCap}), because a sync caller keeps its pass
   *   slot while blocked on its callee, so one shared pool would deadlock
   *   sync callers (every slot held by a caller, none left for their callees).
   *
   * A constructor argument purely as a TEST SEAM, on
   * `AgentSessionRegistry`'s `ceiling` terms: the specs pin a width so a
   * queueing case means the same thing on a 16GB box and a 128GB one.
   */
  private readonly parallelism: number;

  /** Each run's artifact publishers, disposed when the run is deleted. */
  private readonly artifactDisposers = new Map<string, (() => void)[]>();
  private readonly surfaceDisposers = new Map<string, (() => void)[]>();

  /** Each run's button publishers, on the same terms. */
  private readonly actionDisposers = new Map<string, (() => void)[]>();

  /** Each run's monitor sinks, on the same terms. */
  private readonly monitorDisposers = new Map<string, (() => void)[]>();

  /** Each run's team-note sinks, on the same terms. */
  private readonly teamNoteDisposers = new Map<string, (() => void)[]>();

  /** Each run's `record_outcome` sinks, on the same terms. */
  private readonly runOutcomeDisposers = new Map<string, (() => void)[]>();
  private readonly flagDisposers = new Map<string, (() => void)[]>();
  /** Each run's code-mode sinks, on the same terms. */
  private readonly codeModeDisposers = new Map<string, (() => void)[]>();
  /** Per `<runId>::<memberId>`: the `execute` calls that member has open, oldest first. */
  private readonly openExecuteCalls = new OpenExecuteCalls();

  /** Each run's browser sinks, on the same terms. */
  private readonly browserDisposers = new Map<string, (() => void)[]>();

  /** Each run's lead-only card sinks (`registerLeadCardSinks`), on the same terms. */
  private readonly leadCardDisposers = new Map<string, (() => void)[]>();

  /** By session key, the disposer of each member's asker between turns ({@link keepMemberAsker}). */
  private readonly keptAskers = new Map<string, () => void>();

  /** How the lead's `save_project_instructions` card is raised — set by `TeamCardsService`. */
  private leadProjectCards:
    | ((
        runId: string,
        change: HostProjectInstructions,
        origin?: RowOrigin,
      ) => Promise<HostProjectInstructionsOutcome>)
    | null = null;

  /** How the lead's `save_plugin` card is raised — set by `TeamCardsService`. */
  private leadPluginCards:
    | ((
        runId: string,
        proposal: HostPluginProposal,
        origin?: RowOrigin,
      ) => Promise<HostPluginOutcome>)
    | null = null;

  /** How the lead's resource cards are raised — set by `TeamCardsService`. */
  private leadResourceCards:
    | ((
        runId: string,
        card: HostResourceCard,
        origin?: RowOrigin,
      ) => Promise<HostResourceOutcome>)
    | null = null;

  /** How a member's deferred question card is raised and retired — set by `TeamCardsService`. */
  private memberQuestionCards: MemberQuestionCards | null = null;

  /**
   * How a monitor's output reaches one of a run's conversations — installed by
   * each pass over that pass's own turn machinery, whether or not the team
   * can call (`wakeNode` exists only where it can).
   */
  private readonly monitorWakers = new Map<
    string,
    (
      caller: string,
      prompt: string,
      row: HostRowWire,
      onDropped: (requeue: boolean) => void,
      opener: HostWakeOpener,
      onStarted: () => void,
      onNotStarted?: (reason?: string) => void,
    ) => MonitorWake
  >();

  private readonly wakerStopped = new Map<string, () => boolean>();

  /** Per run, whether a wake it accepted has not opened its turn yet. */
  private readonly wakesOpening = new Map<string, () => boolean>();

  /**
   * Per run, how its NEWEST pass holds the run open for a kept process's
   * off-turn stretch. The stretch's rows come through the pass that last ran
   * that member's turn, often an earlier one; held there, that earlier pass
   * reopened the run under its own handle, and the newest pass — whose
   * capability the broker wakes callers through — then read itself
   * superseded and dropped the wake a later report started.
   */
  private readonly stretchHolders = new Map<
    string,
    () => Promise<(() => void) | null>
  >();

  /** Told whenever one of a run's conversations ends its turn. */
  private readonly conversationTurnEndListeners = new Set<
    (runId: string, caller: string) => void
  >();

  /**
   * Whether output waits to be delivered to a conversation — the monitor
   * delivery's answer, installed by it, so a held call is not let go while it
   * still owes its callee a message.
   */
  private monitorOutputHeld: (runId: string, caller: string) => boolean = () =>
    false;

  /**
   * Continues a run a crash cut off that waits for the user's choice, with the
   * user's message delivered in the pass that continues it — the restart
   * continuation's, installed by it. Null when the run is no longer held.
   */
  /** Whether a board card started the run, so every pass of it runs in `auto`. */
  private startedByCard: (run: TeamRun) => Promise<boolean> = async () => false;
  private heldContinuation: (
    runId: string,
    message: HeldRunMessage,
  ) => Promise<ItemWire | null> = async () => null;

  /**
   * Ends a run a crash cut off as the user's "Don't continue" ends it — the
   * restart continuation's, installed by it, so Stop on a held run stops it.
   */
  private heldDecline: (runId: string) => Promise<boolean> = async () => false;

  /**
   * What to do when one of a LIVE run's sessions is closed by something other
   * than that run's own teardown — keyed by the session key it was opened
   * under, and consumed by the first close.
   *
   * The registry closes a kept process on its own account (it went unused,
   * the ceiling needed its slot, it went stale), and every delegate running
   * inside that process dies with it. `ChatService` states that ending for a
   * chat, but it cannot for a team run: the key it is handed is this
   * executor's composite one, and it must not write into a run whose rows are
   * numbered by this executor's own counter. So the executor listens for its
   * own keys.
   */
  private readonly sessionClosers = new Map<
    string,
    (cause: SessionCloseCause | null) => void
  >();

  /**
   * The cards each member's OWN conversation has up, by session key. Per
   * conversation rather than per turn, because its process goes on asking
   * between turns, and the next turn takes over a card still unanswered.
   */
  private readonly conversationCards = new Map<string, OpenCards>();

  /**
   * The summary an automatic CARRIED compaction owes the next turn on one
   * session key — a CLI whose compaction geniro performs itself
   * (`AgentGeniroCommand.replacesSession`) — and whose presence makes that turn
   * open a fresh session rather than resume the one it replaced. Per KEY
   * because a member's own conversation and each call conversation are compacted
   * apart.
   *
   * In memory: after a restart the summary is gone and the member resumes its
   * old session, which is intact — the conversation is merely not compacted.
   */
  private readonly carriedSummaries = new Map<string, string>();

  /**
   * By session key, the user's messages a call waiting for a terminal held as
   * the last daemon stopped, until the call goes on here.
   */
  private readonly callMessagesAgain = new Map<
    string,
    readonly UntakenMessage[]
  >();

  /** Per run, the callers whose conversation a carried compaction is summarising. */
  private readonly compactingCallers = new Map<string, Set<string>>();

  /** Per run, the conversations (member, call) whose `/compact` turn is still writing rows. */
  private readonly compactingRowOwners = new Map<string, Set<string>>();

  private compactingRowsKey(payload: unknown): string | null {
    if (typeof payload !== 'object' || payload === null) {
      return null;
    }
    const { nodeId, callId } = payload as {
      nodeId?: unknown;
      callId?: unknown;
    };
    return typeof nodeId === 'string'
      ? JSON.stringify([nodeId, typeof callId === 'string' ? callId : null])
      : null;
  }

  private noteCompactingRows(runId: string, key: string, on: boolean): void {
    const owners = this.compactingRowOwners.get(runId) ?? new Set<string>();
    if (on) {
      owners.add(key);
      this.compactingRowOwners.set(runId, owners);
      return;
    }
    owners.delete(key);
    if (owners.size === 0) {
      this.compactingRowOwners.delete(runId);
    }
  }

  private noteCompacting(runId: string, caller: string, on: boolean): void {
    const callers = this.compactingCallers.get(runId) ?? new Set<string>();
    if (on) {
      callers.add(caller);
      this.compactingCallers.set(runId, callers);
      return;
    }
    callers.delete(caller);
    if (callers.size === 0) {
      this.compactingCallers.delete(runId);
    }
  }

  /**
   * Per session key, the context a conversation held when it was first
   * measured after an automatic compaction ('pending' until then) — the member
   * twin of `ChatService.compactionBaselines`; see `autoCompactDue`.
   */
  private readonly compactionBaselines = new Map<string, number | 'pending'>();

  /**
   * The conversations whose `running` an OFF-TURN stretch wrote, and what
   * each member's badge is handed back to when that stretch ends.
   *
   * A turn's terminal line ends what the AGENT was saying; the process is
   * kept, and it routinely opens a further turn of its own when work it
   * backgrounded reports back — a timer it set, a build it started. Its rows
   * are written by `onOffTurnEvent`; this is what says the member is WORKING
   * again, so its card does not read `completed` over work in progress.
   *
   * The team's half of `ChatService`'s `offTurnRuns`, and the same shape for
   * the same reason: the status to restore has to be REMEMBERED, since only
   * a `running` this stretch wrote is this stretch's to take back.
   *
   * Keyed by SESSION KEY rather than by member, because that is the grain of
   * the thing producing the events — one kept process — and a callable member
   * holds its own conversation and one per call it serves at once. Keyed by
   * member, two concurrent stretches would share one entry and the second
   * would write a `running` the restore never balances.
   *
   * SERVICE-scoped rather than per pass, because the process is: a stretch an
   * earlier pass's process opened is ended by the next turn on that process,
   * and that turn is routinely started by a LATER pass. Per pass, the later
   * pass's `persistTurnStart` looked in an empty map and the stretch's
   * `running` was never answered — measured on run `b98d7f8c`, where the
   * Researcher's call-3 stretch outlived call-5 (which continued it from the
   * next pass) and an empty `RESEARCHER · Whittling…` block stood at the end of
   * the transcript.
   */
  private readonly offTurnNodes = new Map<
    string,
    {
      memberId: string;
      callId: string | null;
      /** Null for a stretch inside a call still open: the member stays running. */
      restoreTo: NodeOutcome | null;
      /** Lets go of the run this stretch holds open; null when it holds none. */
      release: ((quiet?: boolean) => void) | null;
    }
  >();

  /**
   * How many detached commands and background sub-agents each team run
   * still has out — the chat path's own counter (`BackgroundWorkCounts`),
   * recorded from this executor's event sinks. A team run is listed in the
   * same sidebar as a chat and reported 0 for both figures, so its badge could
   * never reach the held state and its shelf never counted a delegate launched
   * earlier than the loaded page.
   */
  private readonly backgroundWork = new BackgroundWorkCounts((runId, patch) =>
    this.bus.publishRunStatus({ runId, status: null, ...patch }),
  );

  /**
   * Per run, the lead (or leads) inside a turn right now — what
   * `RunWire.rootsWorking` counts. Service-scoped rather than inside the walk
   * because the runs LISTING answers it too.
   */
  private readonly workingRoots = new Map<string, Set<string>>();

  /** Per run, the leads that have replied and now only wait for their background sub-agents. */
  private readonly heldRoots = new Map<string, Set<string>>();

  private setRootHeld(runId: string, memberId: string, held: boolean): void {
    const roots = this.heldRoots.get(runId) ?? new Set<string>();
    if (held) {
      this.heldRoots.set(runId, roots.add(memberId));
    } else if (roots.delete(memberId) && roots.size === 0) {
      this.heldRoots.delete(runId);
    }
  }

  /** Whether a lead out of its turn has work out that brings it back: calls, a result to be told, a monitor, held sub-agents. */
  leadWaitsOnWork(runId: string, lead: string): boolean {
    return (
      this.isLeadHeld(runId) || this.callBroker.owedACallOrMonitor(runId, lead)
    );
  }

  /** Whether a lead's turn is held open for its background sub-agents. */
  isLeadHeld(runId: string): boolean {
    return this.heldRoots.has(runId);
  }

  private setRootWorking(
    runId: string,
    memberId: string,
    on: boolean,
    announce = true,
    monitorProgress = false,
    ending: LeadEnding = {},
  ): void {
    const roots = this.workingRoots.get(runId) ?? new Set<string>();
    if (roots.has(memberId) === on) {
      return;
    }
    if (on) {
      roots.add(memberId);
      this.workingRoots.set(runId, roots);
    } else {
      roots.delete(memberId);
      if (roots.size === 0) {
        this.workingRoots.delete(runId);
      }
    }
    if (announce) {
      this.bus.publishRunStatus({
        runId,
        status: null,
        rootsWorking: roots.size,
        ...(monitorProgress && roots.size === 0 && this.stillMonitoring(runId)
          ? { hostTurn: true }
          : {}),
        ...(roots.size === 0 ? ending : {}),
      });
    }
    this.callBroker.reviewCallsWaiting(runId);
  }

  /**
   * Mark a pass's roots working BEFORE its `running` is announced: a message
   * arriving between that status and the root's turn starting would otherwise
   * read the Manager as idle and bounce off "the team is still starting".
   */
  private markRootsStarting(runId: string, lead: string | null): void {
    if (lead !== null) {
      this.setRootWorking(runId, lead, true);
    }
  }

  /**
   * Each run's newest pass's hook for a change to its team (`changeRunTeam`),
   * kept after the pass ends, since a wake continues the lead in it. A run with
   * no pass since the daemon started has none: its next pass reads the change.
   */
  private readonly liveRosters = new Map<
    string,
    (
      next: Team,
      departed: ReadonlySet<string>,
      sessionMoves: ReadonlyMap<string, MemberAccount>,
      windowMoved: ReadonlySet<string>,
    ) => 'now' | 'next-pass'
  >();

  /** The members removed from each run's team while it ran, read off the run each pass. */
  private readonly departedMembers = new Map<string, readonly string[]>();

  /** Who may call whom in each run, read off the run each pass. */
  private readonly callScopes = new Map<string, RunCallScope>();

  private scopeOf(runId: string, lead: string | null): CallScope {
    const held = this.callScopes.get(runId);
    return {
      kind: held?.kind ?? 'team',
      lead,
      joined: new Map(
        (held?.joined ?? []).map((agent) => [
          agent.memberId,
          { callable: agent.callable },
        ]),
      ),
    };
  }

  private noteCallScope(run: Run): void {
    this.callScopes.set(run.id, {
      kind: isChatRun(run) ? 'chat' : 'team',
      joined: readJoinedAgents(run.teamJoined ?? null),
    });
  }

  onModuleInit(): void {
    // Every way a run is destroyed announces it here — this executor's own
    // delete and the archive sweep's shared teardown alike — so the per-key
    // compaction facts are dropped whichever path took the run.
    this.bus.allDeleted().subscribe((runId) => {
      this.forgetCompactions(runId);
      this.workingRoots.delete(runId);
      this.heldRoots.delete(runId);
      this.liveRosters.delete(runId);
      this.departedMembers.delete(runId);
      this.callScopes.delete(runId);
      this.disposeHostPublishers(runId);
      // `deleteRun` forgets these itself; the archive sweep reaches this run
      // only through the shared teardown, so without this line a swept run's
      // detached commands stayed counted for the life of the daemon.
      this.backgroundWork.forget(runId);
    });
    this.sessions.onClosed((key, _interrupted, _exited, cause) => {
      const closer = this.sessionClosers.get(key);
      if (closer) {
        this.sessionClosers.delete(key);
        closer(cause);
      }
    });
    this.callBroker.useResetWakeHooks({
      save: (runId, wakes) => this.saveResetWakes(runId, wakes),
      wakeRestoredRun: (runId, wake) => {
        void this.wakeRestoredRun(runId, wake);
      },
      note: (runId, memberId, payload) => {
        void this.noteOnRun(runId, memberId, payload);
      },
    });
  }

  /**
   * The chain every write of a run's promised continues goes through, so two
   * saves in one tick land in the order they were made — the newest list is
   * the whole truth, and a reordered pair would leave the older one standing.
   */
  private resetWakeWrites: Promise<void> = Promise.resolve();

  /**
   * File a run's promised continues on its row, and tell every client — the
   * composer's "continues at" line is read off the row, and nothing else would
   * refresh it between full listings.
   */
  private saveResetWakes(runId: string, wakes: PersistedResetWake[]): void {
    this.resetWakeWrites = this.resetWakeWrites
      .then(async () => {
        await this.runDao.setResetWakes(
          runId,
          wakes.length === 0 ? null : JSON.stringify(wakes),
          this.em.fork(),
        );
        this.bus.publishRunStatus({
          runId,
          status: null,
          resetWakes: resetWakesWire(wakes),
        });
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `run ${runId}: could not record its usage-limit continues: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  /**
   * The team twin of `ChatService.noteMcpMismatch`: say on the member when its
   * turn started without servers geniro's own reading says are connected, and
   * clear the record that held them back.
   */
  private noteMcpMismatch(
    runId: string,
    memberId: string,
    callId: string | null,
    agent: AgentKind,
    cwd: string,
    configDir: string | null,
    servers: readonly AgentMcpServer[],
    loadout: McpTurnLoadout,
  ): void {
    if (this.agentMcp === undefined) {
      return;
    }
    void this.agentMcp
      .turnMismatchNotice(agent, cwd, configDir, servers, loadout)
      .then(async (message) => {
        if (message !== null && !this.deleting.has(runId)) {
          // A callee's turn files the note in its call block, as its rows are.
          await this.noteOnRun(runId, memberId, {
            message,
            severity: 'info',
            ...(callId !== null ? { callId } : {}),
          });
        }
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `run ${runId}: could not note the MCP servers member ${memberId} started without: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  /** A transcript row on a run no pass is writing through right now. */
  private async noteOnRun(
    runId: string,
    memberId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      const em = this.em.fork();
      await this.persist(
        em,
        runId,
        memberId,
        await this.seqs.reserve(runId),
        'system',
        null,
        payload,
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId}: could not write a note: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Arm again every continue a run's row says geniro promised before this
   * daemon started — called once at boot, after the schema sync.
   *
   * Without it a restart in the hours a team waits on a usage limit dropped
   * the promise the agents were told to wait for, and nothing said so.
   */
  async rehydrateResetWakes(): Promise<void> {
    const em = this.em.fork();
    const listed = await this.runDao.listRunsWithResetWakes(em);
    for (const run of this.profiles
      ? await this.profiles.ownedOf(listed)
      : listed) {
      // A shelved run is inert, so its promise will never be kept — and the
      // row would go on saying it will, to whoever puts the run back.
      if (run.archivedAt !== null) {
        this.saveResetWakes(run.id, []);
        continue;
      }
      this.callBroker.restoreResetWakes(
        run.id,
        readPersistedResetWakes(run.resetWakes),
      );
    }
  }

  /**
   * Call off every continue promised to one run, on the user's own press.
   *
   * A row still naming continues nothing holds — an archived run's, whose
   * promise was never armed again — is cleared too, so the line promising one
   * goes away when it is pressed rather than lingering over nothing.
   */
  async cancelResetWakes(runId: string): Promise<ResetWakesCancelled> {
    const run = assertTeamRun(
      await this.runDao.getById(runId, this.em.fork()),
      runId,
    );
    const cancelledCallIds = this.callBroker.cancelResetWakes(runId);
    if (cancelledCallIds.length === 0 && run.resetWakes !== null) {
      this.saveResetWakes(runId, []);
    }
    return { cancelledCallIds };
  }

  /**
   * The reset has come for a promise a restart carried over, on a run no pass
   * has registered since: walk the run again with the continue as its seed.
   *
   * Only a promise to the run's TRIGGER-FED agents can be kept this way — the
   * walk is what reaches them, and it is the ordinary case (the Manager whose
   * Engineer hit the limit). A promise to an agent that only answers inside a
   * call has no turn a walk could open, and a run whose walk would ALSO start
   * agents that were not waiting cannot be walked for it either — both are
   * SAID instead of kept, with what to do about it.
   */
  private async wakeRestoredRun(
    runId: string,
    wake: PersistedResetWake,
  ): Promise<void> {
    const ids = wake.owners.flatMap((owner) =>
      owner.calls.map((call) => call.callId),
    );
    const ownTurn = wake.owners.some((owner) => owner.ownTurn !== undefined);
    const unreachable = async (why: string): Promise<void> => {
      for (const owner of wake.owners) {
        const callIds = owner.calls.map((call) => call.callId);
        await this.noteOnRun(runId, callerNodeOf(owner.owner), {
          severity: 'info',
          message: `The usage limit reset at ${resetClock(wake.instant)}, but ${why} — send this agent a message to pick up ${resetWakeSubject(callIds, owner.ownTurn !== undefined)}.`,
          resetWake: {
            phase: 'unreachable',
            instant: wake.instant,
            callIds,
            ...(owner.ownTurn === undefined ? {} : { ownTurn: true }),
          },
        });
      }
    };
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      if (
        run === null ||
        run.teamId === null ||
        run.archivedAt !== null ||
        run.status === 'cancelled'
      ) {
        return;
      }
      const team = await this.runTeams.teamOf(assertTeamRun(run, runId), em);
      const lead = triggerMemberId(team);
      if (
        !wake.owners.every(
          (owner) =>
            callerConversationOf(owner.owner) === null && owner.owner === lead,
        )
      ) {
        await unreachable(
          'geniro was restarted while it waited and this agent only answers inside a call',
        );
        return;
      }
      await this.walkAgain(
        em,
        assertTeamRun(run, runId),
        wake.owners
          .map((owner) =>
            resetWakePrompt(
              wake.resetsAt,
              owner.calls,
              owner.ownTurn !== undefined,
            ),
          )
          .join('\n\n'),
        [],
        {
          severity: 'info',
          message: `The usage limit reset at ${resetClock(wake.instant)} — continuing ${resetWakeSubject(ids, ownTurn)}.`,
          resetWake: {
            phase: 'fired',
            instant: wake.instant,
            callIds: ids,
            ...(ownTurn ? { ownTurn: true } : {}),
          },
        },
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId}: could not continue after the usage-limit reset: ${err instanceof Error ? err.message : String(err)}`,
      );
      await unreachable('the run could not be started again');
    }
  }

  /**
   * Continue, after listen, what an update or a restart cut off in one team
   * run (`Run.restartContinuation`, written by the boot reconcile and the
   * monitor sweep). One pass, started through `walkAgain` with a `system`
   * seed row — never `sendMessage`, which would write the user's row and
   * retire member cards: the lead's turn only when its own turn was cut off,
   * it owns a stopped monitor or a call of its failed, each cut-off call
   * re-opened under its own id in its callee's session. A conversation with
   * no saved session gets the transcript
   * excerpt a pool hand-off gives a fresh one. When a pass the user started
   * is already live, the user's message continues the lead and the rest is
   * re-opened into that pass. `busy` when the run is still settling a pass.
   */
  async continueAfterRestart(
    runId: string,
    record: RestartContinuation,
  ): Promise<'continued' | 'busy' | 'gone'> {
    return (await this.continueCutOff(runId, record, null)).outcome;
  }

  /**
   * A run a crash held, continued because the user wrote into it: its message
   * is delivered in the pass that continues the run — handed to the lead after
   * its own continuation note — so it is never refused while that pass starts.
   * `item` is null when the run was already live, whose own delivery then
   * takes the message.
   */
  async continueWithMessage(
    runId: string,
    record: RestartContinuation,
    message: HeldRunMessage,
  ): Promise<RestartContinued> {
    return this.continueCutOff(runId, record, message);
  }

  private async continueCutOff(
    runId: string,
    record: RestartContinuation,
    message: HeldRunMessage | null,
  ): Promise<RestartContinued> {
    const em = this.em.fork();
    const found = await this.runDao.getById(runId, em);
    if (
      found === null ||
      found.teamId === null ||
      found.archivedAt !== null ||
      found.status === 'cancelled'
    ) {
      return { outcome: 'gone', item: null };
    }
    const run = assertTeamRun(found, runId);
    const team = await this.runTeams.teamOf(run, em);
    const lead = triggerMemberId(team);
    const nameOf = (memberId: string): string =>
      team.members.find((member) => member.id === memberId)?.name ?? memberId;
    const monitorsOf = (
      memberId: string | null,
      conversationId: string | null,
    ) =>
      record.monitors.filter(
        (monitor) =>
          monitor.memberId === memberId &&
          monitor.conversationId === conversationId,
      );
    const seedRecords =
      record.commands.length === 0
        ? []
        : readCallSeed(
            await this.kindRows.rowsOfView(runId, CALL_RECORDS, 'fresh'),
          ).records;
    const commandOwners = record.commands.flatMap((entry) =>
      entry.memberId === null
        ? []
        : [
            {
              memberId: entry.memberId,
              conversationId:
                entry.callId === null
                  ? null
                  : (callConversation(seedRecords, entry.callId)
                      ?.conversationId ?? entry.callId),
              command: entry.command,
            },
          ],
    );
    const commandsOf = (memberId: string, conversationId: string | null) =>
      commandOwners
        .filter(
          (owner) =>
            owner.memberId === memberId &&
            owner.conversationId === conversationId,
        )
        .map((owner) => owner.command);
    const callsOf = (memberId: string, conversationId: string | null) =>
      record.calls
        .filter(
          (call) =>
            call.callerMemberId === memberId &&
            call.callerConversationId === conversationId,
        )
        .map((call) => ({
          callId: call.callId,
          callee: nameOf(call.calleeMemberId),
        }));
    const failedOf = (memberId: string, conversationId: string | null) =>
      record.failedCalls
        .filter(
          (call) =>
            call.callerMemberId === memberId &&
            call.callerConversationId === conversationId,
        )
        .map((call) => ({
          callId: call.callId,
          callee: nameOf(call.calleeMemberId),
          again: call.again,
          resumable: call.resumable,
        }));
    const cutOff = new Set(record.turns.map((turn) => turn.memberId));
    const waits = readTerminalWaits(run.terminalWaits ?? null);
    const leadWait =
      lead === null ? undefined : waits.get(nodeSessionKey(runId, lead));
    const messagesOf = (wait: TerminalWait | undefined) =>
      this.messagesAtSeqs(runId, wait?.messageSeqs ?? [], em);
    const unsentOf = (key: string): string | null =>
      waits.get(key)?.prompt ?? null;
    const sessionOf = new Map(
      (await this.nodeStateDao.listByRun(runId, em)).map((state) => [
        state.memberId,
        state.agentSessionId,
      ]),
    );
    const leadMember = team.members.find(({ id }) => id === lead);
    const waited = await messagesOf(leadWait);
    const untaken =
      leadMember !== undefined &&
      cutOff.has(leadMember.id) &&
      !this.liveRuns.has(runId)
        ? await this.untakenByLead(run, leadMember, waited, sessionOf, em)
        : waited;
    const ownPrompt = async (memberId: string): Promise<string> => {
      const prompt = restartContinuationPrompt(record.cause, {
        working: cutOff.has(memberId) ? 'turn' : 'idle',
        calls: callsOf(memberId, null),
        failedCalls: failedOf(memberId, null),
        monitors: monitorsOf(memberId, null),
        commands: commandsOf(memberId, null),
        fresh: !sessionOf.get(memberId),
        userMessage:
          memberId === lead && untaken.length > 0
            ? { text: untaken.map(({ text }) => text).join('\n\n') }
            : null,
        unsent: unsentOf(nodeSessionKey(runId, memberId)),
      });
      return sessionOf.get(memberId)
        ? prompt
        : nodePoolHandOffPrompt(
            prompt,
            memberId,
            await this.itemDao.nodePoolContextRows(runId, memberId, em),
            RESTART_TRANSCRIPT_LEAD,
          );
    };
    const clause = interruptCauseClause(record.cause);
    const briefsOf = await this.conversationBriefs(runId, record.calls, em);
    const answersOf = callerAnswersOf(
      record.calls.length === 0
        ? []
        : await this.itemDao.rowsOfKinds(
            runId,
            ['call_question', 'call_answer'],
            undefined,
            em,
          ),
    );
    const calls = await Promise.all(
      [...record.calls]
        .sort(
          (a, b) => (callNumber(a.callId) ?? 0) - (callNumber(b.callId) ?? 0),
        )
        .map(async (recorded) => {
          const resumable = await this.resumableCallSession(
            team,
            recorded,
            run.cwd,
            briefsOf.get(recorded.callId) ?? [],
          );
          const call = { ...recorded, sessionId: resumable.sessionId };
          const sessionKey = callSessionKey(runId, call.conversationId);
          const unsent = unsentOf(sessionKey);
          const prompt = restartContinuationPrompt(record.cause, {
            working: 'call',
            calls: callsOf(call.calleeMemberId, call.conversationId),
            failedCalls: failedOf(call.calleeMemberId, call.conversationId),
            monitors: monitorsOf(call.calleeMemberId, call.conversationId),
            commands: commandsOf(call.calleeMemberId, call.conversationId),
            fresh: call.sessionId === null,
            brief: unsent === null ? resumable.missingBrief : null,
            answers: answersOf.get(call.callId),
            unsent,
          });
          return {
            call,
            sessionKey,
            said: await messagesOf(waits.get(sessionKey)),
            message:
              call.sessionId !== null
                ? prompt
                : callPoolHandOffPrompt(
                    prompt,
                    await this.itemDao.callRowsOf(
                      runId,
                      [call.conversationId, call.callId],
                      em,
                    ),
                    RESTART_TRANSCRIPT_LEAD,
                  ),
          };
        }),
    );
    const wakeIds = [
      ...new Set([
        ...cutOff,
        ...record.monitors.flatMap((monitor) =>
          monitor.memberId !== null && monitor.conversationId === null
            ? [monitor.memberId]
            : [],
        ),
        ...record.failedCalls.flatMap((call) =>
          call.callerConversationId === null ? [call.callerMemberId] : [],
        ),
      ]),
    ];
    const leadTurn = lead !== null && wakeIds.includes(lead);
    const wakes = await Promise.all(
      wakeIds
        .filter((memberId) => memberId !== lead)
        .map(async (memberId) => ({
          memberId,
          prompt: await ownPrompt(memberId),
        })),
    );
    const owedReports = record.owedReports ?? [];
    const owedNews = (
      memberId: string,
      conversationId: string | null,
    ): void => {
      const monitors = monitorsOf(memberId, conversationId);
      const failed = failedOf(memberId, conversationId);
      const commands = commandsOf(memberId, conversationId);
      if (
        monitors.length === 0 &&
        failed.length === 0 &&
        commands.length === 0
      ) {
        return;
      }
      this.sessions.oweKeyNote(
        conversationId === null
          ? nodeSessionKey(runId, memberId)
          : callSessionKey(runId, conversationId),
        [
          `[geniro] ${clause.charAt(0).toUpperCase()}${clause.slice(1)}${monitors.length > 0 ? ', which stopped your monitors' : ''}.`,
          ...(failed.length > 0 ? [failedCallsText(failed)] : []),
          ...(monitors.length > 0 ? [stoppedMonitorsText(monitors)] : []),
          ...(commands.length > 0 ? [stoppedCommandsText(commands)] : []),
        ].join(' '),
      );
    };
    const reached = new Set([
      ...calls.map(({ call }) => call.conversationId),
      ...wakeIds,
    ]);
    const alreadyLive = this.liveRuns.has(runId);
    const nameFailures = (
      memberId: string,
      conversationId: string | null,
    ): void =>
      this.callBroker.nameFailedCalls(
        runId,
        callerKey(memberId, conversationId),
        failedOf(memberId, conversationId).map(({ callId }) => callId),
      );
    const afterRegister = (): void => {
      for (const key of waits.keys()) {
        this.terminals?.givesAgain(key);
      }
      if (leadTurn && lead !== null && !alreadyLive) {
        nameFailures(lead, null);
      }
      for (const owner of [
        ...record.monitors,
        ...commandOwners,
        ...record.failedCalls.map((call) => ({
          memberId: call.callerMemberId,
          conversationId: call.callerConversationId,
        })),
      ]) {
        const key = owner.conversationId ?? owner.memberId;
        if (owner.memberId !== null && key !== null && !reached.has(key)) {
          reached.add(key);
          owedNews(owner.memberId, owner.conversationId);
        }
      }
      for (const { call, sessionKey, said, message } of calls) {
        if (said.length > 0) {
          this.callMessagesAgain.set(sessionKey, said);
        }
        const opened = this.callBroker.resumeCall(
          runId,
          {
            callId: call.callId,
            caller: callerKey(call.callerMemberId, call.callerConversationId),
            calleeId: call.calleeMemberId,
            conversationId: call.conversationId,
            mode: isCallMode(call.mode) ? call.mode : 'sync',
            sessionId: call.sessionId,
            member: call.member,
            note: `geniro continued this call after ${clause}.`,
          },
          message,
        );
        if ('refused' in opened) {
          this.callMessagesAgain.delete(sessionKey);
          this.terminals?.ended(runId, sessionKey);
          this.logger.warn(
            `run ${runId}: could not continue ${call.callId} after the restart: ${opened.refused}`,
          );
          void this.closeUncontinuedCall(runId, call, clause);
          owedNews(call.calleeMemberId, call.conversationId);
        } else {
          nameFailures(call.calleeMemberId, call.conversationId);
        }
      }
      for (const { memberId, prompt } of wakes) {
        if (!this.callBroker.wakeOwnConversation(runId, memberId, prompt)) {
          this.logger.warn(
            `run ${runId}: could not wake ${memberId} after the restart`,
          );
          owedNews(memberId, null);
        } else {
          nameFailures(memberId, null);
        }
      }
      for (const memberId of owedReports) {
        this.callBroker.drainCaller(runId, callerKey(memberId, null));
      }
    };
    const goesOn = new Set([
      ...calls.map(({ sessionKey }) => sessionKey),
      ...(leadTurn && lead !== null ? [nodeSessionKey(runId, lead)] : []),
    ]);
    for (const [key, { messageSeqs }] of [...waits]) {
      if (!goesOn.has(key)) {
        waits.delete(key);
        await this.noteNotSent(runId, messageSeqs, em);
      }
    }
    if (alreadyLive && lead !== null) {
      // The live turn of the lead is given these as notes below.
      waits.delete(nodeSessionKey(runId, lead));
    }
    // Kept until each agent took its own, or a stop during the start loses it.
    await this.runDao.setTerminalWaits(runId, terminalWaitsColumn(waits), em);
    if (alreadyLive) {
      if (leadTurn && lead !== null) {
        const unsent = leadWait?.prompt ?? null;
        if (unsent !== null) {
          this.sessions.oweKeyNote(
            nodeSessionKey(runId, lead),
            restartContinuationPrompt(record.cause, {
              working: 'turn',
              calls: [],
              monitors: [],
              unsent,
            }),
          );
        }
        for (const message of untaken) {
          this.sessions.oweKeyNote(
            nodeSessionKey(runId, lead),
            untakenMessageNote(record.cause, message),
          );
        }
        owedNews(lead, null);
      }
      afterRegister();
      return { outcome: 'continued', item: null };
    }
    const named = new Set([
      ...(leadTurn && lead !== null ? [nameOf(lead)] : []),
      ...calls.map(({ call }) => call.callId),
      ...wakes.map(({ memberId }) => nameOf(memberId)),
      ...owedReports.map(nameOf),
    ]);
    const continuing = {
      severity: 'info',
      message: `${clause.charAt(0).toUpperCase()}${clause.slice(1)} — continuing ${[...named].join(', ') || 'the run'}.`,
    };
    const leadNote = leadTurn && lead !== null ? await ownPrompt(lead) : null;
    try {
      if (message === null) {
        await this.walkAgain(em, run, leadNote ?? '', [], continuing, {
          leadTurn,
          afterRegister,
          again: untaken,
          unsent: leadWait?.prompt,
        });
        return { outcome: 'continued', item: null };
      }
      if (this.registry.has(runId)) {
        return { outcome: 'busy', item: null };
      }
      await this.persist(
        em,
        runId,
        null,
        await this.seqs.reserve(runId),
        'system',
        null,
        continuing,
      );
      const item = await this.walkAgain(
        em,
        run,
        leadNote === null ? message.text : `${leadNote}\n\n${message.text}`,
        message.images,
        null,
        {
          leadTurn: true,
          afterRegister,
          again: untaken,
          unsent: leadWait?.prompt,
        },
        message.storedText ?? message.text,
        message.review,
        { resends: message.resends },
      );
      if (lead !== null) {
        await this.terminals?.alsoGives(
          runId,
          nodeSessionKey(runId, lead),
          item.seq,
        );
      }
      return { outcome: 'continued', item };
    } catch (err) {
      if (err instanceof ConflictException && err.errorCode === 'RUN_BUSY') {
        return { outcome: 'busy', item: null };
      }
      throw err;
    }
  }

  /** Say of each user message at `seqs` that no agent got it, where it was sent. */
  private async noteNotSent(
    runId: string,
    seqs: readonly number[],
    em: EntityManager,
  ): Promise<void> {
    for (const seq of seqs) {
      const message = await this.itemDao.rowAtSeq(runId, seq, em);
      if (message === null) {
        continue;
      }
      const fields = asRecord(parseJsonColumn(message.payload));
      const deliveryId = asString(fields?.deliveryId);
      const callId = asString(fields?.callId);
      await this.itemDao.markUndelivered(runId, message.id);
      const row = mapEventToItem({
        type: 'follow_up_dropped',
        deliveryIds: [deliveryId ?? message.id],
      })!;
      await this.persist(
        em,
        runId,
        message.memberId,
        await this.seqs.reserve(runId),
        row.kind,
        row.role,
        {
          ...row.payload,
          ...(callId === null ? {} : { callId, nodeId: message.memberId }),
        },
      );
    }
  }

  /** The user's messages at `seqs`, as their agent is given them once more. */
  private async messagesAtSeqs(
    runId: string,
    seqs: readonly number[],
    em: EntityManager,
  ): Promise<UntakenMessage[]> {
    const messages: UntakenMessage[] = [];
    for (const seq of seqs) {
      const row = await this.itemDao.rowAtSeq(runId, seq, em);
      const message =
        row === null ? null : messageGivenAgain(this.attachments, runId, row);
      if (message !== null) {
        messages.push(message);
      }
    }
    return messages;
  }

  /**
   * The user's messages a stop cut off before the lead read them: `waited`,
   * those its turn held for a terminal, else the one it opened with. A
   * session of the lead's its CLI never saved is dropped on the way, from the
   * run and from `sessionOf`, so the lead continues in a fresh one.
   */
  private async untakenByLead(
    run: TeamRun,
    lead: TeamMember,
    waited: UntakenMessage[],
    sessionOf: Map<string, string | null>,
    em: EntityManager,
  ): Promise<UntakenMessage[]> {
    const runner = await this.ownRunner(run.id, lead);
    const stored = sessionOf.get(lead.id) ?? null;
    const sessionId = await this.reopenableByLead(run, lead, stored, em);
    if (stored !== null && sessionId === null) {
      await this.nodeStateDao.clearSessionId(run.id, lead.id, em);
      sessionOf.set(lead.id, null);
    }
    const adapter = this.adapterFor(runner.agent);
    const session = { configDir: runner.configDir ?? null, cwd: run.cwd };
    const newest = waited.at(-1);
    if (newest !== undefined) {
      const held =
        sessionId !== null &&
        (await adapter.sessionHoldsMessage({
          ...session,
          sessionId,
          messageId: newest.id,
        }));
      return held ? [] : waited;
    }
    const opening = await untakenMessage(
      { itemDao: this.itemDao, attachments: this.attachments, adapter },
      { runId: run.id, memberId: lead.id },
      { sessionId, ...session },
      em,
    );
    return opening === null ? [] : [opening];
  }

  /** {@link reopenableSession} of the lead's own conversation. */
  private async reopenableByLead(
    run: TeamRun,
    lead: TeamMember,
    sessionId: string | null,
    em: EntityManager,
  ): Promise<string | null> {
    if (
      sessionId === null ||
      this.sessions.peek(nodeSessionKey(run.id, lead.id)) !== null
    ) {
      return sessionId;
    }
    const runner = await this.ownRunner(run.id, lead);
    return reopenableSession(
      { itemDao: this.itemDao, adapter: this.adapterFor(runner.agent) },
      { runId: run.id, memberId: lead.id },
      { sessionId, configDir: runner.configDir ?? null, cwd: run.cwd },
      em,
    );
  }

  /** A member as its own conversation runs it now: its settings, or its pool member's. A pick for its next turn does not count yet. */
  async ownRunner(runId: string, node: TeamMember): Promise<TeamMember> {
    return poolMemberNode(node, await this.heldPoolMember(runId, node)) ?? node;
  }

  /**
   * A run whose continuation could not be started, ended the way a stop
   * nobody continues ends it: the red interrupted row, every open turn and
   * call closed, the run `failed`. Nothing when a pass owns the run again.
   */
  async abandonRestartContinuation(
    runId: string,
    cause: InterruptCause,
    declined = false,
  ): Promise<void> {
    if (this.registry.has(runId)) {
      return;
    }
    const em = this.em.fork();
    const waits = readTerminalWaits(
      await this.runDao.terminalWaitsOf(runId, em),
    );
    await this.runDao.setTerminalWaits(runId, null, em);
    for (const { messageSeqs } of waits.values()) {
      await this.noteNotSent(runId, messageSeqs, em);
    }
    const clause = interruptCauseClause(cause);
    const lastActivity = (
      await this.itemDao.latestItemAtPerRun([runId], em)
    ).get(runId);
    const message = `team run interrupted — ${clause} while it was running, and ${declined ? 'you chose not to continue it' : 'it could not be continued'}`;
    const seq = await this.seqs.reserve(runId);
    await this.persist(em, runId, null, seq, 'error', null, {
      message,
      interrupted: true,
      interruptCause: cause,
    });
    await this.flagInterrupted(runId, cause, seq, message, lastActivity);
    const history = await this.itemDao.rowsOfKinds(
      runId,
      [...OPEN_WORK_KINDS],
      undefined,
      em,
    );
    const openTurns = openNodeTurns(history);
    const closing =
      openTurns.length +
      openTurns.filter((turn) => turn.stretchOpen).length +
      turnsLeftForContinuation(history).length +
      openCalls(history).length;
    await this.closeOpenMemberWork(
      em,
      runId,
      history,
      closing > 0 ? await this.seqs.reserve(runId, closing) : 0,
      {
        member: 'interrupted',
        call: `${CALLEE_INTERRUPTED_ERROR} — ${clause} before the call finished`,
      },
      lastActivity,
    );
    await this.setRunStatus(em, runId, 'failed');
  }

  /** The daemon's own flag for a run a stop cut off: once per cause, the minutes from its last row before the stop to now. */
  private async flagInterrupted(
    runId: string,
    cause: InterruptCause,
    seq: number | null,
    message: string,
    lastActivityAt: Date | undefined,
  ): Promise<void> {
    const now = Date.now();
    await this.flags?.raiseAutomatic(runId, {
      cause: autoFlagCause.interrupted(cause),
      seq,
      memberId: null,
      conversationId: null,
      caller: null,
      summary: `Team run interrupted: ${interruptCauseClause(cause)}`,
      detail: message,
      minutesLost: minutesLostBetween(lastActivityAt?.getTime() ?? now, now),
    });
  }

  /**
   * A cut-off call's saved session, or null when its CLI never wrote it — a
   * session assigned at spawn whose process died before the CLI read its
   * prompt — so the call continues fresh with its transcript excerpt.
   * `missingBrief` is the last of `briefs`, a call on a thread, when its
   * session saved the thread's earlier prompts but not this one, so it is
   * given again.
   */
  private async resumableCallSession(
    team: Team,
    call: RestartContinuationCall,
    cwd: string | null,
    briefs: readonly string[],
  ): Promise<{ sessionId: string | null; missingBrief: string | null }> {
    const sessionId = call.sessionId;
    const callee = team.members.find(
      (member) => member.id === call.calleeMemberId,
    );
    if (sessionId === null || callee === undefined) {
      return { sessionId, missingBrief: null };
    }
    const runner =
      (call.member !== null ? poolMemberNode(callee, call.member) : null) ??
      callee;
    const resumability = await this.adapterFor(runner.agent)
      .sessionResumable({
        sessionId,
        configDir: runner.configDir ?? null,
        cwd,
        prompts: briefs,
      })
      .catch(() => 'resumable' as const);
    return {
      sessionId: resumability === 'unsaved' ? null : sessionId,
      missingBrief:
        resumability === 'prompt-missing' ? (briefs.at(-1) ?? null) : null,
    };
  }

  /**
   * For each cut-off call on a thread, the briefs of its conversation's calls
   * up to it, oldest first — what its resumed session should hold, in order.
   * A first call has none: its session holds no earlier call.
   */
  private async conversationBriefs(
    runId: string,
    calls: readonly RestartContinuationCall[],
    em: EntityManager,
  ): Promise<Map<string, string[]>> {
    const onThread = calls.filter(
      (call) => call.conversationId !== call.callId,
    );
    if (onThread.length === 0) {
      return new Map();
    }
    const records = readCallSeed(
      await this.kindRows.rowsOfView(runId, CALL_RECORDS, 'fresh'),
    ).records;
    const briefs = new Map<string, string[]>();
    for (const call of onThread) {
      const upTo = callNumber(call.callId) ?? 0;
      const callIds = (
        callConversation(records, call.callId)?.callIds ?? [call.callId]
      ).filter((callId) => (callNumber(callId) ?? 0) <= upTo);
      briefs.set(
        call.callId,
        callBriefsOf(await this.itemDao.callRowsOf(runId, callIds, em)),
      );
    }
    return briefs;
  }

  /** A cut-off call the continuation could not re-open, closed as today. */
  private async closeUncontinuedCall(
    runId: string,
    call: RestartContinuationCall,
    clause: string,
  ): Promise<void> {
    try {
      await this.persist(
        this.em.fork(),
        runId,
        call.callerMemberId,
        await this.seqs.reserve(runId),
        'call_result',
        null,
        {
          callId: call.callId,
          callerNodeId: call.callerMemberId,
          ...(call.callerConversationId !== null
            ? { callerConversationId: call.callerConversationId }
            : {}),
          calleeNodeId: call.calleeMemberId,
          mode: call.mode,
          status: 'error',
          error: `${CALLEE_INTERRUPTED_ERROR} — ${clause} before the call finished`,
        },
      );
    } catch (err) {
      this.logger.error(
        `run ${runId}: could not close ${call.callId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * The adapter driving one agent kind — the single kind→adapter dispatch in
   * this file. Every other per-CLI decision asks the adapter it returns; an
   * `if (agent === …)` anywhere else is a missing abstract method.
   */
  private adapterFor(kind: AgentKind): AgentAdapter {
    return this.adapters.for(kind);
  }

  /**
   * Write a team run's status AND announce it — the same helper the chat
   * path uses, so the two cannot drift. The chat sidebar lists team runs
   * beside chats, and a status written without the announce leaves that row's
   * badge stale until something else forces a refetch: "still running with no
   * active jobs", fixed for one row type and not the other.
   */
  private async setRunStatus(
    em: EntityManager,
    runId: string,
    status: RunStatus,
    announce: RunStatusAnnounce = {},
  ): Promise<void> {
    await writeRunStatus(
      {
        runDao: this.runDao,
        bus: this.bus,
        wallTurns: this.wallTurns,
        awaitingOf: (id) => this.approvals.awaitingFor(id),
      },
      em,
      runId,
      status,
      announce,
    );
  }

  /**
   * What a run's ending says to whoever is not looking at it: the answer its
   * card shows, and whether the turn that ended it brought nothing new.
   */
  private async endingWords(
    runId: string,
    status: RunStatus | NodeOutcome,
    quiet: boolean,
  ): Promise<LeadEnding> {
    if (status !== 'completed') {
      return {};
    }
    const ending = await this.threadAnswers?.endingOf(runId);
    return {
      summary: ending?.text ?? null,
      ...quietly(quiet),
      ...(ending?.answered === true ? { answered: true } : {}),
    };
  }

  /**
   * Whether the run still has a monitor running, which is what makes a turn
   * its monitors' progress woke no news when it ends (`hostTurn`): the agent
   * went back to waiting. A woken turn that ends with every monitor stopped
   * finished the work they watched, and its ending is announced.
   */
  private stillMonitoring(runId: string): boolean {
    return (this.monitors?.stillRunning(runId).length ?? 0) > 0;
  }

  /**
   * The run-start composition (library lookup → run start) lives in the
   * service layer so the controller stays one-call and a future run-start
   * guard cannot be bypassed from the route.
   */
  async startRunBySlug(
    slug: string,
    input: Omit<StartTeamRunInput, 'slug' | 'team'>,
  ): Promise<RunWire> {
    return this.messageSends.startRun(
      input.runId,
      async (runId) => (await this.listRuns('all', { runId }))[0],
      async () => {
        const { team } = await this.store.get(slug);
        return this.startRun({ ...input, slug, team });
      },
    );
  }

  /** A chat with a saved agent: a run of that one agent, which others may join. */
  startAgentRun(
    agentId: string,
    input: Omit<StartTeamRunInput, 'slug' | 'team' | 'agent'> & {
      settings?: TeamOverlayMemberSettings;
    },
  ): Promise<RunWire> {
    const { settings, ...rest } = input;
    return this.messageSends.startRun(
      input.runId,
      async (runId) => (await this.listRuns('all', { runId }))[0],
      () =>
        this.startRun({
          ...rest,
          slug: agentTeamIdOf(agentId),
          team: NOBODY,
          agent: {
            id: agentId,
            ...(settings === undefined ? {} : { settings }),
          },
        }),
    );
  }

  /**
   * Create the run + pending member states, persist the seed message, kick off
   * the pass, and return immediately — the transcript streams over the
   * bus → WS while the team works.
   */
  async startRun(input: StartTeamRunInput): Promise<RunWire> {
    const cwd = resolveValidCwd(input.cwd);
    const scopeFacts = {
      taskId: input.taskId ?? null,
      cwd,
      projectId: input.projectId,
    };
    const placement = await this.projectScope.placeNewRun(scopeFacts);
    const alone =
      input.agent === undefined
        ? null
        : await this.overlays.agentAlone(
            input.agent.id,
            placement.projectId,
            input.agent.settings,
          );
    const effective =
      alone === null
        ? await this.overlays.effective(
            input.slug,
            input.team,
            placement.projectId,
          )
        : {
            slug: agentTeamIdOf(alone.agentId),
            base: alone.team,
            team: alone.team,
            overlay: null,
          };
    const runTeam = input.membersInAuto
      ? everyMemberInAuto(effective.team)
      : effective.team;
    const [asks] =
      alone !== null && input.startedUnattended ? membersThatAsk(runTeam) : [];
    if (asks !== undefined) {
      throw new BadRequestException(
        'NEEDS_PERSON',
        `${asks} asks before it acts, and nobody is there to answer a scheduled run. Let it work on its own (Auto), backups included, or pick somebody else`,
      );
    }
    this.refuseWithheldCommandIn(teamSnapshotOf(runTeam), input.prompt);
    await this.assertMembersReady(runTeam);
    // Member settings are resolved HERE rather than per turn, for the same two
    // reasons `cwd` is: a bad config directory is a configuration mistake, so
    // refusing the run names it once up front instead of failing one member
    // halfway through the run — and the CANONICAL path is what the turn must
    // spawn with, since that is what was actually checked. The CLI itself would
    // say nothing: it ignores an unusable --plugin-dir silently
    // (probe-verified), which reads as "this member has no MCP servers".
    const { team, dropped } = await this.assertRunnable(runTeam);
    const lead = triggerMemberId(team);

    // Which sidebar group claims this run — by the TEAM first, which is the
    // rule a team exists for: one team runs over a dozen repositories,
    // so no folder names its runs. Resolved here for the reason the chat
    // service resolves its own here: this is the one place a team run row
    // is created, so the rule cannot be missed by a second caller.
    // A caller that names one WINS (a task run, for its project's group), and
    // a project chosen at start files the run in that project's group: both
    // are deliberate answers about where this run belongs, where the rule is
    // a guess made from a folder the run does not work in. An explicit null
    // is a caller saying "no group", which is also an answer — hence
    // `!== undefined` rather than a `??` that would re-resolve it.
    const groupId =
      input.groupId !== undefined
        ? input.groupId
        : await this.groups.groupForNewRun({
            cwd,
            teamId: librarySlugOf(effective.slug),
            teamChild: effective.overlay?.child ?? null,
            chosenProjectGroupId: placement.chosenProjectGroupId,
          });
    const placed = placedFacts(
      { ...scopeFacts, teamSlug: librarySlugOf(effective.slug) },
      placement,
    );
    const { indexIds, ...memory } = await this.memory.runSnapshot(
      placed,
      input.prompt,
    );
    const knowledge = await this.knowledge.runSnapshot(placed);
    const commitIdentity =
      (await this.commitAttribution?.snapshot(
        placement.projectId,
        runTeam.commitAttribution,
      )) ?? null;
    const em = this.em.fork();
    const run = await this.runDao.create(
      {
        ...(input.runId === undefined ? {} : { id: input.runId }),
        teamId: effective.slug,
        teamChild: effective.overlay?.child ?? null,
        workerName:
          alone === null
            ? (effective.overlay?.name ?? null)
            : (runTeam.members[0]?.name ?? null),
        ...(alone === null
          ? {}
          : { teamOrigin: AGENT_ORIGIN, agentId: alone.agentId }),
        startedUnattended: input.startedUnattended === true ? true : null,
        startedFrom: input.startedFrom ?? null,
        profileId: (await this.profiles?.ownId()) ?? null,
        // The team as it is NOW, kept with the run: a later edit of the
        // library team must not reach this run (`Run.teamSnapshot`).
        teamSnapshot: teamSnapshotOf(runTeam),
        teamBaseSnapshot: teamSnapshotOf(effective.base),
        teamOverlaySnapshot: effective.overlay
          ? JSON.stringify(effective.overlay)
          : null,
        stageProgress: initialStageProgress(runTeam),
        groupId,
        status: 'running',
        agentKind: null,
        cwd,
        model: null,
        // Snapshotted at run start, exactly as a chat does it — blank
        // normalizes to null so a cleared box and an untouched one are one
        // state. Every member of this run then composes the same text.
        customInstructions: input.customInstructions?.trim() || null,
        replyLanguage: input.replyLanguage?.trim() || null,
        projectId: placement.projectId,
        projectSource: placement.source,
        projectInstructions: placement.instructions,
        ...memory,
        ...knowledge,
        commitIdentity,
        taskInstructions: input.taskInstructions?.trim() || null,
        agentOptions: writeAgentOptions(input.agentOptions),
        startSha: input.startSha ?? null,
        startDirty: input.startDirty ?? null,
        // NOT the team's name. A stamped title reads as "this run has been
        // named", which is what kept `ChatTitleService` off team runs
        // entirely — so every run of one team carried the identical row and
        // the sidebar said which TEAM three times and which TASK not once
        // (reported as "title generation should work for team as well").
        // Left null, `title === null` means unnamed here exactly as it does for
        // a chat, and the seed prompt names it a moment later. Nothing is
        // nameless in between: the renderer's own `runLabel` already falls back
        // to the team's name for an untitled team run, which is also
        // where that name now lives permanently — as the row's label chip.
        //
        // A CALLER may still name one, and exactly one does: a task run, whose
        // card carries a title a person wrote. That is the opposite of the
        // stamp this null exists to prevent — it names the WORK rather than
        // restating which team ran it.
        title: input.title?.trim() || null,
        taskId: input.taskId ?? null,
        taskIdentifier: input.taskIdentifier ?? null,
        workplace: input.workplace ?? null,
      },
      em,
    );
    // Announced as soon as the row is durable, ahead of the claim: every
    // refusal below leaves this row behind, and it must still be announced.
    this.bus.publishRunCreated({
      runId: run.id,
      createdAt: run.createdAt.toISOString(),
    });
    await this.memory.countIndexShows(indexIds);
    if (!this.registry.tryClaim(run.id)) {
      throw new ConflictException('RUN_BUSY', 'run is already executing');
    }
    // Call tokens are minted per caller member inside drive(); nothing to
    // revoke here yet — the catch keeps the
    // revokeRun call for symmetry with the settle path.
    let seed: { stored: AttachmentWire[]; turnImages: TurnImage[] };
    try {
      seed = this.storeImages(run.id, input.images ?? []);
      for (const member of runTeam.members) {
        await this.nodeStateDao.createPending(run.id, member.id, em);
      }
      await this.setRunStatus(em, run.id, 'running');
    } catch (err) {
      // Failed before drive() registered the aggregate handle — drop the claim
      // and any call tokens, and close the run so it is not wedged as
      // permanently busy/running (mirror of the chat turn's pre-handle catch).
      this.registry.release(run.id);
      this.callTokens.revokeRun(run.id);
      await this.setRunStatus(em, run.id, 'failed').catch(() => {});
      throw err;
    }

    if (!this.registry.canStart(run.id)) {
      this.registry.release(run.id);
      this.callTokens.revokeRun(run.id);
      await this.setRunStatus(em, run.id, 'failed');
      throw new ConflictException(
        'RUN_STOPPING',
        'daemon shutdown started before the team could launch',
      );
    }
    this.markRootsStarting(run.id, lead);
    this.noteCallScope(run);
    this.drive(
      em,
      run.id,
      team,
      {
        cwd,
        seedPrompt: input.prompt,
        storedSeed: input.storedPrompt,
        seedTypedAt: input.typedAt,
        lead,
        customInstructions: run.customInstructions,
        replyLanguage: run.replyLanguage,
        projectInstructions: run.projectInstructions,
        memoryIndex: run.memoryIndex,
        knowledgeIndex: run.knowledgeIndex,
        nativeMemoryOff: run.nativeMemoryOff === true,
        commitIdentity: run.commitIdentity,
        commitTeam: this.commitAttribution?.teamOf(run) ?? null,
        taskInstructions: run.taskInstructions,
        agentOptions: readAgentOptions(run.agentOptions),
        resumeSessions: new Map(),
        nodePoolMembers: new Map(),
        nodePoolPins: new Map(),
        nodeWindows: new Map(),
        callSeed: null,
        seedPersisted: false,
        seedMessageId: randomUUID(),
        seedImages: seed.turnImages,
        seedAttachments: seed.stored,
      },
      dropped,
    );

    const projectNames = await this.projectScope.liveNamesOf([run.projectId]);
    return runToWire(
      run,
      null,
      null,
      0,
      null,
      0,
      0,
      0,
      this.workingRoots.get(run.id)?.size ?? 0,
      null,
      0,
      projectNames.get(run.projectId ?? '') ?? null,
      false,
      null,
      null,
      null,
      null,
      0,
      [],
      this.pullRequestNews?.chatFix(run),
    );
  }

  async cancel(runId: string): Promise<{ cancelled: boolean }> {
    await messagesArrived(runId);
    const em = this.em.fork();
    // Kind-guarded mirror of ChatService.cancel (shared assert — the two
    // cancels converge on one registry key) + the 404 the chat siblings return.
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    if (
      !this.registry.has(runId) &&
      readRestartContinuation(run.restartContinuation ?? null)?.held === true
    ) {
      return { cancelled: await this.heldDecline(runId) };
    }
    const driving = this.drivesStarting.get(runId);
    if (driving !== undefined) {
      driving.stopped = true;
    }
    this.userQuestions?.stopAsking(runId);
    for (const listener of this.stopListeners) {
      listener(runId);
    }
    // Before the cancel, which can end a process at once: that ending says it
    // was the Stop's too.
    this.sessions.noteUserStop(runId);
    this.commandEndWakes?.forgetRun(runId);
    // The run's monitors and the checks of its goals end with it, waking nobody.
    this.monitors?.stopRun(runId, 'thread-stop');
    this.goalChecks?.stopRun(runId);
    this.cacheKeepAlive?.stopRun(runId);
    this.browser?.stopWaits(runId);
    const cancelled = this.registry.cancel(runId);
    if (this.shuttingDown && run.status === 'running') {
      // The pass leaves its ending to the next boot, which must find a Stop.
      await this.setRunStatus(em, runId, 'cancelled');
    }
    if (!cancelled) {
      // No pass to cancel, yet a kept process can still be waiting for work it
      // detached to wake it.
      this.sessions.closeStoppedRun(runId);
    }
    return { cancelled };
  }

  /**
   * Wake one of a run's conversations with a monitor's output, as a turn of
   * its own after the one it is in: `busy` while that conversation's turn
   * runs (the caller holds the output for {@link onConversationTurnEnded}),
   * `refused` when no pass of the run can take it — stopped, deleted, or a
   * callee conversation whose call has already settled. `onDropped` is told
   * when a wake answered `woken` is dropped after all, before its turn could
   * start: `requeue` true when a user's message started the run's next pass
   * meanwhile (the caller holds the output again for that conversation's next
   * turn end), false when the run was stopped (the caller records what it
   * carried). `onStarted` is told once the turn holds the conversation: a
   * message sent from then on waits for that turn and joins it. With
   * `onNotStarted` the two are told as {@link TurnOpening} says.
   */
  wakeConversation(
    runId: string,
    caller: string,
    prompt: string,
    row: HostRowWire,
    onDropped: (requeue: boolean) => void = () => undefined,
    opener: HostWakeOpener = 'monitor',
    onStarted: () => void = () => undefined,
    onNotStarted?: (reason?: string) => void,
  ): MonitorWake {
    return (
      this.monitorWakers.get(runId)?.(
        caller,
        prompt,
        row,
        onDropped,
        opener,
        onStarted,
        onNotStarted,
      ) ?? 'refused'
    );
  }

  /**
   * Whether a wake this run took — a monitor's output, a host wake — is still
   * on its way to the turn it opens, when the run reads neither running nor
   * as holding the output any more.
   */
  holdsOpeningWake(runId: string): boolean {
    return this.wakesOpening.get(runId)?.() ?? false;
  }

  /** Whether any member still has a detached command or a background sub-agent out. */
  holdsBackgroundWork(runId: string): boolean {
    return (
      this.backgroundWork.shellsOpen(runId) > 0 ||
      this.backgroundWork.subagentsOut(runId) > 0
    );
  }

  canWake(runId: string): boolean {
    return (
      this.monitorWakers.has(runId) && this.wakerStopped.get(runId)?.() !== true
    );
  }

  async continueAsHost(
    runId: string,
    memberId: string,
    text: string,
    row: Record<string, unknown>,
  ): Promise<boolean> {
    try {
      return await this.continueThroughLead(runId, memberId, text, row);
    } catch (err) {
      this.logger.warn(
        `team run ${runId}: could not continue it through ${memberId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  /**
   * {@link continueAsHost}, throwing what refused the pass; false when
   * `memberId` leads no run that can go on. `opening` is told how a pass that
   * started fared.
   */
  async continueThroughLead(
    runId: string,
    memberId: string,
    text: string,
    row: Record<string, unknown>,
    opening?: TurnOpening,
  ): Promise<boolean> {
    const em = this.em.fork();
    const found = await this.runDao.getById(runId, em);
    if (found === null || found.teamId === null || found.archivedAt !== null) {
      return false;
    }
    const run = assertTeamRun(found, runId);
    const team = await this.runTeams.teamOf(run, em);
    if (triggerMemberId(team) !== memberId) {
      return false;
    }
    if (opening === undefined) {
      await this.walkAgain(em, run, text, [], row);
      return true;
    }
    const told = toldOnce(opening);
    await this.walkAgain(em, run, text, [], row, {
      leadTurn: true,
      opening: told,
    });
    void (this.drivesStarting.get(runId)?.ready ?? Promise.resolve())
      .then(() => this.registry.settled(runId))
      .then(() => told.onNotStarted());
    return true;
  }

  /** Into the lead's running turn, when a message from another thread can go there. */
  async joinThreadMessage(
    runId: string,
    join: ThreadMessageJoin,
  ): Promise<ThreadMessageJoinAnswer> {
    return (await this.liveRuns.get(runId)?.joinThreadMessage(join)) ?? 'idle';
  }

  /** Geniro's own word to every member at work in a call of this run; it opens no turn. */
  tellWorkingMembers(runId: string, word: HostWord): void {
    this.callBroker.tellOpenCalls(runId, word);
  }

  /**
   * Open the lead a turn of its own for a waiting message: `prompt` opens it
   * and the turn's drain carries the message. A settled run is walked again
   * when it completed, or failed and `revivesFailed` says the user asked; a
   * stopped one starts nothing on its own.
   */
  async wakeLeadForThreadMessage(
    runId: string,
    prompt: string,
    row: HostRowWire,
    onDropped: (requeue: boolean) => void,
    revivesFailed = false,
  ): Promise<MonitorWake> {
    const em = this.em.fork();
    const found = await this.runDao.getById(runId, em);
    if (found === null || found.archivedAt !== null) {
      return 'refused';
    }
    const run = assertTeamRun(found, runId);
    const lead = triggerMemberId(await this.runTeams.teamOf(run, em));
    if (lead === null) {
      return 'refused';
    }
    const woke = this.wakeConversation(
      runId,
      callerKey(lead, null),
      prompt,
      row,
      onDropped,
      'host',
    );
    const walksAgain =
      run.status === 'completed' || (revivesFailed && run.status === 'failed');
    if (woke !== 'refused' || !walksAgain) {
      return woke;
    }
    return (await this.continueAsHost(runId, lead, prompt, { ...row }))
      ? 'woken'
      : 'refused';
  }

  /** The conversation a message to this team run reaches, or null. */
  async threadLeadCaller(runId: string): Promise<string | null> {
    const em = this.em.fork();
    const found = await this.runDao.getById(runId, em);
    if (found === null || found.teamId === null) {
      return null;
    }
    const lead = triggerMemberId(
      await this.runTeams.teamOf(assertTeamRun(found, runId), em),
    );
    return lead === null ? null : callerKey(lead, null);
  }

  /** A member's name as a thread shows it. */
  async memberNameOf(runId: string, memberId: string): Promise<string> {
    const em = this.em.fork();
    const found = await this.runDao.getById(runId, em);
    if (found === null || found.teamId === null) {
      return memberId;
    }
    const team = await this.runTeams.teamOf(assertTeamRun(found, runId), em);
    return (
      team.members.find((member) => member.id === memberId)?.name ?? memberId
    );
  }

  /** What the lead's own conversation last measured, for the cold-wake rule. */
  async leadCacheFacts(runId: string): Promise<ConversationCacheFacts | null> {
    const caller = await this.threadLeadCaller(runId);
    if (caller === null) {
      return null;
    }
    const lead = callerNodeOf(caller);
    let clock: TurnCacheClock | undefined;
    const statedTtls = new Map<string, number>();
    for (const turn of await this.kindRows.rowsOf(
      runId,
      USAGE_ITEM_KINDS,
      'fresh',
    )) {
      if (turn.memberId !== lead) {
        continue;
      }
      const payload = asRecord(parseJsonColumn(turn.payload));
      const agentKind = turnMemberOf(payload)?.agentKind ?? '';
      if (typeof payload?.callId !== 'string') {
        clock = advanceCacheClock(
          clock,
          turn.createdAt,
          payload,
          statedTtls.get(agentKind) ?? null,
        );
      }
      const stated = statedTtlOf(payload);
      if (stated !== null) {
        statedTtls.set(agentKind, stated);
      }
    }
    const row = await this.nodeStateDao.getByRunNode(
      runId,
      lead,
      this.em.fork(),
    );
    return {
      endedAt: clock?.endedAt ?? null,
      promptCacheTtlMs: clock?.promptCacheTtlMs ?? null,
      contextTokens: row?.contextTokens ?? null,
      contextWindowTokens: row?.contextWindowTokens ?? null,
    };
  }

  /** Whether a pass of this run is under way, so calls go into it rather than opening one. */
  isInPass(runId: string): boolean {
    return this.registry.has(runId);
  }

  /** Whether a pass was opened and has not taken its work yet. */
  isOpeningPass(runId: string): boolean {
    return this.drivesStarting.has(runId);
  }

  /** Be told when the user stops a run; returns the unsubscribe. */
  onStopped(listener: (runId: string) => void): () => void {
    this.stopListeners.add(listener);
    return () => {
      this.stopListeners.delete(listener);
    };
  }

  onRunSettledCompleted(listener: (runId: string) => void): () => void {
    this.runSettledListeners.add(listener);
    return () => {
      this.runSettledListeners.delete(listener);
    };
  }

  private notifyRunSettledCompleted(runId: string): void {
    for (const listener of this.runSettledListeners) {
      try {
        listener(runId);
      } catch (err) {
        this.logger.error(
          `team run ${runId}: a settle listener failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  /** Be told whenever one of a run's conversations ends its turn. */
  onConversationTurnEnded(
    listener: (runId: string, caller: string) => void,
  ): () => void {
    this.conversationTurnEndListeners.add(listener);
    return () => {
      this.conversationTurnEndListeners.delete(listener);
    };
  }

  private notifyConversationTurnEnded(runId: string, caller: string): void {
    for (const listener of this.conversationTurnEndListeners) {
      try {
        listener(runId, caller);
      } catch (err) {
        this.logger.error(
          `team run ${runId} conversation ${caller}: a turn-end listener failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  /**
   * Installed by the restart continuation — see {@link heldContinuation} and
   * {@link heldDecline}.
   */
  setHeldContinuation(
    continueHeld: (
      runId: string,
      message: HeldRunMessage,
    ) => Promise<ItemWire | null>,
    declineHeld: (runId: string) => Promise<boolean>,
  ): void {
    this.heldContinuation = continueHeld;
    this.heldDecline = declineHeld;
  }

  /** Installed by the board — see {@link startedByCard}. */
  setStartedByCard(check: (run: TeamRun) => Promise<boolean>): void {
    this.startedByCard = check;
  }

  /** Whether every pass of `run` works in `auto` because a board card started it, whatever is picked in it. */
  worksForCard(run: TeamRun): Promise<boolean> {
    return this.startedByCard(run);
  }

  /** Installed by the monitor delivery — see {@link monitorOutputHeld}. */
  setMonitorOutputHeld(
    check: (runId: string, caller: string) => boolean,
  ): void {
    this.monitorOutputHeld = check;
  }

  /** A callee's monitor ended unannounced: its held call may settle now. */
  reviewMonitorHold(runId: string, caller: string): void {
    this.callBroker.reviewHeldCallee(runId, caller);
  }

  /**
   * A follow-up message for a team run — handed to the agents its trigger
   * feeds, as though the trigger had fired again with this text.
   *
   * REPORTED as "i should be able to add message for team. In this case it
   * will just go to same trigger": the composer of a team run was disabled
   * outright, so a run could only be followed up by starting another that
   * remembered nothing of this one.
   *
   * Two shapes, decided by whether the run is still being walked. A LIVE run
   * holds those agents' processes, so the message joins the conversation each
   * one is in (`deliverFollowUp`, inside `driveResolved`). A SETTLED run is
   * walked again from its trigger with this message as the seed, every member
   * resuming its own earlier session — the same team and the same
   * conversations, one more pass.
   */
  async sendMessage(
    runId: string,
    text: string,
    images: SendMessageImage[] = [],
    clientMessageId?: string,
    backgroundWork?: FollowUpBackgroundWork,
    /** What the user's row keeps when it must not hold `text` itself (a card's hidden field). */
    storedText?: string,
    /** The review this message sends, which waits for the lead's turn to end. */
    review?: ReviewDelivery,
    pressTrace?: PressTrace,
    /** The queue's own send, not a press: refused while a question waits for the user or the lead could not sign in. */
    waitForAnswer = false,
    resends?: readonly string[],
    /** {@link SendExtras.byPerson}; left out for a message of geniro's own. */
    byPerson?: boolean,
    /** {@link SendExtras.ownTurn}. */
    ownTurn?: boolean,
    /** {@link SendExtras.typedAt}. */
    typedAt?: string,
    /** Written from the manager's chat or the Inbox: its answer is shown there too. */
    fromManager?: boolean,
  ): Promise<ItemWire> {
    const sentEm = this.em.fork();
    const sentRun = await this.assertRunTakesMessage(
      sentEm,
      runId,
      text,
      images,
    );
    this.profiles?.assertOwns(sentRun);
    if (byPerson !== undefined) {
      await this.runDao.noteAttended(sentRun, byPerson, sentEm);
    }
    const byPersonActs = byPerson
      ? {
          beforeHandOff: () => {
            void this.pullRequestNews?.personActed(runId);
          },
        }
      : {};
    if (waitForAnswer) {
      await this.assertLeadCanSignIn(sentRun, sentEm);
    }
    this.commandEndWakes?.userSpoke(runId);
    return this.messageSends.send(
      runId,
      { text, storedText },
      clientMessageId,
      async ({ said, resent, paused }) => {
        const em = paused ? this.em.fork() : sentEm;
        const run = paused
          ? await this.assertRunTakesMessage(em, runId, text, images)
          : sentRun;
        const held =
          readRestartContinuation(run.restartContinuation ?? null)?.held ===
          true;
        if (
          waitForAnswer &&
          (this.approvals.awaitingFor(runId) === 'question' ||
            this.memberQuestionCards?.raisingQuestion(runId) === true)
        ) {
          throw awaitsAnswer();
        }
        const answered =
          resends === undefined || resends.length === 0
            ? null
            : await this.resentAnswerOf(em, run, resends, resent);
        if (answered !== null) {
          if (held) {
            throw new ConflictException(
              'RUN_HELD',
              'Not sent: choose whether this team continues first, then send the answer again.',
            );
          }
          return this.answerOtherMember(
            em,
            run,
            answered.memberId,
            said,
            images,
            { resends, ...byPersonActs },
            answered.cardId ?? undefined,
          );
        }
        // Not awaited: the message must reach the run in this same tick, ahead
        // of any wake already scheduled for it.
        void this.memberQuestionCards?.retireForUserMessage(runId);
        if (held) {
          byPersonActs.beforeHandOff?.();
          const continued = await this.heldContinuation(runId, {
            ...said,
            images,
            review: review?.payload,
            resends,
          });
          if (continued !== null) {
            return continued;
          }
        }
        return this.deliverOrWalk(
          em,
          run,
          said.text,
          images,
          backgroundWork,
          said.storedText,
          review,
          { resends, ownTurn, typedAt, ...byPersonActs },
        );
      },
      pressTrace,
      resends,
      fromManager,
    );
  }

  /**
   * The pictures of an answer the run already has, as its next message. Unlike
   * a message the user types, they leave every other question open.
   */
  async sendAnswerImages(
    runId: string,
    images: SendMessageImage[],
    beforeHandOff?: () => void,
    /** The member whose question they answer. */
    memberId?: string,
  ): Promise<ItemWire> {
    const em = this.em.fork();
    const run = await this.assertRunTakesMessage(em, runId, '', images);
    this.profiles?.assertOwns(run);
    const team = await this.runTeams.teamOf(run, em);
    if (
      memberId !== undefined &&
      memberId !== triggerMemberId(team) &&
      team.members.some((member) => member.id === memberId)
    ) {
      return this.answerOtherMember(em, run, memberId, { text: '' }, images, {
        beforeHandOff,
      });
    }
    return this.deliverOrWalk(
      em,
      run,
      '',
      images,
      undefined,
      undefined,
      undefined,
      { beforeHandOff },
    );
  }

  /**
   * The member beside the lead a message goes to when it sends an unsent answer
   * again, and the card it answers; null when it is the lead's. Refused rather
   * than sent to somebody who did not ask.
   */
  private async resentAnswerOf(
    em: EntityManager,
    run: TeamRun,
    resends: readonly string[],
    rows: ThreadRead['resent'],
  ): Promise<{ memberId: string; cardId: string | null } | null> {
    const team = await this.runTeams.teamOf(run, em);
    const lead = triggerMemberId(team);
    const owners = await Promise.all(
      rows.map((row) => unsentOwner(this.itemDao, run.id, row, lead, em)),
    );
    if (
      rows.length < new Set(resends).size ||
      owners.some(({ kind }) => kind === 'unknown')
    ) {
      throw answerAskerUnknown();
    }
    const [memberId = lead, ...others] = new Set(
      owners.map((owner) => (owner.kind === 'asker' ? owner.memberId : lead)),
    );
    if (others.length > 0) {
      throw new ConflictException(
        'ANSWERS_FOR_SEVERAL',
        'Not sent: these answers are for different agents. Send each one again on its own.',
      );
    }
    if (memberId === null || memberId === lead) {
      return null;
    }
    if (!team.members.some((member) => member.id === memberId)) {
      throw new ConflictException(
        'ANSWER_ASKER_GONE',
        'Not sent: the agent that asked this question is no longer in the team. Write to the team instead.',
      );
    }
    const [cardId = null] = cardIdsOf(
      asRecord(parseJsonColumn(rows[0]?.payload ?? null)),
    );
    return { memberId, cardId };
  }

  /**
   * The user's answer to a member beside the lead: its row in the thread, then
   * a wake of that member alone. A run no pass drives gets one that starts no
   * lead turn. Pictures go as paths, since a wake carries words only.
   */
  private async answerOtherMember(
    em: EntityManager,
    run: TeamRun,
    memberId: string,
    words: SentWords,
    images: SendMessageImage[],
    sent: SendExtras,
    cardId: string = sent.resends?.[0] ?? randomUUID(),
  ): Promise<ItemWire> {
    const extras: SendExtras = { ...sent, answerFor: memberId };
    const text = words.storedText ?? words.text;
    const wake = (pictures: readonly TurnImage[]): void => {
      const paths = pictures.map(({ path }) => path).join('\n');
      const answer = [
        text,
        paths === '' ? '' : `Pictures the user sent with the answer:\n${paths}`,
      ]
        .filter((part) => part !== '')
        .join('\n\n');
      void this.answerOutbox?.accept(run.id, cardId, answer, memberId);
      this.memberQuestionCards?.tell(run.id, memberId, cardId, {
        status: 'answered',
        answer,
      });
    };
    await this.drivesStarting.get(run.id)?.ready;
    if (!this.canWake(run.id)) {
      return this.walkAgain(
        em,
        run,
        words.text,
        images,
        null,
        { leadTurn: false, afterRegister: wake },
        words.storedText,
        undefined,
        extras,
      );
    }
    extras.beforeHandOff?.();
    const { stored, turnImages } = this.storeImages(run.id, images);
    const item = await this.persist(
      em,
      run.id,
      null,
      await this.seqs.reserve(run.id),
      'message',
      'user',
      {
        ...messagePayload(words, stored, undefined, extras.resends),
        answerFor: memberId,
      },
    );
    wake(turnImages);
    return item;
  }

  private async deliverOrWalk(
    em: EntityManager,
    run: TeamRun,
    text: string,
    images: SendMessageImage[],
    backgroundWork?: FollowUpBackgroundWork,
    storedText?: string,
    review?: ReviewDelivery,
    extras?: SendExtras,
  ): Promise<ItemWire> {
    const driving = this.drivesStarting.get(run.id);
    if (
      extras?.ownTurn === true &&
      (driving !== undefined || this.liveRuns.has(run.id))
    ) {
      throw runBusy('this team is working');
    }
    if (driving !== undefined) {
      await driving.ready;
      if (driving.stopped) {
        throw runBusy('this run is stopping');
      }
    }
    const live = this.liveRuns.get(run.id);
    if (live) {
      const item = await live.deliver(
        text,
        images,
        backgroundWork,
        storedText,
        review,
        extras,
      );
      if (item !== null) {
        return item;
      }
    }
    return this.walkAgain(
      em,
      run,
      text,
      images,
      null,
      undefined,
      storedText,
      review?.payload,
      extras,
    );
  }

  /**
   * The CLI macOS refused its saved login when that is why the attempt could
   * not sign in, else null. Waits for that answer, which the refused turn
   * asked for, until `signal` gives the wait up.
   */
  private async keychainRefusedFor(
    member: Pick<TeamMember, 'agent' | 'configDir'>,
    outcome: CalleeTurnOutcome,
    signal: AbortSignal,
  ): Promise<string | null> {
    if (this.signIns === undefined || outcome.failureClass !== 'auth_expired') {
      return null;
    }
    const refused = await untilAborted(
      this.signIns.isUnreadableNow(member.agent, member.configDir ?? null),
      signal,
      STOPPED_BEFORE_LAUNCH,
    ).catch(() => false);
    return refused
      ? this.adapterFor(member.agent).getConfig().identity.displayName
      : null;
  }

  /** Refuses a message that would start a lead turn none of its accounts is known able to run. */
  private async assertLeadCanSignIn(
    run: TeamRun,
    em: EntityManager,
  ): Promise<void> {
    const { signIns } = this;
    if (signIns === undefined) {
      return;
    }
    const team = await this.runTeams.teamOf(run, em);
    const lead = team.members.find(({ id }) => id === triggerMemberId(team));
    if (
      lead === undefined ||
      this.sessions.peek(nodeSessionKey(run.id, lead.id))?.idle === false
    ) {
      return;
    }
    let refusal: ConflictException | null = null;
    for (const { agent, configDir } of poolMembersOf(lead)) {
      const hold = await signIns.holdOf(agent, configDir ?? null);
      if (hold === null) {
        return;
      }
      refusal ??= awaitsSignIn(
        hold,
        this.adapterFor(agent).getConfig().identity.displayName,
      );
    }
    if (refusal !== null) {
      throw refusal;
    }
  }

  /**
   * Turn a chat into a team run it leads, in place (a chat team): the chat's
   * own agent is the lead member `agent`, so its session, its transcript and
   * its `node_state` row carry over. False when the run already names a team
   * or is archived; the caller has checked everything else. No row is written:
   * `openCallPass` starts the first agents.
   */
  /**
   * Record that the conversation on `sessionKey` now runs under team
   * instructions hashing to `hash` (`Run.conversationInstructions`).
   */
  private async recordConversationInstructions(
    runId: string,
    sessionKey: string,
    hash: string,
    em: EntityManager,
  ): Promise<void> {
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      return;
    }
    await this.runDao.updateWithoutActivity(
      runId,
      {
        conversationInstructions: JSON.stringify({
          ...readConversationInstructions(run.conversationInstructions),
          [sessionKey]: hash,
        }),
      },
      em,
    );
  }

  async promoteChat(
    runId: string,
    team: Team,
    joined: readonly RunJoinedAgent[] = [],
  ): Promise<boolean> {
    const em = this.em.fork();
    const snapshot = teamSnapshotOf(team);
    const flipped = await this.runDao.promoteToTeam(
      runId,
      {
        teamId: chatTeamIdOf(runId),
        teamOrigin: CHAT_TEAM_ORIGIN,
        teamSnapshot: snapshot,
        teamBaseSnapshot: snapshot,
        teamOverlaySnapshot: null,
        teamDeparted: null,
        teamJoined: joined.length === 0 ? null : JSON.stringify(joined),
        stageProgress: initialStageProgress(team),
        agentKind: null,
        approval: null,
        // The chat's session ran with no team instructions, so the lead's
        // first team turn is told them (`changedInstructionsNote`).
        conversationInstructions: JSON.stringify({
          [nodeSessionKey(runId, SINGLE_AGENT_NODE)]:
            teamInstructionsHashOf(''),
        }),
      },
      em,
    );
    if (!flipped) {
      return false;
    }
    this.departedMembers.set(runId, []);
    this.callScopes.set(runId, { kind: 'chat', joined });
    await this.announceRun(runId);
    return true;
  }

  /**
   * Start a pass of a run whose lead takes no turn, for calls made on its
   * behalf: `call` runs once the pass can place them.
   */
  async openCallPass(
    runId: string,
    notice: Record<string, unknown>,
    call: () => void,
  ): Promise<void> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    await this.walkAgain(em, run, '', [], notice, {
      leadTurn: false,
      afterRegister: call,
    });
  }

  /** Write one system row into a team run's own flow, outside any pass. */
  async writeRunNote(
    runId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const em = this.em.fork();
    await this.persist(
      em,
      runId,
      null,
      await this.seqs.reserve(runId),
      'system',
      null,
      payload,
    );
  }

  /**
   * Change a running team for this run only: `Run.teamSnapshot` and
   * `Run.teamDeparted`, never the library, an overlay or the run's base copy.
   * Refused when the run's team copy moved since `baseHash` was read. A live
   * pass takes the change at once (`liveRosters`); otherwise the next pass
   * reads it from the run.
   */
  async changeRunTeam(
    runId: string,
    next: Team,
    baseHash: string,
    removed: readonly string[],
    joining: readonly RunJoinedAgent[] = [],
  ): Promise<
    | {
        status: 'changed';
        reaches: 'now' | 'next-pass';
        team: Team;
        departed: string[];
        /** Members moved to another CLI or profile, whose next own turn takes the move. */
        freshSessions: string[];
      }
    | { status: 'refused'; reason: string }
  > {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    this.profiles?.assertOwns(run);
    const before = readTeamSnapshot(run.teamSnapshot);
    if (run.archivedAt !== null) {
      return { status: 'refused', reason: 'the run is archived' };
    }
    if (runTeamHashOf(run.teamSnapshot) !== baseHash) {
      return {
        status: 'refused',
        reason: 'the team changed since the card was raised',
      };
    }
    let resolved: Team;
    try {
      resolved = (await this.assertRunnable(next)).team;
    } catch (error) {
      return {
        status: 'refused',
        reason: error instanceof Error ? error.message : 'the team cannot run',
      };
    }
    const leftAt = new Date().toISOString();
    const back = new Set(joining.map((agent) => agent.memberId));
    const departures = [
      ...readTeamDepartures(run.teamDeparted).filter(
        (left) => !back.has(left.memberId),
      ),
      ...removed.map((memberId) => ({ memberId, leftAt })),
    ];
    const joined = [
      ...readJoinedAgents(run.teamJoined).filter(
        (agent) => !back.has(agent.memberId),
      ),
      ...joining,
    ];
    await this.runDao.updateWithoutActivity(
      runId,
      {
        teamSnapshot: teamSnapshotOf(await this.runTeams.asKeptHere(run, next)),
        teamDeparted:
          departures.length === 0 ? null : JSON.stringify(departures),
        teamJoined: joined.length === 0 ? null : JSON.stringify(joined),
      },
      em,
    );
    this.callScopes.set(runId, {
      kind: isChatRun(run) ? 'chat' : 'team',
      joined,
    });
    const departedIds = departures.map((left) => left.memberId);
    this.departedMembers.set(runId, departedIds);
    const known = new Set(
      (await this.nodeStateDao.listByRun(runId, em)).map(
        (state) => state.memberId,
      ),
    );
    for (const member of next.members) {
      if (!known.has(member.id)) {
        await this.nodeStateDao.setStatus(
          runId,
          member.id,
          { status: 'pending' },
          em,
        );
      }
    }
    const resettled = (before?.members ?? []).flatMap((was) => {
      const now = next.members.find((member) => member.id === was.id);
      return now !== undefined &&
        !departedIds.includes(was.id) &&
        cliSettingsChanged(was, now)
        ? [{ was, now, move: sessionMoveOf(was, now) }]
        : [];
    });
    const labelOf = (member: TeamMember): string => {
      const settings = cliSettingsOf(member);
      return cliSettingsLabel(
        settings,
        this.adapterFor(settings.agent).getConfig().identity.shortName,
        settings.configDir === null
          ? null
          : (this.cliProfiles?.cardNameOf(settings.configDir) ??
              settings.configDir),
      );
    };
    const poolMoves = new Map<string, number>();
    for (const { now } of resettled) {
      if (now.pool?.length) {
        const heldOn = await this.ownPoolMember(runId, now);
        if (heldOn !== 1) {
          poolMoves.set(now.id, heldOn);
        }
      }
    }
    for (const { was, now, move } of resettled) {
      if (poolMoves.has(now.id)) {
        continue;
      }
      if (move !== 'same') {
        await this.nodeStateDao.noteSessionMove(
          runId,
          now.id,
          memberAccountJson(canonicalAccount(accountOf(was))),
          em,
        );
      }
      await this.persist(
        em,
        runId,
        now.id,
        await this.seqs.reserve(runId),
        'system',
        null,
        {
          severity: 'info',
          memberSettingsChange: true,
          sessionMove: move,
          message: memberSettingsNotice(now.name ?? now.id, labelOf(now), move),
        },
      );
    }
    const moved = resettled.filter(
      (entry) => entry.move !== 'same' && !poolMoves.has(entry.now.id),
    );
    const freshSessions = [
      ...moved.map((entry) => entry.now.id),
      ...poolMoves.keys(),
    ];
    const windowMoved = new Set(
      (before?.members ?? []).flatMap((was) => {
        const now = next.members.find((member) => member.id === was.id);
        return now !== undefined && windowChoiceOf(was) !== windowChoiceOf(now)
          ? [was.id]
          : [];
      }),
    );
    const reaches =
      this.liveRosters.get(runId)?.(
        resolved,
        new Set(departedIds),
        new Map(
          moved.map((entry) => [
            entry.now.id,
            canonicalAccount(accountOf(entry.was)),
          ]),
        ),
        windowMoved,
      ) ?? 'next-pass';
    for (const memberId of windowMoved) {
      await this.nodeStateDao.forgetWindow(runId, memberId, em);
      this.partials.dropWindow(runId, memberId);
    }
    for (const { now } of resettled) {
      const from = poolMoves.get(now.id);
      if (from !== undefined) {
        await this.setOwnPoolMember(runId, now.id, 1, {
          message: poolSettingsNotice(now.name ?? now.id, labelOf(now), from),
          extra: { memberSettingsChange: true, sessionMove: 'fresh' },
        });
      } else if (now.pool?.length) {
        await this.setOwnPoolMember(runId, now.id, 1);
      }
    }
    await this.announceRun(runId);
    return {
      status: 'changed',
      reaches,
      team: resolved,
      departed: departedIds,
      freshSessions,
    };
  }

  /**
   * Put every member of an existing run in `auto` from its next turn on, for
   * a board card that goes on in a run started while a member still asked.
   */
  async putMembersInAuto(runId: string): Promise<void> {
    const em = this.em.fork();
    await this.putInAuto(
      assertTeamRun(await this.runDao.getById(runId, em), runId),
      em,
    );
  }

  private async putInAuto(run: TeamRun, em: EntityManager): Promise<void> {
    const team = await this.runTeams.teamOf(run, em);
    if (membersThatAsk(team).length === 0) {
      return;
    }
    const inAuto = everyMemberInAuto(team);
    const changed = await this.changeRunTeam(
      run.id,
      inAuto,
      runTeamHashOf(run.teamSnapshot),
      [],
    );
    if (changed.status === 'refused') {
      throw new ConflictException(
        'TEAM_RUN_NOT_IN_AUTO',
        `run ${run.id} cannot go on with every member in auto: ${changed.reason}`,
      );
    }
    run.teamSnapshot = teamSnapshotOf(inAuto);
  }

  /** A user retry can replay its row after the addressed call has settled. */
  async sendCallMessage(
    runId: string,
    memberId: string,
    callId: string,
    text: string,
    images: SendMessageImage[] = [],
    clientMessageId?: string,
    storedText?: string,
    resends?: readonly string[],
  ): Promise<ItemWire> {
    await this.assertRunTakesMessage(this.em.fork(), runId, text, images);
    return this.messageSends.send(
      runId,
      { text, storedText },
      clientMessageId,
      async () => {
        const live = this.liveRuns.get(runId);
        if (!live) {
          throw callNotRunning();
        }
        return live.deliverToCall(
          memberId,
          callId,
          text,
          images,
          storedText,
          resends,
        );
      },
      undefined,
      resends,
    );
  }

  /** The user's press on a call: stop it, or go on with a stalled one. */
  async settleStalledCall(
    runId: string,
    memberId: string,
    callId: string,
    choice: 'stop' | 'resume',
  ): Promise<void> {
    assertTeamRun(await this.runDao.getById(runId, this.em.fork()), runId);
    switch (this.callBroker.settleStall(runId, memberId, callId, choice)) {
      case 'not_running':
        throw callNotRunning();
      case 'not_stalled':
        throw new ConflictException(
          'CALL_NOT_STALLED',
          'this agent is working again, so there is nothing to resume',
        );
      case 'done':
    }
  }

  /**
   * The user's press on the lead's failed row whose CLI refused the run's
   * folder: the message that turn was answering starts one more pass, the
   * lead's CLI told to trust that one folder.
   */
  async trustFolder(runId: string, seq: number): Promise<void> {
    const em = this.em.fork();
    const run = await this.runTakingTrust(runId, em);
    const { folder, memberId } = await refusedFolderAt(
      this.itemDao,
      runId,
      seq,
      em,
    );
    const lead = triggerMemberId(await this.runTeams.teamOf(run, em));
    if (lead === null || memberId !== lead) {
      throw folderNotRefused();
    }
    if (this.registry.has(runId)) {
      throw new ConflictException(
        'RUN_BUSY',
        'this run is still working — trust the folder once it has stopped',
      );
    }
    const asked = await this.itemDao.latestUserMessage(runId, em);
    if (asked !== null) {
      assertNothingWithheld([asked]);
    }
    const owner =
      asked === null
        ? null
        : await unsentOwner(this.itemDao, runId, asked, lead, em);
    if (owner?.kind === 'unknown') {
      throw answerAskerUnknown();
    }
    const resend =
      owner?.kind === 'asker' && owner.memberId !== lead
        ? null
        : await messageToResend(
            { itemDao: this.itemDao, attachments: this.attachments },
            runId,
            em,
          );
    if (resend === null) {
      throw new ConflictException(
        'RUN_NOT_RESUMABLE',
        'there is no message to send again — write your next one',
      );
    }
    this.sessions.close(nodeSessionKey(runId, lead), 'its folder was trusted');
    await this.walkAgain(
      em,
      run,
      resend.text,
      resend.images,
      null,
      { leadTurn: true, trustedFolder: folder },
      resend.storedText,
      undefined,
      {
        resends: resend.resends,
        beforeHandOff: () => {
          void this.pullRequestNews?.personActed(runId);
        },
      },
    );
  }

  /**
   * Retry in a chat an agent leads: what its failed turn was sent goes out
   * again in one more pass, as `ChatService.retry` does for a plain chat.
   */
  async retryLead(runId: string, seq: number | null): Promise<void> {
    const em = this.em.fork();
    const run = await this.runTakingTrust(runId, em);
    if (!isChatRun(run)) {
      throw new BadRequestException(
        'NOT_A_CHAT_RUN',
        'a saved team is told what to do next, not retried',
      );
    }
    this.profiles?.assertOwns(run);
    if (this.registry.has(runId)) {
      throw new ConflictException(
        'RUN_BUSY',
        'this chat is still working — retry is for a turn that has already failed',
      );
    }
    const lead = triggerMemberId(await this.runTeams.teamOf(run, em));
    const failed = await failedTurn(this.itemDao, runId, seq, em, lead);
    assertNothingWithheld(failed?.asked ?? []);
    const words =
      failed === null || failed.hostSeq !== null || lead === null
        ? null
        : resendContent(this.attachments, runId, failed.asked);
    if (failed === null || words === null) {
      throw new ConflictException(
        'RUN_NOT_RESUMABLE',
        'there is no message to send again — write your next one and the agent continues from where it left off',
      );
    }
    this.sessions.close(nodeSessionKey(runId, lead!), 'its turn was retried');
    await this.runDao.noteAttended(run, true, em);
    await this.walkAgain(
      em,
      run,
      words.text,
      words.images,
      null,
      { leadTurn: true },
      words.storedText,
      undefined,
      {
        retryOf: failed.errorSeq,
        typedAt: retypedAt(
          failed.asked,
          readAgentStarts(run.agentStarts).spent,
        ),
        beforeHandOff: () => {
          void this.pullRequestNews?.personActed(runId);
        },
      },
    );
  }

  /**
   * The same press on a failed CALL: the call is made again, under an id of its
   * own and for the same caller, its callee's CLI told to trust that one
   * folder — in the pass that runs, else in one that starts no turn but that
   * call's.
   */
  async trustCallFolder(
    runId: string,
    memberId: string,
    callId: string,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runTakingTrust(runId, em);
    const rows = await this.kindRows.rowsOfView(runId, CALL_RECORDS, 'fresh');
    const payloads = rows.map((row) => ({
      kind: row.kind,
      payload: asRecord(parseJsonColumn(row.payload)),
    }));
    const started = payloads.find(
      ({ kind, payload }) =>
        kind === 'call_started' && payload?.callId === callId,
    )?.payload;
    const result = payloads.findLast(
      ({ kind, payload }) =>
        kind === 'call_result' && payload?.callId === callId,
    )?.payload;
    const refused = readUntrustedFolder(result?.untrustedFolder);
    const callerMemberId = asString(started?.callerNodeId);
    if (
      refused === null ||
      callerMemberId === null ||
      asString(started?.calleeNodeId) !== memberId
    ) {
      throw folderNotRefused();
    }
    if (
      payloads.some(
        ({ kind, payload }) =>
          kind === 'call_started' && payload?.retryOf === callId,
      )
    ) {
      throw folderTrustStale();
    }
    const callerConversationId = asString(started?.callerConversationId);
    const conversationId =
      callConversation(readCallSeed(rows).records, callId)?.conversationId ??
      callId;
    const again = (): string | null => {
      this.sessions.close(
        callSessionKey(runId, conversationId),
        'its folder was trusted',
      );
      const made = this.callBroker.callAgain(runId, {
        callId,
        caller: callerKey(callerMemberId, callerConversationId),
        calleeId: memberId,
        message: asString(started?.message) ?? '',
        title: asString(started?.title) ?? '',
        thread: asString(started?.thread),
        folder: asString(started?.folder),
        trustedFolder: refused.path,
      });
      if ('refused' in made) {
        return made.refused;
      }
      if (!made.told) {
        this.sessions.oweKeyNote(
          callerConversationId === null
            ? nodeSessionKey(runId, callerMemberId)
            : callSessionKey(runId, callerConversationId),
          made.note,
        );
      }
      return null;
    };
    if (this.liveRuns.has(runId)) {
      const refusal = again();
      if (refusal !== null) {
        throw new ConflictException('CALL_NOT_MADE', refusal);
      }
      return;
    }
    await this.walkAgain(
      em,
      run,
      '',
      [],
      {
        severity: 'info',
        message: `You trusted the folder ${refused.path} — making ${callId} again.`,
      },
      {
        leadTurn: false,
        afterRegister: () => {
          const refusal = again();
          if (refusal !== null) {
            void this.writeRunNote(runId, {
              severity: 'error',
              message: `${callId} could not be made again (${refusal}).`,
            });
          }
        },
      },
    );
  }

  private async runTakingTrust(
    runId: string,
    em: EntityManager,
  ): Promise<TeamRun> {
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        'this run is archived — unarchive it first',
      );
    }
    return run;
  }

  /** The refusals every message into a team run shares, whatever it targets. */
  private async assertRunTakesMessage(
    em: EntityManager,
    runId: string,
    text: string,
    images: readonly SendMessageImage[],
  ): Promise<TeamRun> {
    if (text.trim() === '' && images.length === 0) {
      throw new BadRequestException(
        'MESSAGE_EMPTY',
        'a message needs words or a picture',
      );
    }
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        'this run is archived — unarchive it to send a message',
      );
    }
    if (run.teamSnapshot === null) {
      await this.runTeams.teamOf(run, em);
    }
    this.refuseWithheldCommandIn(run.teamSnapshot, text);
    return run;
  }

  /** {@link refuseWithheldCommand} over every CLI a member or pool member of the team runs. */
  private refuseWithheldCommandIn(snapshot: string | null, text: string): void {
    refuseWithheldCommand(
      text,
      [...snapshotAgentKinds(snapshot)].map((kind) => this.adapterFor(kind)),
    );
  }

  /**
   * Walk a SETTLED run again from its trigger, with `text` as the seed.
   *
   * The claim is what a second follow-up, a delete or a cancel is refused
   * against, exactly as for a new run. A run whose last pass is still tearing
   * down holds it for a moment longer, which is a RUN_BUSY the renderer queues
   * on rather than an error.
   */
  private async walkAgain(
    em: EntityManager,
    run: TeamRun,
    text: string,
    images: SendMessageImage[],
    seedRow: Record<string, unknown> | null = null,
    restart?: RestartPass,
    storedText?: string,
    review?: ReviewPayload,
    extras?: SendExtras,
  ): Promise<ItemWire> {
    // Every pass of an existing run starts here: a run another profile
    // started never resumes its members' sessions in this one.
    this.profiles?.assertOwns(run);
    if (!this.registry.tryClaim(run.id)) {
      throw runBusy('this run is still finishing');
    }
    let pass: Awaited<ReturnType<TeamExecutorService['prepareNextPass']>>;
    try {
      if (await this.startedByCard(run)) {
        await this.putInAuto(run, em);
      }
      pass = await this.prepareNextPass(
        em,
        run,
        text,
        images,
        seedRow,
        restart,
        storedText,
        review,
        extras,
      );
    } catch (err) {
      this.registry.release(run.id);
      throw err;
    }
    if (!this.registry.canStart(run.id)) {
      this.registry.release(run.id);
      await this.setRunStatus(em, run.id, 'failed');
      throw new ConflictException(
        'RUN_STOPPING',
        'daemon shutdown started before the team could continue',
      );
    }
    this.drive(em, run.id, pass.team, pass.context, pass.dropped);
    return pass.item;
  }

  /**
   * Everything a further pass needs before its walk starts.
   *
   * The team is the run's OWN copy, taken when it started — never the
   * library as it is now. Asked for as "old teams chats should not be
   * changed if i change current team": an edit made since is what the next
   * RUN of it runs, not what this one continues with. A run made before runs
   * kept a copy is frozen on this first read (`RunTeamService`). Each
   * member's recorded CLI session is collected so it can
   * resume, and the message row is written here rather than by the walk,
   * because the route answers with it.
   */
  private async prepareNextPass(
    em: EntityManager,
    run: TeamRun,
    text: string,
    images: SendMessageImage[],
    /**
     * The row to write in place of the user's message, for a pass GENIRO
     * starts (a promised continue) — the agents are handed `text` either way,
     * but the transcript must not show geniro's words as the user's.
     */
    seedRow: Record<string, unknown> | null = null,
    restart?: RestartPass,
    storedText?: string,
    review?: ReviewPayload,
    extras?: SendExtras,
  ): Promise<{
    team: Team;
    dropped: DroppedNodeSetting[];
    context: RunContext;
    item: ItemWire;
  }> {
    if (!run.cwd) {
      throw new BadRequestException(
        'RUN_NOT_CONFIGURED',
        'run is missing a working directory',
      );
    }
    const stored = await this.runTeams.teamOf(run, em);
    const { team, dropped } = await this.assertRunnable(stored);
    this.departedMembers.set(
      run.id,
      readTeamDepartures(run.teamDeparted).map((left) => left.memberId),
    );
    this.noteCallScope(run);
    const cwd = await this.turnFolderOf(run.id, run.cwd);
    const resumeSessions = new Map<string, string>();
    const nodePoolMembers = new Map<string, number>();
    const nodePoolPins = new Map<string, boolean>();
    if (team.members.some((node) => node.pool?.length)) {
      const handOffs = await this.itemDao.poolHandOffRows(run.id, em);
      const pins = readNodePoolPins(handOffs);
      for (const [memberId, member] of readNodePoolMembers(handOffs)) {
        const node = team.members.find((node) => node.id === memberId);
        if (node !== undefined && poolMemberNode(node, member) !== null) {
          nodePoolMembers.set(node.id, member);
          const moved = pins.get(node.id);
          if (moved !== undefined) {
            nodePoolPins.set(node.id, moved);
          }
        }
      }
    }
    const nodeWindows = new Map<string, number>();
    const sessionMoves = new Map<string, MemberAccount>();
    const again = restart?.again ?? [];
    const states = await this.nodeStateDao.listByRun(run.id, em);
    for (const state of states) {
      const movedFrom = readMemberAccount(state.sessionMovedFrom);
      if (movedFrom !== null) {
        sessionMoves.set(state.memberId, movedFrom);
      }
      if (state.agentSessionId) {
        resumeSessions.set(state.memberId, state.agentSessionId);
      }
      if (state.contextWindowTokens !== null && state.contextWindowTokens > 0) {
        nodeWindows.set(state.memberId, state.contextWindowTokens);
      }
    }
    // The broker's call state is in memory and died with whichever daemon ran
    // the earlier pass; the transcript is what survived. Without this the
    // pass started over at `call-1` — colliding with the rows already there —
    // and every conversation the earlier pass had built was unreachable.
    const callSeed = readCallSeed(
      await this.kindRows.rowsOfView(run.id, CALL_RECORDS, 'fresh'),
    );
    extras?.beforeHandOff?.();
    // The member a pass starts is pending again, as it was the first time —
    // and so is any member added to the team since, which has no row yet.
    //
    // A CALL-ONLY member that already has a row keeps it. A pass never starts
    // it, so `pending` there would promise a turn no pass gives it, and erase
    // how its last call ended.
    const lead = triggerMemberId(team);
    const leadTurn = restart?.leadTurn !== false;
    const leadMember = team.members.find(({ id }) => id === lead);
    if (
      leadTurn &&
      leadMember !== undefined &&
      (await this.reopenableByLead(
        run,
        leadMember,
        resumeSessions.get(leadMember.id) ?? null,
        em,
      )) === null
    ) {
      resumeSessions.delete(leadMember.id);
    }
    const hasRow = new Set(states.map((state) => state.memberId));
    for (const node of team.members) {
      if ((node.id !== lead || !leadTurn) && hasRow.has(node.id)) {
        continue;
      }
      await this.nodeStateDao.setStatus(
        run.id,
        node.id,
        { status: 'pending' },
        em,
      );
    }
    const { stored: storedImages, turnImages } = this.storeImages(
      run.id,
      images,
    );
    const item = await this.persist(
      em,
      run.id,
      null,
      await this.seqs.reserve(run.id),
      seedRow === null ? 'message' : 'system',
      seedRow === null ? 'user' : null,
      seedRow ?? {
        ...messagePayload(
          { text, storedText },
          storedImages,
          review,
          extras?.resends,
          extras?.typedAt,
        ),
        ...(extras?.answerFor === undefined
          ? {}
          : { answerFor: extras.answerFor }),
        ...(extras?.retryOf === undefined ? {} : { retryOf: extras.retryOf }),
      },
    );
    if (leadTurn) {
      this.markRootsStarting(run.id, lead);
    }
    await this.setRunStatus(em, run.id, 'running');
    return {
      team,
      dropped,
      item,
      context: {
        cwd,
        seedPrompt: text,
        lead,
        customInstructions: run.customInstructions,
        replyLanguage: run.replyLanguage,
        projectInstructions: run.projectInstructions,
        memoryIndex: run.memoryIndex,
        knowledgeIndex: run.knowledgeIndex,
        nativeMemoryOff: run.nativeMemoryOff === true,
        commitIdentity: run.commitIdentity,
        commitTeam: this.commitAttribution?.teamOf(run) ?? null,
        taskInstructions: run.taskInstructions,
        agentOptions: readAgentOptions(run.agentOptions),
        resumeSessions,
        nodePoolMembers,
        nodePoolPins,
        sessionMoves,
        nodeWindows,
        callSeed,
        seedPersisted: true,
        seedMessageId: seedRow === null ? item.id : again.at(-1)?.id,
        seedMessages:
          seedRow === null
            ? [...again, { id: item.id, seq: item.seq, deliveryId: null }]
            : again,
        seedImages: [
          ...this.storeImages(
            run.id,
            again.flatMap(({ images }) => images),
          ).turnImages,
          ...turnImages,
        ],
        seedAttachments: [],
        ...(restart !== undefined ? { restart } : {}),
      },
    };
  }

  /**
   * Save a follow-up's pictures under the run, the way a chat's are saved: the
   * rows go in the message payload, the paths go to the CLI.
   */
  private storeImages(
    runId: string,
    images: SendMessageImage[],
  ): { stored: AttachmentWire[]; turnImages: TurnImage[] } {
    const stored = images.map((image) =>
      this.attachments.save(runId, image.mediaType, image.data),
    );
    return {
      stored,
      turnImages: stored.map((attachment) => ({
        path: this.attachments.pathOf(runId, attachment.id),
        mediaType: attachment.mediaType,
      })),
    };
  }

  /**
   * Delete a team run and everything it owns — a ONE-WAY DOOR, and the
   * team sibling of `ChatService.delete`. The chats sidebar lists both
   * kinds of run, so without this the team rows in it were undeletable:
   * the chat route refuses them (`NOT_A_CHAT_RUN`) precisely because deleting
   * one there would skip everything below.
   *
   * The teardown itself is shared ({@link RunTeardownService}). What is
   * team-specific: the settle promise is the run's AGGREGATE handle (it
   * resolves only after the pass's final status + `turn_complete` writes), and
   * the CallBroker's per-run call surface has no chat analogue.
   */
  async deleteRun(runId: string): Promise<{ deleted: boolean }> {
    await messagesArrived(runId);
    const em = this.em.fork();
    assertTeamRun(await this.runDao.getById(runId, em), runId);

    // Claimed BEFORE the cancel, so a walk still crossing the claim→register
    // window sees the delete and abandons itself rather than registering
    // behind our back.
    this.deleting.add(runId);
    try {
      const purged = await this.teardown.purge(
        em,
        runId,
        this.registry.settled(runId),
      );
      this.backgroundWork.forget(runId);
      this.workingRoots.delete(runId);
      return purged;
    } finally {
      // The call surface dies with the run even if the purge threw half-way:
      // leaving it registered would let a child that outlived its run dispatch
      // into rows that are already (partly) gone.
      this.callBroker.unregisterRun(runId);
      this.disposeHostPublishers(runId);
      this.deleting.delete(runId);
    }
  }

  /**
   * Drop a run's host-tool sinks (pages, buttons, monitors, team notes,
   * outcomes) and
   * forget its team notes' read state — every way a run is destroyed calls
   * this.
   */
  private disposeHostPublishers(runId: string): void {
    this.commandEndWakes?.forgetRun(runId);
    this.openExecuteCalls.forget((key) => key.startsWith(`${runId}::`));
    this.poolChoices.delete(runId);
    this.connectorWarnings.delete(runId);
    for (const disposers of [
      this.artifactDisposers,
      this.surfaceDisposers,
      this.actionDisposers,
      this.monitorDisposers,
      this.teamNoteDisposers,
      this.runOutcomeDisposers,
      this.flagDisposers,
      this.codeModeDisposers,
      this.browserDisposers,
      this.leadCardDisposers,
    ]) {
      for (const dispose of disposers.get(runId) ?? []) {
        dispose();
      }
      disposers.delete(runId);
    }
    for (const [key, dispose] of this.keptAskers) {
      if (key.startsWith(runSessionKeyPrefix(runId))) {
        dispose();
        this.keptAskers.delete(key);
      }
    }
    this.monitorWakers.delete(runId);
    this.wakerStopped.delete(runId);
    this.wakesOpening.delete(runId);
    this.stretchHolders.delete(runId);
    // A browser card is deferred, so no member's settle retires it; the run's
    // destruction does, with nothing written for a transcript that is gone.
    this.approvals.sweepDeferred(runId);
    this.teamNotes?.forgetRun(runId);
    this.runOutcomes?.forgetRun(runId);
    this.compactingCallers.delete(runId);
    this.compactingRowOwners.delete(runId);
    this.stages?.forget(runId);
  }

  private async stageNoticeOf(runId: string): Promise<string | null> {
    const loaded = (await this.stages?.current(runId)) ?? null;
    return loaded === null ? null : stageNotice(loaded.stages, loaded.progress);
  }

  /** Where things are now, for a turn whose conversation holds no sheet yet; null when it has one or there is nothing to say. */
  private async notesSheetOf(
    runId: string,
    memberId: string,
    caller: string,
    prompt: string,
  ): Promise<string | null> {
    try {
      return (
        (await this.teamNotes?.sheetFor(runId, memberId, caller, prompt)) ??
        null
      );
    } catch (err) {
      this.logger.warn(
        `team run ${runId} could not read where things are for ${memberId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * What a call's opening message carries after its brief, so the callee
   * starts without a `team_notes` or `memory_search` round trip: the notes
   * its conversation has not read, the brief's own subjects first, and, for a conversation with no session yet,
   * the shared-memory entries the brief matches. `noteSeqs` are the notes
   * shown, to count as read once the CLI took the message.
   */
  private async callOpeningContext(
    runId: string,
    memberId: string,
    caller: string,
    brief: string,
    newConversation: boolean,
  ): Promise<CallOpeningContext | null> {
    const parts: string[] = [];
    let noteSeqs: number[] = [];
    const notes = this.teamNotes?.canUse(runId, memberId)
      ? await this.teamNotes.unreadForBrief(runId, memberId, caller, brief)
      : null;
    if (notes?.status === 'read') {
      const text = teamNotesBriefText(notes);
      if (text !== null) {
        parts.push(text);
        noteSeqs = notes.notes.map((note) => note.seq);
      }
      if (notes.sheet !== null) {
        parts.push(notes.sheet);
      }
    }
    if (newConversation) {
      try {
        const text = await this.memory.briefText(runId, brief);
        if (text !== null) {
          parts.push(text);
        }
      } catch (err) {
        this.logger.warn(
          `team run ${runId} could not match memory for ${memberId}'s call: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return parts.length === 0
      ? null
      : {
          text: parts.join('\n\n'),
          noteSeqs,
          sheet: notes?.status === 'read' && notes.sheet !== null,
        };
  }

  /**
   * Give each member of this pass geniro's PAGE tool (`show_artifact`),
   * the one a chat has had since the family existed. Re-registered every pass,
   * which the broker's identity-checked disposers make safe, and deliberately
   * NOT disposed at the pass's end: a kept process goes on working between
   * passes, and its rows are recorded there like any other.
   */
  private registerArtifactPublishers(
    runId: string,
    memberIds: readonly string[],
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    const broker = this.artifacts;
    const store = this.artifactStore;
    if (broker === undefined || store === undefined) {
      return;
    }
    // The previous pass's publishers go first: each holds that pass's whole
    // scope (its database fork, its queues), and without this every pass of a
    // long-lived run added another set that only a delete would release.
    for (const dispose of this.artifactDisposers.get(runId) ?? []) {
      dispose();
    }
    const disposers: (() => void)[] = [broker.markTeamRun(runId)];
    for (const memberId of memberIds) {
      disposers.push(
        broker.register(
          runId,
          memberId,
          async (
            artifact: HostArtifact,
            caller: string,
            origin?: RowOrigin,
          ): Promise<HostArtifactOutcome> => {
            const stored = await store.publish(runId, artifact);
            if (!stored.ok) {
              return {
                status: 'rejected',
                reason: stored.reason,
                ...(stored.failure === undefined
                  ? {}
                  : { failure: stored.failure }),
              };
            }
            const row = hostArtifactRowOf(stored.stored, artifact);
            // Named to the call (and every call above it) BEFORE the write:
            // a call that settles while the row is written must still name
            // it. A row that then fails takes the page back from every call
            // still running; one that settled in between keeps naming it.
            const callId = this.callBroker.callAnsweredBy(runId, caller);
            const noteOn = this.callBroker.callToNoteOn(runId, caller);
            const unnote =
              noteOn === null
                ? () => {}
                : this.callBroker.notePublishedArtifact(runId, noteOn, {
                    artifact_id: row.artifactId,
                    title: row.title,
                    version: row.version,
                  });
            try {
              await persistItem(memberId, 'show_artifact', null, {
                ...row,
                ...(callId === null ? {} : { callId }),
                ...originFields(origin),
              });
            } catch (err) {
              unnote();
              // Logged and kept here, on the chat's rule: a persist failure
              // names an absolute database path, and the string returned goes
              // to a model whose provider is off this machine.
              this.logger.error(
                `run ${runId} could not persist an artifact: ${err instanceof Error ? err.message : String(err)}`,
              );
              return failedInside('the transcript row could not be written');
            }
            return publishedOutcomeOf(stored.stored);
          },
        ),
      );
    }
    this.artifactDisposers.set(runId, disposers);
  }

  /**
   * `show_ui` for each member of this pass, on {@link registerArtifactPublishers}'
   * terms and with {@link registerActionPublishers}' labels. A member's card is
   * filed under the call its conversation answers, so it is drawn inside that
   * call's card; a press reaches that call while it runs, else the lead.
   */
  private registerSurfacePublishers(
    runId: string,
    nodes: readonly TeamMember[],
    roots: ReadonlySet<string>,
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    const broker = this.surfaceSinks;
    const surfaces = this.surfaces;
    if (broker === undefined || surfaces === undefined) {
      return;
    }
    for (const dispose of this.surfaceDisposers.get(runId) ?? []) {
      dispose();
    }
    const disposers: (() => void)[] = [];
    for (const node of nodes) {
      disposers.push(
        broker.register(runId, node.id, (call, caller, stop, origin) => {
          const conversationId = callerConversationOf(caller) ?? '';
          const callId = this.callBroker.callAnsweredBy(runId, caller);
          const unattributed =
            conversationId === '' && roots.size === 1 && roots.has(node.id);
          return surfaces.draw(
            runId,
            {
              memberId: node.id,
              conversationId: conversationId === '' ? null : conversationId,
              callId,
              agentLabel: unattributed ? null : (node.name ?? node.id),
            },
            call,
            async (payload) =>
              (
                await persistItem(node.id, 'show_ui', null, {
                  ...payload,
                  ...(callId === null ? {} : { callId }),
                  ...originFields(origin),
                })
              ).seq,
            stop,
          );
        }),
      );
    }
    this.surfaceDisposers.set(runId, disposers);
  }

  /**
   * Give each member of this pass the button tools (`publish_action`,
   * `remove_action`), on {@link registerArtifactPublishers}' terms. A button
   * belongs to the conversation publishing it — the member's own, or one it
   * answers calls in — and one published inside a call is named to that call
   * and every call above it still running.
   *
   * `agentLabel` is stamped on every publisher but the run's sole
   * trigger-fed agent in its own conversation: a press goes to every
   * trigger-fed agent whoever published, so any other publisher says who it
   * is, on the chip and in the message.
   */
  private registerActionPublishers(
    runId: string,
    nodes: readonly TeamMember[],
    roots: ReadonlySet<string>,
  ): void {
    const broker = this.actionSinks;
    const publisher = this.actionPublisher;
    if (broker === undefined || publisher === undefined) {
      return;
    }
    for (const dispose of this.actionDisposers.get(runId) ?? []) {
      dispose();
    }
    const disposers: (() => void)[] = [];
    for (const node of nodes) {
      // Per call, not per registration: one member speaks in several
      // conversations, and which call one answers changes as calls settle.
      const contextOf = (caller: string): ActionPublishContext => {
        const conversationId = callerConversationOf(caller) ?? '';
        const callId = this.callBroker.callAnsweredBy(runId, caller);
        const noteOn = this.callBroker.callToNoteOn(runId, caller);
        const unattributed =
          conversationId === '' && roots.size === 1 && roots.has(node.id);
        return {
          runId,
          rowNodeId: node.id,
          publisher: {
            nodeId: node.id,
            conversationId,
            ...(callId === null ? {} : { callId }),
            ...(unattributed ? {} : { agentLabel: node.name ?? node.id }),
          },
          notes: {
            published: (key, action) =>
              this.callBroker.notePublishedAction(runId, noteOn, key, {
                action_id: action.actionId,
                label: action.label,
                kind: action.kind,
              }),
            removed: (key) => this.callBroker.forgetPublishedAction(runId, key),
          },
        };
      };
      disposers.push(
        broker.register(runId, node.id, {
          publish: (input, caller, origin) =>
            publisher.publish(contextOf(caller), input, origin),
          remove: (actionId, caller) =>
            publisher.remove(contextOf(caller), actionId),
        }),
      );
    }
    this.actionDisposers.set(runId, disposers);
  }

  /**
   * Give each member of this pass the monitor tools, on
   * {@link registerActionPublishers}' terms: a monitor belongs to the
   * conversation that started it, and one started inside a call is filed
   * under that call. Offered only where calling a geniro tool is put to the
   * user first, or the member runs unattended anyway — the command runs in no
   * sandbox of its own (`AdapterConfig.hostToolCallUngatedReason`).
   */
  private registerMonitorSinks(
    runId: string,
    nodes: readonly TeamMember[],
    cwdOf: () => string,
    approvalOf: (node: TeamMember) => string,
  ): void {
    const broker = this.monitorSinks;
    if (broker === undefined) {
      return;
    }
    for (const dispose of this.monitorDisposers.get(runId) ?? []) {
      dispose();
    }
    const disposers: (() => void)[] = [];
    for (const node of nodes) {
      // Every pool member must pass, on the mode it actually runs: a call
      // may land on any of them.
      const offered = Array.from({ length: poolSize(node) }, (_, index) =>
        index === 0 ? node : poolMemberNode(node, index + 1),
      ).every(
        (member) =>
          member !== null &&
          offersMonitorTools(
            this.adapterFor(member.agent).getConfig(),
            approvalOf(member),
          ),
      );
      if (!offered) {
        continue;
      }
      disposers.push(
        broker.register(runId, node.id, {
          ownerOf: (caller) => ({
            owner: {
              runId,
              memberId: node.id,
              caller,
              conversationId: callerConversationOf(caller),
              callId: this.callBroker.callAnsweredBy(runId, caller),
              target: 'team',
            },
            cwd: cwdOf(),
          }),
        }),
      );
    }
    this.monitorDisposers.set(runId, disposers);
  }

  /**
   * Give each member of this pass the team-note tools (`team_note`,
   * `team_notes`), on {@link registerArtifactPublishers}' terms. Every agent
   * of the run shares one store, whether or not it calls the others; a
   * note is written into its author's own transcript and, when that
   * conversation answers a call, filed in that call's card.
   */
  private registerTeamNoteSinks(
    runId: string,
    hostToolNodes: readonly TeamMember[],
    nodes: readonly TeamMember[],
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    const broker = this.teamNotes;
    if (broker === undefined) {
      return;
    }
    for (const dispose of this.teamNoteDisposers.get(runId) ?? []) {
      dispose();
    }
    const names = new Map<string, string>();
    for (const node of nodes) {
      names.set(node.id, node.name);
    }
    const disposers: (() => void)[] = [];
    for (const node of hostToolNodes) {
      disposers.push(
        broker.register(runId, node.id, {
          persistItem,
          writer: (caller) => ({
            memberId: callerNodeOf(caller),
            conversationId: callerConversationOf(caller),
            callId: this.callBroker.callAnsweredBy(runId, caller),
          }),
          agentName: (memberId) => names.get(memberId) ?? memberId,
          pullRequests: async () => {
            const run = await this.runDao.outcomeContextOf(
              runId,
              this.em.fork(),
            );
            return runPullRequestRows(run);
          },
        }),
      );
    }
    this.teamNoteDisposers.set(runId, disposers);
    void broker.prime(runId, hostToolNodes[0]?.id);
  }

  /**
   * Give each member of this pass the browser tools, on
   * {@link registerArtifactPublishers}' terms. A member's tabs are the run's, so
   * they share one cookie jar.
   *
   * The new-host card is raised in the shared {@link ApprovalRegistry} for that
   * member, deferred and standing: it outlives the member's turn, the user
   * answers it whenever, and the verdict reaches the member as a host wake
   * (`HostWakeGraphDelivery`), never as a message of the user's.
   */
  private registerBrowserSinks(
    runId: string,
    hostToolNodes: readonly TeamMember[],
    approvalOf: (node: TeamMember) => string,
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    const broker = this.browser;
    if (broker === undefined) {
      return;
    }
    for (const dispose of this.browserDisposers.get(runId) ?? []) {
      dispose();
    }
    this.browserDisposers.set(
      runId,
      hostToolNodes.map((node) => {
        // A call may land on any pool member, so every one must be unattended
        // for the member to skip the card.
        const members = Array.from({ length: poolSize(node) }, (_, index) =>
          index === 0 ? node : poolMemberNode(node, index + 1),
        );
        const sink: BrowserSink = {
          memberName: node.name ?? node.id,
          approvesEveryHost: () =>
            members.every(
              (member) =>
                member !== null && isUnattendedApproval(approvalOf(member)),
            ),
          toolCallDeadlineMs: () =>
            Math.min(
              ...members.flatMap((member) =>
                member === null
                  ? []
                  : [
                      this.adapterFor(member.agent).getConfig().mcp
                        .toolCallDeadlineMs,
                    ],
              ),
            ),
          askHost: (ask) =>
            this.raiseBrowserHostCard(broker, runId, node, persistItem, ask),
        };
        return broker.register(runId, node.id, sink);
      }),
    );
  }

  private async raiseBrowserHostCard(
    broker: BrowserBroker,
    runId: string,
    node: TeamMember,
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
    ask: Parameters<BrowserSink['askHost']>[0],
  ): ReturnType<BrowserSink['askHost']> {
    const memberName = node.name ?? node.id;
    const standing = this.approvals
      .listByRun(runId)
      .some(
        (entry) =>
          entry.toolName === HOST_BROWSER_HOST_CARD &&
          entry.memberId === node.id &&
          (entry.input as BrowserHostCardInput).host === ask.host,
      );
    if (standing) {
      return { status: 'standing' };
    }
    const found = await this.runDao.getById(runId, this.em.fork());
    if (found === null || found.archivedAt !== null) {
      return {
        status: 'unavailable',
        reason: 'this thread is archived, so the user cannot be asked',
      };
    }
    const requestId = this.approvals.mintCardId('browser-host');
    const input: BrowserHostCardInput = {
      host: ask.host,
      url: ask.url,
      memberName,
    };
    await persistItem(node.id, 'approval_request', null, {
      id: requestId,
      nodeId: node.id,
      toolName: HOST_BROWSER_HOST_CARD,
      input,
      ...originFields(ask.origin),
    });
    const answered = async (
      allow: boolean,
      optionId: string | undefined,
    ): Promise<void> => {
      const forSession = allow && optionId === BROWSER_SESSION_OPTION;
      try {
        await persistItem(node.id, 'approval_verdict', null, {
          id: requestId,
          nodeId: node.id,
          allow,
          ...(forSession
            ? {
                option: BROWSER_SESSION_VERDICT_OPTION,
              }
            : {}),
        });
      } catch (err) {
        this.logger.error(
          `team run ${runId} browser card verdict write failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      this.announceAwaiting(runId);
      await broker.settleHostCard(
        {
          requestId,
          owner: {
            runId,
            memberId: node.id,
            conversationId: null,
            caller: callerKey(node.id, null),
            target: 'team',
          },
          memberName,
          host: ask.host,
          op: ask.op,
        },
        { allow, optionId },
      );
    };
    this.approvals.track({
      runId,
      memberId: node.id,
      requestId,
      toolName: HOST_BROWSER_HOST_CARD,
      input,
      question: false,
      deferred: true,
      standing: true,
      respond: (allow, _answer, optionId) => {
        void answered(allow, optionId);
        return true;
      },
    });
    this.announceAwaiting(runId);
    return { status: 'asked' };
  }

  /**
   * Give each member that can lead this run `read_teams`, `propose_team`,
   * `save_project_instructions` and `save_plugin` (user decision: only the lead), offered while
   * it leads and only inside a turn of its own conversation — the one the
   * user talks to; between turns it is refused as an idle chat's is. Every
   * member gets a goal writer's sink too, so only the lead writes the run's
   * goals and the rest are known as the team's: a write waits for nobody, so
   * the lead also has it in a stretch its CLI runs by itself.
   */
  private registerLeadCardSinks(
    runId: string,
    team: Team,
    hostToolNodes: readonly TeamMember[],
    ownTurnLive: (memberId: string) => boolean,
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    for (const dispose of this.leadCardDisposers.get(runId) ?? []) {
      dispose();
    }
    const lead = triggerMemberId(team);
    const disposers: (() => void)[] = [];
    for (const node of hostToolNodes) {
      const offeredTo = (conversationId: string | null): boolean =>
        node.id === lead && conversationId === null && ownTurnLive(node.id);
      if (this.goalWriters !== undefined) {
        disposers.push(
          this.goalWriters.register(
            runId,
            node.id,
            { runId },
            {
              offeredTo: (conversationId) =>
                offeredTo(conversationId) ||
                (node.id === lead &&
                  conversationId === null &&
                  this.offTurnNodes.has(nodeSessionKey(runId, node.id))),
            },
          ),
        );
      }
      if (node.id !== lead) {
        continue;
      }
      if (this.notices !== undefined) {
        disposers.push(
          this.notices.register(
            runId,
            node.id,
            {
              persistItem,
              recorder: (caller: string) => ({
                memberId: callerNodeOf(caller),
                conversationId: callerConversationOf(caller),
                callId: this.callBroker.callAnsweredBy(runId, caller),
              }),
            },
            { offeredTo },
          ),
        );
      }
      if (this.teamProposals !== undefined) {
        disposers.push(
          this.teamProposals.register(
            runId,
            node.id,
            { runId, runTeam: 'change' },
            { offeredTo },
          ),
        );
      }
      const propose = this.leadProjectCards;
      if (this.projectInstructionCards !== undefined && propose !== null) {
        disposers.push(
          this.projectInstructionCards.register(
            runId,
            node.id,
            (change, _signal, origin) => propose(runId, change, origin),
            { offeredTo, answersAtOnce: true },
          ),
        );
      }
      const proposePlugin = this.leadPluginCards;
      if (this.pluginCards !== undefined && proposePlugin !== null) {
        disposers.push(
          this.pluginCards.register(
            runId,
            node.id,
            (proposal, _signal, origin) =>
              proposePlugin(runId, proposal, origin),
            { offeredTo, answersAtOnce: true },
          ),
        );
      }
      const proposeResource = this.leadResourceCards;
      if (this.resourceCards !== undefined && proposeResource !== null) {
        disposers.push(
          this.resourceCards.register(
            runId,
            node.id,
            (card, _signal, origin) => proposeResource(runId, card, origin),
            { offeredTo, answersAtOnce: true },
          ),
        );
      }
    }
    this.leadCardDisposers.set(runId, disposers);
  }

  /** Install how the lead's project card is raised (`TeamCardsService`). */
  useLeadProjectCards(
    propose: (
      runId: string,
      change: HostProjectInstructions,
      origin?: RowOrigin,
    ) => Promise<HostProjectInstructionsOutcome>,
  ): void {
    this.leadProjectCards = propose;
  }

  /** Install how the lead's plugin card is raised (`TeamCardsService`). */
  useLeadPluginCards(
    propose: (
      runId: string,
      proposal: HostPluginProposal,
      origin?: RowOrigin,
    ) => Promise<HostPluginOutcome>,
  ): void {
    this.leadPluginCards = propose;
  }

  /** Install how the lead's resource cards are raised (`TeamCardsService`). */
  useLeadResourceCards(
    propose: (
      runId: string,
      card: HostResourceCard,
      origin?: RowOrigin,
    ) => Promise<HostResourceOutcome>,
  ): void {
    this.leadResourceCards = propose;
  }

  useMemberQuestionCards(cards: MemberQuestionCards): void {
    this.memberQuestionCards = cards;
  }

  /**
   * The pages a callee's question passed, as its caller's envelope names them:
   * resolved against the run the same way a card's attachments are.
   */
  private async questionPagesOf(
    runId: string,
    questions: HostQuestion[],
    artifacts: readonly string[],
  ): Promise<CallPublishedPage[]> {
    const fields = await this.questionAttachments?.cardFields(
      runId,
      questions,
      artifacts,
    );
    return fields !== undefined && 'attachments' in fields
      ? fields.attachments.map((page) => ({
          artifact_id: page.artifactId,
          title: page.title,
          version: page.version,
        }))
      : [];
  }

  /**
   * Offer a member's own conversation `ask_user_question` once its turn is
   * over, for what its CLI does by itself: no turn holds the call, so the card
   * stands and the answer starts the next one.
   */
  private keepMemberAsker(runId: string, memberId: string): void {
    if (
      this.userQuestions === undefined ||
      this.deleting.has(runId) ||
      this.userQuestions.canAsk(runId, memberId)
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
      this.sessions.peek(nodeSessionKey(runId, memberId)) === null
        ? { status: 'unavailable', reason: 'this run was stopped' }
        : this.askMemberDeferred(
            runId,
            memberId,
            questions,
            title,
            artifacts,
            origin,
            () => this.userQuestions?.stopped(asker) === true,
            reply,
          );
    this.keptAskers.set(
      nodeSessionKey(runId, memberId),
      this.userQuestions.register(runId, memberId, asker),
    );
  }

  /** A member's own question on a CLI that will not hold the call open. */
  private askMemberDeferred(
    runId: string,
    memberId: string,
    questions: HostQuestion[],
    title: string | null,
    artifacts: readonly string[],
    origin: RowOrigin | undefined,
    stopped: () => boolean,
    reply: string | null,
  ): Promise<HostQuestionOutcome> {
    return (
      this.memberQuestionCards?.ask(
        runId,
        memberId,
        questions,
        title,
        undefined,
        artifacts,
        origin,
        stopped,
        reply,
      ) ??
      Promise.resolve({
        status: 'unavailable',
        reason: 'no question card can be put up in this run',
      })
    );
  }

  /** Who leads a team run — its trigger's member — or null for no team run or no lead. */
  async currentLead(runId: string): Promise<string | null> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.teamId === null) {
      return null;
    }
    return triggerMemberId(
      await this.runTeams.teamOf(assertTeamRun(run, runId), em),
    );
  }

  /**
   * Give each member of this pass `flag_issue`, on
   * {@link registerArtifactPublishers}' terms. The flag is stamped with the
   * conversation that raised it and the call it answers.
   */
  private registerFlagSinks(
    runId: string,
    hostToolNodes: readonly TeamMember[],
  ): void {
    const broker = this.flags;
    if (broker === undefined) {
      return;
    }
    for (const dispose of this.flagDisposers.get(runId) ?? []) {
      dispose();
    }
    const byId = new Map(hostToolNodes.map((node) => [node.id, node]));
    this.flagDisposers.set(
      runId,
      hostToolNodes.map((node) =>
        broker.register(runId, node.id, {
          raiser: (caller) => {
            const memberId = callerNodeOf(caller);
            const member = byId.get(memberId) ?? node;
            return {
              memberId,
              conversationId: callerConversationOf(caller),
              callId: this.callBroker.callAnsweredBy(runId, caller),
              agentKind: member.agent,
              model: member.model ?? null,
            };
          },
        }),
      ),
    );
  }

  /**
   * Give each call-capable member of this pass `record_outcome` and
   * `milestone`, on {@link registerArtifactPublishers}' terms. Their rows go
   * into the recording conversation's own transcript and, when that
   * conversation answers a call, into that call's card — a team note's filing.
   */
  private registerRunOutcomeSinks(
    runId: string,
    hostToolNodes: readonly TeamMember[],
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    for (const dispose of this.runOutcomeDisposers.get(runId) ?? []) {
      dispose();
    }
    const sink = {
      persistItem,
      recorder: (caller: string) => ({
        memberId: callerNodeOf(caller),
        conversationId: callerConversationOf(caller),
        callId: this.callBroker.callAnsweredBy(runId, caller),
      }),
      compacting: (caller: string) =>
        this.compactingCallers.get(runId)?.has(caller) === true,
    };
    const brokers = [this.runOutcomes, this.milestones].filter(
      (broker) => broker !== undefined,
    );
    this.runOutcomeDisposers.set(
      runId,
      hostToolNodes.flatMap((node) =>
        brokers.map((broker) => broker.register(runId, node.id, sink)),
      ),
    );
  }

  /**
   * `execute` for each member of this pass (`CodeModeSink`): the member's own
   * rule for each call its script makes — an `auto` member's run, the tools a
   * team member calls at every level (`teamApprovesHostTool`), a card for the
   * rest — and its rows filed under the call its conversation answers, or
   * answered last (`CallBroker.callOfConversation`).
   */
  private registerCodeModeSinks(
    runId: string,
    hostToolNodes: readonly TeamMember[],
    cwdOf: () => string | null,
    approvalOf: (node: TeamMember) => ChatApprovalMode,
    turnLive: (caller: string) => boolean,
    turnOf: (caller: string) => object | null,
    persistItem: (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
    ) => Promise<ItemWire>,
  ): void {
    const broker = this.codeModeSinks;
    if (broker === undefined) {
      return;
    }
    for (const dispose of this.codeModeDisposers.get(runId) ?? []) {
      dispose();
    }
    const serverName = HOST_MCP_SERVER_NAME;
    const sessionOf = (
      node: TeamMember,
      caller: string,
    ): AgentSession | null => {
      const conversationId = callerConversationOf(caller);
      return this.sessions.peek(
        conversationId === null
          ? nodeSessionKey(runId, node.id)
          : callSessionKey(runId, conversationId),
      );
    };
    this.codeModeDisposers.set(
      runId,
      hostToolNodes.map((node) =>
        broker.register(runId, node.id, {
          toolCallDeadlineMs: () =>
            this.adapterFor(node.agent).getConfig().mcp.toolCallDeadlineMs,
          toolOutputLimitChars: () =>
            this.adapterFor(node.agent).getConfig().mcp.toolOutputLimitChars,
          decide: (_caller, toolName, input) =>
            approvalOf(node) === 'auto' ||
            teamApprovesHostTool(serverName, toolName) ||
            (this.mcpGrants?.allows(runId, toolName, input) ?? false)
              ? true
              : null,
          policy: (caller) => {
            const folder = cwdOf();
            return {
              mode: approvalOf(node),
              readOnly: false,
              adapter: this.adapterFor(node.agent),
              place:
                folder === null
                  ? null
                  : {
                      cwd: folder,
                      configDir: node.configDir ?? null,
                      loadedHooks: sessionOf(node, caller)?.loadedHooks ?? null,
                    },
            };
          },
          persist: async (caller, kind, role, payload) => {
            const callId = this.callBroker.callOfConversation(runId, caller);
            const row = await persistItem(node.id, kind, role, {
              ...payload,
              nodeId: node.id,
              ...(callId === null ? {} : { callId }),
            });
            return row.seq;
          },
          announceAwaiting: () => this.announceAwaiting(runId),
          openExecuteCall: (_caller, code) =>
            this.openExecuteCalls.claim(`${runId}::${node.id}`, code),
          awaitExecuteCall: (_caller, code) =>
            this.openExecuteCalls.claimWithin(
              `${runId}::${node.id}`,
              code,
              this.adapterFor(node.agent).getConfig().mcp
                .callAnnouncedWithinMs ?? 0,
            ),
          deliverLater: async (caller, text, tool) => {
            const hostWakes = this.hostWakes;
            if (hostWakes !== undefined) {
              const wake = (): void => {
                hostWakes.publish(
                  lateResultWake(
                    {
                      runId,
                      memberId: node.id,
                      conversationId: callerConversationOf(caller),
                      caller,
                      target: 'team',
                    },
                    text,
                    tool,
                  ),
                );
              };
              const joined =
                this.liveRuns.get(runId)?.joinConversation(caller, {
                  prompt: text,
                  row: lateResultRow(tool, text, false),
                  onDropped: wake,
                }) ?? false;
              if (!joined) {
                wake();
              }
            } else {
              await this.sendMessage(runId, text);
            }
          },
          lateResultJoinsTurn: () =>
            joinsRunningTurn(this.adapterFor(node.agent).getConfig().followUp),
          betweenTurns: (caller) => !turnLive(caller),
          turnOf,
          folder: cwdOf,
          scratchpad: (caller) => sessionOf(node, caller)?.scratchpad ?? null,
        }),
      ),
    );
  }

  /** Track one member's open `execute` calls from the events its CLI streams. */
  private trackExecuteCall(
    runId: string,
    memberId: string,
    event: AgentEvent,
  ): void {
    const key = `${runId}::${memberId}`;
    if (
      event.type === 'tool_call' &&
      event.parentToolUseId === undefined &&
      isHostExecuteCall(HOST_MCP_SERVER_NAME, event.name)
    ) {
      this.openExecuteCalls.open(key, event.id, event.input);
    } else if (event.type === 'tool_result') {
      this.openExecuteCalls.close(key, event.id);
    }
  }

  /** Drop every per-key fact of one run — its keys are `<runId>::…`. */
  private forgetCompactions(runId: string): void {
    const prefix = runSessionKeyPrefix(runId);
    for (const [key, held] of [...this.offTurnNodes]) {
      if (key.startsWith(prefix)) {
        this.offTurnNodes.delete(key);
        held.release?.();
      }
    }
    for (const key of [...this.conversationCards.keys()]) {
      if (key.startsWith(prefix)) {
        this.conversationCards.delete(key);
      }
    }
    for (const key of [...this.carriedSummaries.keys()]) {
      if (key.startsWith(prefix)) {
        this.carriedSummaries.delete(key);
      }
    }
    for (const key of [...this.compactionBaselines.keys()]) {
      if (key.startsWith(prefix)) {
        this.compactionBaselines.delete(key);
      }
    }
  }

  /**
   * Team runs, newest first (the Chats page's run picker).
   *
   * `scope` is the chat listing's own, and the sidebar sends the SAME one to
   * both: a team run is shelved by `archivedAt` exactly as a chat is, so
   * the two halves of one list have to agree about how much of the archive they
   * are showing.
   */
  async listRuns(
    scope: ChatListScope = 'active',
    page: RunListPage = {},
  ): Promise<RunWire[]> {
    const em = this.em.fork();
    const runs = await this.runDao.listTeamRuns(scope, em, page);
    await this.pullRequests.sync(runs, em);
    return this.wiresOf(runs, em);
  }

  /** What a team run's row reads off this engine, for every route that states one. */
  liveFactsOf(runId: string): TeamRunFacts {
    return {
      shellsOpen: this.backgroundWork.shellsOpen(runId),
      subagentsOut: this.backgroundWork.subagentsOut(runId),
      awaitingCalls: this.callBroker.awaitingCalls(runId),
      rootsWorking: this.workingRoots.get(runId)?.size ?? 0,
      newestShellOpenedAt: this.backgroundWork.newestShellOpenedAt(runId),
      callsWaiting: this.callBroker.callsWaiting(runId),
    };
  }

  /** Each run as every client reads it: its row and all it is doing right now. */
  private async wiresOf(runs: Run[], em: EntityManager): Promise<RunWire[]> {
    const [previews, projectNames] = await Promise.all([
      this.itemDao.runPreviews(
        runs.map((run) => run.id),
        em,
      ),
      this.projectScope.liveNamesOf(runs.map((run) => run.projectId)),
    ]);
    // Same registry the chat list reads: a team member parked on an `ask`
    // card blocks its run exactly as a chat's question blocks that chat, and
    // both lists feed the same sidebar.
    return mapInSlices(runs, (run) => {
      const live = this.liveFactsOf(run.id);
      return runToWire(
        run,
        previews.get(run.id) ?? null,
        this.approvals.awaitingFor(run.id),
        0,
        null,
        live.shellsOpen,
        live.subagentsOut,
        // The one reading here that a CHAT row can never carry: a team
        // agent parked inside `await_agent` is in a turn and producing
        // nothing, and the composer has to know before it queues a message.
        // On the snapshot rather than the announce alone because the wait
        // lasts as long as the callees do — see `RunWire.awaitingCalls`.
        live.awaitingCalls,
        live.rootsWorking,
        null,
        this.monitors?.stillRunning(run.id).length ?? 0,
        projectNames.get(run.projectId ?? '') ?? null,
        false,
        null,
        null,
        live.newestShellOpenedAt,
        live.callsWaiting,
        this.monitorStops?.count(run.id) ?? 0,
        this.scriptWaits?.toolsOf(run.id) ?? [],
        this.pullRequestNews?.chatFix(run),
      );
    });
  }

  /** Send every client this run's row as the list answers it. */
  async announceRun(runId: string): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run !== null) {
      this.bus.publishRunsChanged(await this.wiresOf([run], em));
    }
  }

  /**
   * Tell every window what this run is parked on NOW — the team twin of
   * `ChatService.announceAwaiting`, read from the same registry.
   *
   * The runs listing answers `awaiting` per run, but a listing is a SNAPSHOT:
   * a window keeps whatever it last read until an announce moves it. The chat
   * path announces at every transition; this path announced at none, so a
   * listing taken while a member's question was open left the row reading
   * `needs more info` for good after the question was answered. The open
   * thread derives its badge from the transcript (card answered → `running`),
   * the sidebar and the notification rules read the row — so every switch
   * AWAY from the thread flipped it back to waiting and posted "Waiting for
   * your answer" again. REPORTED as a notification that came back each time
   * another thread was opened, over a run the daemon itself reported as
   * `awaiting: null`.
   *
   * `status: null`: the badge's status belongs to whatever settles the run,
   * and an announce that never read the row must not assert one.
   */
  announceAwaiting(runId: string): void {
    this.bus.publishRunStatus({
      runId,
      status: null,
      awaiting: this.approvals.awaitingFor(runId),
    });
  }

  /** Per-member execution states of one run (member chips + reconnect snapshot). */
  async getNodeStates(runId: string): Promise<NodeStateWire[]> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    const rows = await this.nodeStateDao.listByRun(runId, em);
    // Each member's wall-measured turns — what its CLI did not time — served on
    // top of the CLI-reported `workedMs` the row holds.
    const wallByNode = await this.wallTurns.nodeSums(runId, em);
    const adapters = this.adapters.all();
    const poolKinds = snapshotPoolKinds(run.teamSnapshot);
    const handOffs =
      poolKinds.size === 0 ? [] : await this.itemDao.poolHandOffRows(runId, em);
    const ownPoolMembers = readNodePoolMembers(handOffs);
    const ownPoolPins = readNodePoolPins(handOffs);
    const poolSizes = new Map(
      [...snapshotNodePoolProfiles(run.teamSnapshot)].map(([id, profiles]) => [
        id,
        profiles.length,
      ]),
    );
    /** The recorded pool member, unless the pool no longer has it. */
    const ownPoolMemberOf = (memberId: string): number | null => {
      const size = poolSizes.get(memberId);
      if (size === undefined) {
        return null;
      }
      const recorded = ownPoolMembers.get(memberId);
      return recorded !== undefined && recorded <= size ? recorded : null;
    };
    const poolChoices = this.poolChoices.get(runId);
    // Spend over EVERY turn the run wrote, per member, per call and per member's
    // own conversation — the figures a client's loaded window cannot sum.
    const usageRows = await this.kindRows.rowsOf(runId, USAGE_ITEM_KINDS);
    // Each turn's worked time on the chat totals' rule: the CLI's own time
    // less what a card held of it, plus what the daemon measured of a turn
    // its CLI timed nothing of.
    const holds =
      (await this.heldWork?.turnHoldsOf(runId)) ??
      new Map<number, { heldMs: number }>();
    const wallBySeq = await this.wallTurns.nodeTurnsBySeq(runId, em);
    const { byMember, byOwnConversation, byCall } = foldConversationTotals(
      usageRows,
      holds,
      wallBySeq,
    );
    // The part of each member's spend run on a CLI that prices its own turns —
    // what a polled bill is added to (`withNodePolledSpend`).
    const selfPriced = new Map<string, ChatTotalsWire>();
    const callSelfPriced = new Map<string, ChatTotalsWire>();
    const pollsSpend = (kind: string | null): boolean =>
      pollsSpendFor(adapters, kind);
    const turnKindOf = await turnKindReader(
      usageRows,
      new Map(rows.map((row) => [row.memberId, row.agentKind])),
      () => this.nodeStateDao.recordedTurnKinds(runId, em),
    );
    // Each conversation's newest turn ending and the lifetime last stated for
    // it, per call and per member's own conversation — what its prompt-cache
    // expiry is read from.
    const callCache = new Map<string, TurnCacheClock>();
    const mainCache = new Map<string, TurnCacheClock>();
    const nodeTtl = new Map<string, number>();
    const totalsIn = <K>(
      map: Map<K, ChatTotalsWire>,
      key: K,
    ): ChatTotalsWire => {
      const totals = map.get(key) ?? emptyTotals();
      map.set(key, totals);
      return totals;
    };
    const addTo = <K>(
      map: Map<K, ChatTotalsWire>,
      key: K,
      figures: UsageFigures,
    ): void => {
      addUsage(totalsIn(map, key), figures);
    };
    // The newest model each member's turns named, on the transcript fold's rule:
    // a turn that named none says nothing about a switch.
    const models = new Map<string, string>();
    const callModels = new Map<
      string,
      Pick<NodeStateWire['callFigures'][number], 'model' | 'modelPoolMember'>
    >();
    for (const turn of usageRows) {
      if (turn.memberId === null) {
        continue;
      }
      const payload = asRecord(parseJsonColumn(turn.payload));
      const member = turnMemberOf(payload);
      const model = asRecord(payload?.usage)?.contextModel;
      // Call-only members show pool member 1. A pooled member a pass starts
      // instead shows the pool member holding its own conversation, beside
      // that pool member's window.
      const ownMember = payload?.nodePoolMember;
      const ownsModel =
        typeof ownMember === 'number' &&
        ownMember === (ownPoolMembers.get(turn.memberId) ?? 1) &&
        (payload?.callId === null || payload?.callId === undefined) &&
        (payload?.parentToolUseId === null ||
          payload?.parentToolUseId === undefined);
      if (
        (member === null || ownsModel) &&
        typeof model === 'string' &&
        model.length > 0
      ) {
        models.set(turn.memberId, model);
      }
      const callId =
        typeof payload?.callId === 'string' ? payload.callId : null;
      const named = asString(payload?.turnModel) ?? reportedModelOf(payload);
      if (
        callId !== null &&
        named !== null &&
        (payload?.parentToolUseId === null ||
          payload?.parentToolUseId === undefined)
      ) {
        const poolMember = payload?.turnPoolMember ?? payload?.nodePoolMember;
        callModels.set(callId, {
          model: named,
          modelPoolMember: typeof poolMember === 'number' ? poolMember : null,
        });
      }
      const clocks = callId === null ? mainCache : callCache;
      const clockKey = callId ?? turn.memberId;
      // Every ending moves the clock, priced or not: a turn served wholly
      // from cache may report no figures and still refreshed the cache.
      // Per member AND CLI: a pool member on another CLI states its own
      // lifetime, or none, and must not inherit this one.
      const ttlKey = `${turn.memberId}#${member?.agentKind ?? ''}`;
      clocks.set(
        clockKey,
        advanceCacheClock(
          clocks.get(clockKey),
          turn.createdAt,
          payload,
          nodeTtl.get(ttlKey) ?? null,
        ),
      );
      const stated = statedTtlOf(payload);
      if (stated !== null) {
        nodeTtl.set(ttlKey, stated);
      }
      const figures = usageFiguresFrom(payload);
      if (figures === null) {
        continue;
      }
      if (!pollsSpend(turnKindOf(turn, payload))) {
        addTo(selfPriced, turn.memberId, figures);
        if (callId !== null) {
          addTo(callSelfPriced, callId, figures);
        }
      }
    }
    // Each call's START as its own row recorded it, keyed by call — what a
    // client whose window opens after that row needs to title the call's card.
    const starts = new Map<
      string,
      {
        memberId: string;
        start: NonNullable<NodeStateWire['calls'][number]['start']>;
      }
    >();
    const callRows = await this.kindRows.rowsOfView(
      runId,
      CALL_RECORDS,
      'fresh',
    );
    for (const row of callRows) {
      if (row.kind !== 'call_started') {
        continue;
      }
      const payload = asRecord(parseJsonColumn(row.payload));
      const text = (key: string): string | null =>
        typeof payload?.[key] === 'string' ? payload[key] : null;
      const callId = text('callId');
      const calleeMemberId = text('calleeNodeId');
      if (callId === null || calleeMemberId === null || starts.has(callId)) {
        continue;
      }
      starts.set(callId, {
        memberId: calleeMemberId,
        start: {
          callerMemberId: text('callerNodeId'),
          title: callStartedTitle(payload),
          mode: text('mode'),
          thread: text('thread'),
          startedAt: Number.isFinite(row.createdAt?.getTime())
            ? row.createdAt.getTime()
            : null,
        },
      });
    }
    // Grouped by the member that ran each call, so a reconnecting client gets one
    // ring per call thread beside the member's own collapsed figure.
    const callsByNode = new Map<string, NodeStateWire['calls']>();
    const pushCall = (
      memberId: string,
      call: NodeStateWire['calls'][number],
    ): void => {
      const forNode = callsByNode.get(memberId) ?? [];
      forNode.push(call);
      callsByNode.set(memberId, forNode);
    };
    // Each call's own tools, keyed by call and the member that ran it — counted
    // by `in_call`, so the run's rows are stamped first.
    await this.calls.ensureIndexed(runId);
    const callTools = new Map(
      (await this.itemDao.ownToolCallsByCall(runId, em)).map((count) => [
        `${count.memberId}\u0000${count.callId}`,
        count,
      ]),
    );
    const toolsOf = (
      memberId: string,
      callId: string,
    ): Pick<
      NodeStateWire['callFigures'][number],
      'toolCalls' | 'toolCallsThroughSeq'
    > => {
      const count = callTools.get(`${memberId}\u0000${callId}`);
      return {
        toolCalls: count?.calls ?? 0,
        toolCallsThroughSeq: count?.lastSeq ?? null,
      };
    };
    const callClocks = callClocksFrom(
      await this.kindRows.rowsOf(runId, SPAN_ROW_KINDS, 'fresh'),
    );
    // Every call's FIGURES, never capped: the maps above already cover every
    // call of the run, so only the heavy listing below is bounded.
    const callNodes = new Map<string, string>();
    for (const [callId, started] of starts) {
      callNodes.set(callId, started.memberId);
    }
    for (const [callId, spent] of byCall) {
      if (!callNodes.has(callId)) {
        callNodes.set(callId, spent.memberId);
      }
    }
    for (const count of callTools.values()) {
      if (!callNodes.has(count.callId)) {
        callNodes.set(count.callId, count.memberId);
      }
    }
    const callSessions = await this.callContextDao.sessionsByCall(runId, em);
    for (const record of readCallSeed(callRows).records) {
      if (record.sessionId !== null) {
        const sessions = callSessions.get(record.callId) ?? [];
        callSessions.set(record.callId, [...sessions, record.sessionId]);
      }
    }
    const ledgers = new Map(
      rows.map((row) => [row.memberId, readPolledSpendLedger(row.polledSpend)]),
    );
    // Summed per conversation by the client, so a session the conversation's
    // calls share is billed to the first of them alone.
    const billed = new Set<string>();
    const figuresByNode = new Map<string, NodeStateWire['callFigures']>();
    for (const [callId, memberId] of [...callNodes].sort(
      ([a], [b]) => (callNumber(a) ?? 0) - (callNumber(b) ?? 0),
    )) {
      const forNode = figuresByNode.get(memberId) ?? [];
      const sessions = (callSessions.get(callId) ?? []).filter(
        (sessionId) => !billed.has(sessionId),
      );
      for (const sessionId of sessions) {
        billed.add(sessionId);
      }
      forNode.push({
        callId,
        totals: withNodePolledSpend(
          byCall.get(callId)?.totals ?? emptyTotals(),
          callSelfPriced.get(callId) ?? emptyTotals(),
          conversationsBill(
            ledgers.get(memberId) ?? new Map<string, ConversationSpend>(),
            new Set(sessions),
          ),
        ),
        clock: callClocks.get(callId) ?? null,
        ...toolsOf(memberId, callId),
        promptCacheExpiresAt: cacheExpiryOf(callCache.get(callId)),
        model: callModels.get(callId)?.model ?? null,
        modelPoolMember: callModels.get(callId)?.modelPoolMember ?? null,
      });
      figuresByNode.set(memberId, forNode);
    }
    const readings = await this.callContextDao.listByRun(runId, em);
    for (const call of readings) {
      pushCall(call.memberId, {
        callId: call.callId,
        contextTokens: call.contextTokens,
        contextEstimated: call.contextEstimated === true,
        contextWindowTokens: call.contextWindowTokens,
        start: starts.get(call.callId)?.start ?? null,
      });
    }
    // A call that has no `call_context` row — it has not reported a context
    // reading — is still owed its start. Newest first and within the listing's
    // own cap, which bounds the briefs every re-read carries.
    const read = new Set(readings.map((call) => call.callId));
    const unread = [...callNodes.keys()]
      .filter((callId) => !read.has(callId))
      .sort((a, b) => (callNumber(b) ?? 0) - (callNumber(a) ?? 0))
      .slice(0, Math.max(0, CALL_CONTEXT_SNAPSHOT_LIMIT - readings.length))
      .reverse();
    for (const callId of unread) {
      pushCall(callNodes.get(callId)!, {
        callId,
        contextTokens: null,
        contextEstimated: false,
        contextWindowTokens: null,
        start: starts.get(callId)?.start ?? null,
      });
    }
    return rows.map((row) => ({
      runId: row.runId,
      memberId: row.memberId,
      status: row.status,
      contextTokens: row.contextTokens,
      contextEstimated: row.contextEstimated === true,
      contextWindowTokens: row.contextWindowTokens,
      model: models.get(row.memberId) ?? null,
      calls: callsByNode.get(row.memberId) ?? [],
      callFigures: figuresByNode.get(row.memberId) ?? [],
      // A polled-spend member's turns carry no price; its polled bill stands for
      // them, beside whatever a self-pricing pool member's turns cost.
      totals: withNodePolledSpend(
        byMember.get(row.memberId) ?? emptyTotals(),
        selfPriced.get(row.memberId) ?? emptyTotals(),
        row,
      ),
      mainTotals: byOwnConversation.get(row.memberId) ?? emptyTotals(),
      promptCacheExpiresAt: cacheExpiryOf(mainCache.get(row.memberId)),
      workedMs: servedWorkedMs(row.workedMs, wallByNode.get(row.memberId), row),
      toolCalls: row.toolCalls,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      error: row.error,
      poolMember: poolSizes.has(row.memberId)
        ? (ownPoolMemberOf(row.memberId) ?? 1)
        : null,
      poolMemberPinned:
        ownPoolMemberOf(row.memberId) !== null && ownPoolPins.has(row.memberId),
      poolMemberNext: poolChoices?.get(row.memberId) ?? null,
    }));
  }

  /**
   * Run a member's OWN conversation on pool member `member` from now on, and
   * pin it there: it never moves back on its own, until a turn of it fails
   * through the pool (a usage limit, a sign-out), which hands it on and
   * releases the pin. An idle conversation moves at once; one whose turn is
   * running moves when its next turn starts. A move leaves the CLI session,
   * which belongs to the account it was opened on, and the next turn starts
   * on the new member from a transcript excerpt.
   */
  async setOwnPoolMember(
    runId: string,
    memberId: string,
    member: number,
    notice?: { message: string; extra: Record<string, unknown> },
  ): Promise<SetPoolMemberResult> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    this.profiles?.assertOwns(run);
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        "this run is archived — unarchive it to change an agent's pool member",
      );
    }
    const team = await this.runTeams.teamOf(run, em);
    const node = team.members.find((entry) => entry.id === memberId);
    if (node === undefined) {
      throw new NotFoundException(
        'NODE_NOT_FOUND',
        `team ${run.teamId} has no member: ${memberId}`,
      );
    }
    const size = poolSize(node);
    if (size === 1) {
      throw new BadRequestException(
        'NO_AGENT_POOL',
        `'${memberId}' has no agent pool`,
      );
    }
    const target = poolMemberNode(node, member);
    if (target === null) {
      throw new BadRequestException(
        'UNKNOWN_POOL_MEMBER',
        `'${memberId}' has pool members 1–${size}, not ${member}`,
      );
    }
    const rowFor = (
      from: number,
      previousSessionId: string | null,
      moved: boolean,
    ): Record<string, unknown> => ({
      ...notice?.extra,
      ...nodePoolHandOffRow({
        member,
        fromMember: from,
        previousSessionId,
        message:
          notice?.message ??
          poolSwitchNotice(
            node.name ?? node.id,
            { member, node: target },
            moved,
          ),
        pinnedByUser: true,
        ranOn: null,
      }),
    });
    const live = this.liveRuns.get(runId);
    if (live !== undefined) {
      const applied = await live.pinPoolMember(memberId, member, rowFor);
      if (applied !== 'busy') {
        this.dropPoolChoice(runId, memberId);
        return { member, applied };
      }
      const choices = this.poolChoices.get(runId) ?? new Map<string, number>();
      choices.set(memberId, member);
      this.poolChoices.set(runId, choices);
      return { member, applied: 'next_turn' };
    }
    this.dropPoolChoice(runId, memberId);
    const handOffs = await this.itemDao.poolHandOffRows(runId, em);
    const recorded = readNodePoolMembers(handOffs).get(memberId) ?? 1;
    const from = poolMemberNode(node, recorded) === null ? 1 : recorded;
    const moved = member !== from;
    if (!moved && readNodePoolPins(handOffs).has(memberId)) {
      return { member, applied: 'unchanged' };
    }
    let previousSessionId: string | null = null;
    if (moved) {
      previousSessionId =
        (await this.nodeStateDao.getByRunNode(runId, memberId, em))
          ?.agentSessionId ?? null;
      const sessionKey = nodeSessionKey(runId, memberId);
      this.sessions.retire(
        sessionKey,
        'the user moved its conversation to another pool member',
      );
      this.compactionBaselines.delete(sessionKey);
      await this.nodeStateDao.clearConversation(runId, memberId, em);
    }
    await this.persist(
      em,
      runId,
      memberId,
      await this.seqs.reserve(runId),
      'system',
      null,
      rowFor(from, previousSessionId, moved),
    );
    return { member, applied: 'now' };
  }

  /** The pool member a member's own conversation runs on, or moves to when its next turn starts. */
  async ownPoolMember(runId: string, node: TeamMember): Promise<number> {
    const chosen = this.poolChoices.get(runId)?.get(node.id);
    if (chosen !== undefined && poolMemberNode(node, chosen) !== null) {
      return chosen;
    }
    return this.heldPoolMember(runId, node);
  }

  private async heldPoolMember(
    runId: string,
    node: TeamMember,
  ): Promise<number> {
    const handOffs = await this.itemDao.poolHandOffRows(runId, this.em.fork());
    const recorded = readNodePoolMembers(handOffs).get(node.id) ?? 1;
    return poolMemberNode(node, recorded) === null ? 1 : recorded;
  }

  /** Whether a pass of the run is live in this daemon, so a change reaches it now. */
  hasLivePass(runId: string): boolean {
    return this.liveRosters.has(runId);
  }

  /** The pool member the user picked while a turn ran, taken by its next turn. */
  private takePoolChoice(runId: string, node: TeamMember): number | null {
    const member = this.poolChoices.get(runId)?.get(node.id);
    if (member === undefined) {
      return null;
    }
    this.dropPoolChoice(runId, node.id);
    return poolMemberNode(node, member) === null ? null : member;
  }

  private dropPoolChoice(runId: string, memberId: string): void {
    const choices = this.poolChoices.get(runId);
    choices?.delete(memberId);
    if (choices?.size === 0) {
      this.poolChoices.delete(runId);
    }
  }

  /**
   * Close team runs a crash / SIGKILL left non-terminal (mirror of the
   * chat service's boot reconcile — see its doc for why this is called from
   * `main.ts` after the schema sync). Stuck `running` members go `failed`,
   * never-started `pending` members go `skipped`, and the run rolls up `failed`.
   * `cause` is written onto the run's row as the chat twin's is.
   */
  async reconcileOrphanedRuns(
    cause: InterruptCause,
    detail: string | null = null,
    /** False on a stand: every kept team run waits for the user's choice. */
    unattended = true,
    /** When the stopped daemon was last seen running (`PreviousStop.lastSeenAt`). */
    lastSeenAt: number | null = null,
  ): Promise<void> {
    try {
      const em = this.em.fork();
      const listed = await this.runDao.listRunningTeamRuns(em);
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
          continue; // a live executor legitimately owns this run
        }
        let seq = (await this.itemDao.maxSeq(run.id, em)) + 1;
        const endedAt = lastSignOfWork(lastActivity.get(run.id), lastSeenAt);
        const owed = readRestartContinuation(run.restartContinuation ?? null);
        const continues = run.archivedAt === null;
        // The kill took the in-memory registry with it, so no settle path ever
        // swept these — without this the cards come back looking answerable.
        // Not the lead's standing cards, which are put back at boot from their
        // columns (the chat twin spares its own the same way).
        const history = await this.itemDao.rowsOfKinds(
          run.id,
          [...ANSWERABILITY_KINDS, ...OPEN_WORK_KINDS],
          undefined,
          em,
        );
        const standing = new Set(
          [
            standingProposalCardId(run.pendingTeamProposal ?? null),
            teamProjectCardId(run.pendingTeamProjectCard ?? null),
            ...((await this.goals?.standingCardIds(run.id)) ?? []),
          ].filter((id): id is string => id !== null),
        );
        for (const request of unansweredRequests(history).filter(
          (request) => !standing.has(request.payload.id),
        )) {
          await this.persist(
            em,
            run.id,
            request.memberId,
            seq++,
            'unanswerable',
            null,
            {
              ...request.payload,
              ...(request.memberId ? { nodeId: request.memberId } : {}),
            },
            endedAt,
          );
        }
        if (continues) {
          const held = !unattended || !resumesUnattended(cause);
          const kept = await this.keepOpenForContinuation(
            em,
            run,
            history,
            seq,
            { cause, held, owed, endedAt },
          );
          if (kept !== null) {
            const message = `team run interrupted — ${interruptCauseClause(cause, detail)} while it was running — ${held ? 'it continues once you choose to continue it' : 'work continues'}`;
            if (owed === null || (held && !owed.held)) {
              await this.persist(em, run.id, null, kept, 'error', null, {
                message,
                interrupted: true,
                interruptCause: cause,
                ...(detail !== null ? { interruptDetail: detail } : {}),
                continues: true,
              });
            }
            await this.flagInterrupted(
              run.id,
              cause,
              owed === null || (held && !owed.held) ? kept : null,
              message,
              lastActivity.get(run.id),
            );
            continue;
          }
        }
        if (owed !== null) {
          await this.runDao.setRestartContinuation(run.id, null, em);
        }
        if ((run.terminalWaits ?? null) !== null) {
          await this.runDao.setTerminalWaits(run.id, null, em);
        }
        const message = `team run interrupted — ${interruptCauseClause(cause, detail)} while it was running`;
        const interruptedSeq = seq++;
        await this.persist(em, run.id, null, interruptedSeq, 'error', null, {
          message,
          interrupted: true,
          interruptCause: cause,
          ...(detail !== null ? { interruptDetail: detail } : {}),
        });
        await this.flagInterrupted(
          run.id,
          cause,
          interruptedSeq,
          message,
          lastActivity.get(run.id),
        );
        await this.closeOpenMemberWork(
          em,
          run.id,
          history,
          seq,
          {
            member: 'interrupted',
            call: `${CALLEE_INTERRUPTED_ERROR} — ${interruptCauseClause(cause, detail)} before the call finished`,
          },
          endedAt,
          true,
        );
        await this.setRunStatus(em, run.id, 'failed');
        reconciled += 1;
      }
      if (reconciled > 0) {
        this.logger.warn(
          `reconciled ${reconciled} orphaned team run(s) to failed on boot`,
        );
      }
      await this.closeStrayMembers(em);
    } catch (err) {
      // Best-effort cleanup — never block daemon boot.
      this.logger.error(
        `boot reconcile of orphaned team runs failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * The boot half of a team run a stop cut off: what it was doing is written
   * into `Run.restartContinuation` for the drain after listen — held for the
   * user's choice after a crash — and the run stays `running`. Each cut-off own turn and each call
   * whose callee was working is kept; the rows that opened them are closed
   * here, marked `continues` so the transcript reads no ending into them, and
   * the turn the drain opens is the only one shown working. A member whose
   * standing card waits on the user is left to its answer. A call already
   * continued once is continued again after a quit or a crash, which only the
   * user's own relaunch or choice continues; an update or a restart cutting it
   * off again fails it `CALLEE_FAILED[daemon_restart]`, naming its thread, so
   * no loop runs with nobody acting. Every call closed here
   * is told to its caller in the continuation (`failedCalls`). Answers the
   * next free seq, or null — nothing written — when nothing is left to continue, so the
   * run is closed as a stop nobody continues.
   */
  private async keepOpenForContinuation(
    em: EntityManager,
    run: Run,
    history: readonly Item[],
    from: number,
    {
      cause,
      held,
      owed,
      endedAt,
    }: {
      cause: InterruptCause;
      held: boolean;
      owed: RestartContinuation | null;
      /** The last sign of work on the run before the stop: where its open turns ended. */
      endedAt: Date | undefined;
    },
  ): Promise<number | null> {
    let seq = from;
    const carded = new Set(
      readMemberQuestions(run.pendingMemberQuestions ?? null).map(
        (entry) => entry.memberId,
      ),
    );
    const seed = readCallSeed(
      await this.kindRows.rowsOfView(run.id, CALL_RECORDS, 'fresh'),
    );
    const sessions = await this.callContextDao.sessionsByCall(run.id, em);
    const calls: RestartContinuationCall[] = [];
    const closing: {
      call: OpenCall;
      sessionId: string | null;
      again: boolean;
    }[] = [];
    const handOffs = await this.itemDao.callHandOffRows(run.id, undefined, em);
    for (const call of openCalls(history, handOffs)) {
      const record = seed.records.find((entry) => entry.callId === call.callId);
      const conversation = callConversation(seed.records, call.callId);
      const sessionId =
        sessions.get(call.callId)?.at(-1) ?? conversation?.sessionId ?? null;
      const again =
        record?.continuedAfterRestart === true && continuesUnattended(cause);
      if (
        call.callerMemberId !== null &&
        call.calleeMemberId !== null &&
        !again &&
        !carded.has(call.calleeMemberId)
      ) {
        calls.push({
          callId: call.callId,
          callerMemberId: call.callerMemberId,
          callerConversationId: call.callerConversationId,
          calleeMemberId: call.calleeMemberId,
          conversationId: conversation?.conversationId ?? call.callId,
          mode: call.mode ?? 'sync',
          sessionId,
          member: call.member,
        });
        continue;
      }
      closing.push({ call, sessionId, again });
    }
    const openTurns = openNodeTurns(history);
    const turns = new Set(
      openTurns
        .filter((turn) => turn.callId === null && !carded.has(turn.memberId))
        .map((turn) => turn.memberId),
    );
    const record = mergeRestartContinuations(owed, {
      cause,
      held,
      turns: [...turns].map((memberId) => ({ memberId })),
      calls,
      failedCalls: closing.flatMap(({ call, sessionId, again }) =>
        call.callerMemberId !== null && call.calleeMemberId !== null
          ? [
              {
                callId: call.callId,
                callerMemberId: call.callerMemberId,
                callerConversationId: call.callerConversationId,
                calleeMemberId: call.calleeMemberId,
                again,
                resumable: sessionId !== null,
              },
            ]
          : [],
      ),
      monitors: [],
      commands: [],
      owedReports: seed.records
        .filter(
          (call) =>
            (call.reports ?? []).length > 0 &&
            (call.callerConversationId ?? null) === null &&
            !carded.has(call.callerMemberId),
        )
        .map((call) => call.callerMemberId),
    });
    if (isEmptyContinuation(record)) {
      return null;
    }
    for (const { call, sessionId, again } of closing) {
      await this.persist(
        em,
        run.id,
        call.callerMemberId,
        seq++,
        'call_result',
        null,
        {
          callId: call.callId,
          callerNodeId: call.callerMemberId,
          ...(call.callerConversationId !== null
            ? { callerConversationId: call.callerConversationId }
            : {}),
          calleeNodeId: call.calleeMemberId,
          mode: call.mode,
          sessionId,
          ...(call.member !== null ? { member: call.member } : {}),
          status: 'error',
          error: again
            ? calleeFailedEnvelopeError(
                {
                  status: 'failed',
                  finalText: null,
                  error: `the daemon stopped again (${interruptCauseClause(cause)}) while this call was being continued after an earlier restart`,
                  failureClass: 'daemon_restart',
                  resetsAt: null,
                  sessionId,
                },
                call.callId,
              )
            : `${CALLEE_INTERRUPTED_ERROR} — ${interruptCauseClause(cause)} before the call finished`,
        },
      );
    }
    const keptCalls = new Set(calls.map((call) => call.callId));
    seq = await this.endOpenStretches(em, run.id, openTurns, seq, endedAt);
    for (const turn of openTurns) {
      const kept =
        turn.callId === null
          ? turns.has(turn.memberId)
          : keptCalls.has(turn.callId);
      await this.persist(
        em,
        run.id,
        turn.memberId,
        seq++,
        'status',
        null,
        {
          nodeId: turn.memberId,
          status: kept ? 'cancelled' : 'failed',
          ...(kept ? { continues: true } : {}),
          ...(kept && record.held ? { held: true } : {}),
          ...(turn.callId !== null ? { callId: turn.callId } : {}),
          ...DATED_BY_STOP,
        },
        endedAt,
      );
    }
    await this.measureClosedTurns(em, run.id, openTurns);
    for (const node of await this.nodeStateDao.listByRun(run.id, em)) {
      if (node.status === 'running') {
        await this.nodeStateDao.setStatus(
          run.id,
          node.memberId,
          { status: 'cancelled', endedAt: Date.now() },
          em,
        );
      }
    }
    await this.runDao.setRestartContinuation(
      run.id,
      restartContinuationColumn(record),
      em,
    );
    return seq;
  }

  /**
   * Settle the members of runs that already ended but still read as working:
   * a member left `running`, its turn's `running` row with no ending, a call
   * with no result. Only a lost write leaves that behind (the ending row or
   * status the database refused), and at boot nothing of the run can still be
   * live, so each is closed where the renderer reads it. The run keeps its own
   * status: it did end.
   */
  private async closeStrayMembers(em: EntityManager): Promise<void> {
    const listed = await this.runDao.listEndedTeamRuns(
      await this.nodeStateDao.runIdsWithRunningMembers(em),
      em,
    );
    // A run copied from another profile is left as it was copied.
    const runs = this.profiles ? await this.profiles.ownedOf(listed) : listed;
    for (const run of runs) {
      if (this.registry.has(run.id)) {
        continue;
      }
      const history = await this.itemDao.rowsOfKinds(
        run.id,
        [...OPEN_WORK_KINDS],
        undefined,
        em,
      );
      await this.closeOpenMemberWork(
        em,
        run.id,
        history,
        (await this.itemDao.maxSeq(run.id, em)) + 1,
        {
          member: 'its ending was not saved',
          call: 'CALLEE_FAILED: the call ended, but its result was not saved',
        },
        (await this.itemDao.latestItemAtPerRun([run.id], em)).get(run.id),
      );
    }
    if (runs.length > 0) {
      this.logger.warn(
        `settled the members of ${runs.length} ended team run(s) still shown as working`,
      );
    }
  }

  /**
   * End each stretch a callee was running by itself inside its call when the
   * daemon stopped, as a turn ends, at `endedAt`: so the stretch is measured up
   * to its last sign of work and the downtime is not. Answers the next free seq.
   */
  private async endOpenStretches(
    em: EntityManager,
    runId: string,
    turns: readonly OpenNodeTurn[],
    from: number,
    endedAt: Date | undefined,
  ): Promise<number> {
    let seq = from;
    for (const turn of turns) {
      if (!turn.stretchOpen) {
        continue;
      }
      await this.persist(
        em,
        runId,
        turn.memberId,
        seq++,
        'turn_complete',
        null,
        { usage: null, nodeId: turn.memberId, callId: turn.callId },
        endedAt,
      );
    }
    return seq;
  }

  /** Record the worked time of the turns a boot just closed; a failure is logged and closes them all the same. */
  private async measureClosedTurns(
    em: EntityManager,
    runId: string,
    turns: readonly OpenNodeTurn[],
  ): Promise<void> {
    for (const memberId of new Set(turns.map((turn) => turn.memberId))) {
      await this.wallWork
        .catchUpNode(runId, memberId, em)
        .catch((err: unknown) => {
          this.logger.warn(
            `wall work for team run ${runId} member ${memberId} not measured: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }
  }

  /**
   * Close what a run's rows leave open — each member turn with no ending, each
   * call with no result — and fail every member still `running`. The renderer
   * reads a member's liveness and a call block's status off the TRANSCRIPT
   * before node_state, so both are settled. Answers the next free seq.
   */
  private async closeOpenMemberWork(
    em: EntityManager,
    runId: string,
    history: readonly Item[],
    from: number,
    reason: { member: string; call: string },
    /** The last sign of work on the run — where an open stretch ended. */
    endedAt?: Date,
    /** Whether the stop cut the turns off, so they ended at `endedAt` too. */
    cutOff = false,
  ): Promise<number> {
    const openTurns = openNodeTurns(history);
    let seq = await this.endOpenStretches(em, runId, openTurns, from, endedAt);
    for (const turn of [...openTurns, ...turnsLeftForContinuation(history)]) {
      await this.persist(
        em,
        runId,
        turn.memberId,
        seq++,
        'status',
        null,
        {
          nodeId: turn.memberId,
          status: 'failed',
          ...(turn.callId !== null ? { callId: turn.callId } : {}),
          ...(cutOff ? DATED_BY_STOP : {}),
        },
        cutOff ? endedAt : undefined,
      );
    }
    await this.measureClosedTurns(em, runId, openTurns);
    for (const call of openCalls(history)) {
      await this.persist(
        em,
        runId,
        call.callerMemberId,
        seq++,
        'call_result',
        null,
        {
          callId: call.callId,
          callerNodeId: call.callerMemberId,
          calleeNodeId: call.calleeMemberId,
          mode: call.mode,
          status: 'error',
          error: reason.call,
        },
      );
    }
    for (const node of await this.nodeStateDao.listByRun(runId, em)) {
      if (node.status === 'running') {
        await this.nodeStateDao.setStatus(
          runId,
          node.memberId,
          { status: 'failed', endedAt: Date.now(), error: reason.member },
          em,
        );
      } else if (node.status === 'pending') {
        await this.nodeStateDao.setStatus(
          runId,
          node.memberId,
          { status: 'skipped', endedAt: Date.now() },
          em,
        );
      }
    }
    return seq;
  }

  /**
   * Everything a run start refuses a team for — the team rules, a mode this
   * build runs, and a model each CLI can run — asked without starting one, so
   * a team can be judged runnable before it is saved. Resolves to the copy a
   * run would execute, with the member settings its CLI cannot honour
   * stripped, and what was stripped. The setup-health gate (a CLI not
   * installed, a profile folder gone) is `startRun`'s own, not this one.
   */
  async assertRunnable(
    team: Team,
  ): Promise<{ team: Team; dropped: DroppedNodeSetting[] }> {
    assertValidTeam(team);
    const resolved = withResolvedNodeSettings(team, (kind) =>
      this.adapterFor(kind),
    );
    await this.validateTeamModels(resolved.team);
    return resolved;
  }

  /**
   * Refuse to start a run a red setup problem would stop anyway — the leading
   * member's CLI not installed, a profile folder gone, no trigger member —
   * naming each. Amber problems never refuse.
   */
  private async assertMembersReady(team: Team): Promise<void> {
    const problems = (await this.health?.blockingProblems(team)) ?? [];
    if (problems.length > 0) {
      throw new BadRequestException(
        'TEAM_NOT_READY',
        problems.map((problem) => problem.message).join(' '),
      );
    }
  }

  private async validateTeamModels(team: Team): Promise<void> {
    const onDemand = onDemandMemberIds(team);
    const models = new Map<
      string,
      { agent: AgentKind; model: string | null }
    >();
    for (const node of team.members) {
      if (onDemand.has(node.id)) {
        continue;
      }
      // Pools validate on each attempt, including a trigger-fed root: an
      // unavailable first member must not prevent trying its backup.
      if (node.pool?.length) {
        continue;
      }
      const model = node.model ?? null;
      models.set(JSON.stringify([node.agent, model]), {
        agent: node.agent,
        model,
      });
    }
    await Promise.all(
      [...models.values()].map(({ agent, model }) =>
        this.adapterFor(agent).validateModel(model),
      ),
    );
  }

  /**
   * The pass. Never throws — every failure becomes transcript + status.
   *
   * Resolve the cursor call capability, then run the pass. The probe await
   * lives HERE — off the run-start POST — so the first cursor-caller run on a
   * machine returns its run row instantly and only its execution waits out
   * the probe turn (~90s worst case). Cancel/shutdown during the await is
   * covered by the registry's claim→register intent window.
   */
  private drive(
    em: EntityManager,
    runId: string,
    team: Team,
    run: RunContext,
    dropped: DroppedNodeSetting[],
  ): void {
    let registered!: () => void;
    const starting = {
      ready: new Promise<void>((resolve) => {
        registered = resolve;
      }),
      stopped: false,
    };
    this.drivesStarting.set(runId, starting);
    void (async () => {
      let approvalSupport: ReadonlyMap<AgentKind, InstalledApprovalSupport>;
      try {
        // A member asking a probed mode waits on its CLI's probe: cached per
        // installed binary, so only the first such run on a machine pays the
        // probe turn.
        approvalSupport = await approvalSupportByKind(team, (kind) =>
          this.adapterFor(kind),
        );
      } catch {
        // Unknown is NOT a fail — every member runs with its requested mode and
        // any real CLI rejection surfaces loudly in the transcript.
        approvalSupport = new Map();
      }
      // A delete can have landed while those probes were awaiting, and it has
      // TWO shapes this walk must not survive:
      //   - one still in flight (cancelled, rows not yet gone) — `deleting`;
      //   - one that already finished — the run row is gone, and `deleting`
      //     has been cleared again, so only re-reading catches it.
      // The re-read is resolved FIRST and `deleting` consulted only after, so
      // a delete that starts during the read is still seen by the Set (the
      // chat turn's start applies the same order for the same reason).
      const runStillExists = (await this.runDao.getById(runId, em)) !== null;
      if (this.deleting.has(runId) || !runStillExists) {
        // Abandon the walk: no handle registered, no item written. The delete
        // owns this run's rows from here — writing any would orphan them.
        this.registry.release(runId);
        this.logger.warn(
          `team run ${runId} was deleted while starting — abandoning its walk`,
        );
        return;
      }
      this.driveResolved(em, runId, team, run, approvalSupport, dropped);
    })().finally(() => {
      if (this.drivesStarting.get(runId) === starting) {
        this.drivesStarting.delete(runId);
      }
      registered();
    });
  }

  private driveResolved(
    em: EntityManager,
    runId: string,
    team: Team,
    run: RunContext,
    approvalSupport: ReadonlyMap<AgentKind, InstalledApprovalSupport>,
    dropped: DroppedNodeSetting[],
  ): void {
    const {
      cwd: passCwd,
      seedPrompt,
      customInstructions,
      replyLanguage,
      projectInstructions,
      memoryIndex,
      knowledgeIndex,
      nativeMemoryOff,
      commitIdentity,
      commitTeam,
      taskInstructions,
      agentOptions,
    } = run;
    // Moves with the run when its folder is deleted mid-pass (`turnFolderOf`).
    let cwd = passCwd;
    const nodes = team.members;
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    // What a pass starts: the run's lead, and only it. Every other member runs
    // per CallBroker call — never in the settled denominator (an uncalled one
    // settles 'skipped' at run end).
    const passMembers = nodes.filter(
      (n) => n.id === run.lead && run.restart?.leadTurn !== false,
    );
    const passMemberIds = new Set(passMembers.map((n) => n.id));
    // A member that may lead keeps its call turns' session and readings apart
    // from its own conversation.
    const onDemand = onDemandMemberIds(team);
    const blocksOf = instructionBlocksByMember(team);
    // A mid-run change to an instruction part changes sessionKey; the stage rides each prompt.
    const stageMap = stageMapOf(team);
    this.stages?.register(runId, team);
    if (stageMap !== null) {
      void this.stages?.current(runId);
    }
    // Caller → every other member. Drives the broker's dispatch, each
    // caller's MCP endpoint grant, and its "May call" block. A member removed
    // from the run's team is never a callee again; the broker reads this map
    // live, so a change while the pass runs refills it in place.
    const departed = new Set(this.departedMembers.get(runId) ?? []);
    const calleesOf = callMapOf(
      team.members,
      departed,
      this.scopeOf(runId, run.lead),
    );
    // What its instructions name, which an agent joining must not change: that
    // would restart every member's kept process.
    const namedCallees = (memberId: string): readonly TeamMember[] => {
      const { joined } = this.scopeOf(runId, run.lead);
      return (calleesOf.get(memberId) ?? []).filter(
        (callee) => !joined.has(callee.id),
      );
    };

    // Told in every message instead: who joined a saved team while it ran.
    const joinedLineOf = (memberId: string): string | null => {
      const scope = this.scopeOf(runId, run.lead);
      return scope.kind === 'chat'
        ? null
        : joinedCalleesLine(
            (calleesOf.get(memberId) ?? []).filter((callee) =>
              scope.joined.has(callee.id),
            ),
          );
    };

    const settled = new Map<string, NodeOutcome>();
    const runningHandles = new Map<string, AgentTurnHandle>();
    // Callee sub-turns: cancel fans to these, but they never enter `settled`,
    // `runningHandles`, or the ProcessRegistry — they ride the aggregate
    // handle, and only `liveSubTurns` holds the run open for them. Keyed by
    // call id; the callee is what a message addressed to that call is filed
    // under, and the conversation is which of the callee's conversations the
    // turn speaks in — what a message meant for that conversation is handed to.
    const subTurns = new Map<
      string,
      {
        handle: AgentTurnHandle;
        callee: TeamMember;
        conversationId: string;
      }
    >();
    /**
     * Calls between two turns of a hold (`CallBroker.holdCall`), by call id:
     * held, or woken and not started yet. Neither has a sub-turn, so this is
     * what a message addressed to one is checked against — the member the callee
     * ran as — and where one arriving after the wake but before its turn
     * starts waits to be added to that turn's prompt. Whether the call is
     * still HELD is the broker's to say.
     */
    const waitingCalls = new Map<
      string,
      { node: TeamMember; messages: string[]; rows: Promise<UserRow>[] }
    >();
    /**
     * The member a callee CONVERSATION last ran as, keyed by its caller key —
     * the pool member's resolved settings for a pooled callee. What a question
     * about that conversation's own CLI (its tool-call deadline, whether a
     * message interrupts it) is answered against; the team's member names only
     * pool member 1.
     */
    const conversationNodes = new Map<string, TeamMember>();
    /**
     * What was said INTO each running call after it started — the caller's
     * `message_agent` and the user's own — so a call its pool hands to the next
     * member carries them, that member starting a conversation of its own.
     */
    const callMessages = new Map<string, string[]>();
    const noteCallMessage = (callId: string, text: string): void => {
      callMessages.set(callId, [...(callMessages.get(callId) ?? []), text]);
    };
    /**
     * `message_agent` messages handed to a callee's running turn, by the
     * delivery id they rode in with. A turn that reports one dropped
     * (`follow_up_dropped`) has the broker record it undelivered, so its
     * caller is told — a user message the same report names is a row instead.
     */
    const brokerDeliveries = new Map<
      string,
      { callId: string; text: string }
    >();
    /** A settled call's entries: nothing it was handed can be dropped now. */
    const forgetCallDeliveries = (callId: string): void => {
      for (const [deliveryId, delivery] of brokerDeliveries) {
        if (delivery.callId === callId) {
          brokerDeliveries.delete(deliveryId);
        }
      }
    };
    /**
     * Prompts handed to a WORKING conversation's turn — a broker tell
     * (`tellLiveNode`) or a wake that found the conversation working — by the
     * delivery id they rode in with. A turn that drops one
     * (`follow_up_dropped`) has its `redeliver` run once that turn has ended
     * (`endConversationTurn`); one the turn ended without dropping, it took.
     * Registered even with nothing to redeliver, so a dropped tell is never
     * read as the user's own message.
     */
    const promptDeliveries = new Map<
      string,
      { caller: string; redeliver?: () => void }
    >();
    /** Dropped prompts' redeliveries, by the conversation whose turn ends. */
    const droppedPrompts = new Map<string, (() => void)[]>();
    const redeliverWhenEnded = (
      caller: string,
      redeliver: () => void,
    ): void => {
      droppedPrompts.set(caller, [
        ...(droppedPrompts.get(caller) ?? []),
        redeliver,
      ]);
    };
    /**
     * A run follow-up's per-root delivery ids. One message reaches several
     * roots under ONE row, so nothing is said until every root has answered
     * for it — dropped it, or ended its turn having taken it. All dropped:
     * the row reads "not sent". Some: a note names each root that missed it.
     */
    interface SharedDelivery {
      /** The `deliveryId` on the message's own row. */
      rowDeliveryId: string;
      /** Roots it went to, live or started fresh with it. */
      roots: number;
      /** Roots that took it: started fresh with it, or ended without a drop. */
      took: number;
      dropped: { memberId: string; name: string }[];
    }
    const rootDeliveries = new Map<
      string,
      { delivery: SharedDelivery; memberId: string; name: string }
    >();
    /** Say what became of a shared delivery once every root has answered. */
    const settleSharedDelivery = async (
      delivery: SharedDelivery,
    ): Promise<string | null> => {
      if (delivery.took + delivery.dropped.length < delivery.roots) {
        return null;
      }
      if (delivery.took === 0) {
        return delivery.rowDeliveryId;
      }
      for (const missed of delivery.dropped) {
        await persistItem(missed.memberId, 'system', null, {
          message: `Not sent to ${missed.name} — its turn ended before it took the message. The other agents got it.`,
          severity: 'warning',
          caption: 'Not sent',
          nodeId: missed.memberId,
        });
      }
      return null;
    };
    /** A root's own turn ended: what it was handed and did not drop, it took. */
    const forgetRootDeliveries = async (memberId: string): Promise<void> => {
      for (const [deliveryId, rooted] of [...rootDeliveries]) {
        if (rooted.memberId !== memberId) {
          continue;
        }
        rootDeliveries.delete(deliveryId);
        rooted.delivery.took += 1;
        await settleSharedDelivery(rooted.delivery);
      }
    };
    /**
     * Calls a CALLER asked to stop (`cancel_agent`), by call id.
     *
     * A mark rather than only a `handle.cancel()`, because the commonest call
     * worth cancelling has no handle yet: it is queued under the run's
     * active-turn cap, which a fan-out keeps full. `launchCalleeTurn` reads
     * this at the points it already reads the run's own cancel, and the cancel
     * also takes the call out of the queue (`queuedStarts`), so such a call
     * settles `cancelled` at once without ever spawning a process.
     *
     * Bounded by the per-run turn cap and freed with the run's closure.
     */
    const cancelledCalls = new Set<string>();
    /** Calls whose stalled turn is being stopped to go on, and what they go on with. */
    const callResumes = new Map<
      string,
      { prompt: string; note: string; results?: WakeResults }
    >();
    // The run's lead — where the seed goes, and where a follow-up goes while
    // the run is live.
    const leadIds = new Set<string>(run.lead === null ? [] : [run.lead]);
    /** Members whose own turn is HELD for background sub-agents right now. */
    const heldOwnTurns = new Set<string>();
    // Every turn the pass started counts: a message sent while the pass is
    // still under way waits for it — only CALLS run on past an idle Manager.
    // Going idle during a cancel is recorded silently: an idle announce is
    // what drains the queue, and Stop must never be answered by sending the
    // next message.
    const markRootWorking = (
      memberId: string,
      on: boolean,
      monitorProgress = false,
      ending: LeadEnding = {},
    ): void => {
      this.setRootWorking(
        runId,
        memberId,
        on,
        on || !cancelRequested,
        !on && monitorProgress,
        ending,
      );
    };
    /**
     * Follow-up turns on agents whose own turn has ended, keyed by member — see
     * `continueNode`. Cancel fans to these as it does to callee sub-turns, and
     * they hold the run open the same way.
     */
    const continuationHandles = new Map<string, AgentTurnHandle>();
    // Validation awaits reserve a launch before a process handle exists.
    const startingPassMembers = new Set<string>();
    // A turn about to start, by member: `ready` ends with a running turn, a failure or a Stop.
    const startingTurns = new Map<
      string,
      {
        ready: Promise<void>;
        release: () => void;
        /** Settles once the turn waits for a terminal, which its start may outlast; a new one each time such a wait ends. */
        held: () => Promise<void>;
        hold: () => void;
        unhold: () => void;
      }
    >();
    const reserveStart = (memberId: string) => {
      const reserved = startingTurns.get(memberId);
      if (reserved) {
        return reserved;
      }
      let release!: () => void;
      const ready = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held = Promise.withResolvers<void>();
      const starting = {
        ready,
        release,
        held: () => held.promise,
        hold: () => held.resolve(),
        unhold: () => {
          held = Promise.withResolvers<void>();
        },
      };
      startingTurns.set(memberId, starting);
      return starting;
    };
    const endStart = (memberId: string): void => {
      const reserved = startingTurns.get(memberId);
      startingTurns.delete(memberId);
      reserved?.release();
    };
    for (const node of passMembers) {
      reserveStart(node.id);
    }
    /**
     * The automatic compactions running right now — reached by the run's
     * cancel like every other live turn. See `compactIfDue`.
     */
    const compactionHandles = new Set<AgentTurnHandle>();
    /**
     * The window each member's conversation last reported, in tokens — what the
     * CLI's OWN auto-compaction is given a share of (the turn's `autoCompact`).
     *
     * Per MEMBER rather than per conversation, and that is exact rather than
     * loose: what is stored is the MODEL's window, which is the same figure for
     * a member's own turn and for every call turn it serves, since they run
     * the same model. `nodeStateDao.rememberContext` is written per member for
     * the same reason. The token COUNT is the per-conversation half and is
     * deliberately not here — nothing in this map is a reading of how full
     * anything is.
     *
     * Seeded from the earlier passes' readings (`RunContext.nodeWindows`); a
     * member with none yet falls back to its model's measured window at the
     * turn (`PartialStreamService.knownWindow`).
     */
    const nodeWindows = new Map<string, number>(run.nodeWindows);
    /** Bumped when a member's model or window changes, so an older turn's reading is told apart. */
    const windowGenerations = new Map<string, number>();
    const rememberNodeWindow = (
      memberId: string,
      window: number | null,
    ): void => {
      if (window !== null && window > 0) {
        nodeWindows.set(memberId, window);
      }
    };
    /**
     * Nodes whose OWN conversation is being compacted. A follow-up is refused
     * while a member is here rather than delivered into the compaction.
     *
     * A WAKE needs no such guard: the member's turn is still retained while it
     * compacts, so the broker reads its caller as live and wakes nobody, and
     * the wake `drainCaller` issues at the settle is queued behind that settle.
     */
    const compactingNodes = new Set<string>();
    /** Leads whose last turn only compacted their conversation, so no news. */
    const compactedLeads = new Set<string>();
    /**
     * The CLI session each member's own turns reported in THIS pass, so a
     * follow-up can still resume the conversation after the registry has
     * reaped the kept process. Callee turns resume per call, not from here.
     */
    const nodeSessionIds = new Map<string, string>();
    const nodePoolMembers = new Map(run.nodePoolMembers);
    const nodePoolPins = new Set(run.nodePoolPins.keys());
    /**
     * Each member's session from an earlier pass, until its conversation moves
     * to another pool member — that session belongs to the account it left.
     */
    const resumeSessions = new Map(run.resumeSessions);
    /**
     * Pinned members whose conversation the user moved before any turn ran on
     * the new pool member: no session to resume there, so the next turn opens
     * with a transcript excerpt instead.
     */
    const nodePoolExcerpts = new Set(
      [...run.nodePoolPins]
        .filter(([id, moved]) => moved && !resumeSessions.has(id))
        .map(([id]) => id),
    );
    /**
     * Members moved to another CLI or profile for this run, each with where its
     * session lives, until its next own turn carries the session over or opens
     * a new one with a transcript excerpt.
     */
    const sessionMoves = new Map(run.sessionMoves ?? []);
    /**
     * Members whose own turn in this pass, or a follow-up of it, ended other
     * than completed, until a later follow-up of their own completes. A woken
     * run settles failed while any is left — see {@link settleReopenedIfIdle}.
     */
    const failedMembers = new Set<string>();
    /** This pass's `liveRuns` entry — removed only by the pass that set it. */
    let liveControl: LiveRunControl | null = null;
    /**
     * The calls each callee process has served since it was spawned — what its
     * closer closes the stranded work of. One conversation's process is
     * continued by several calls, and a delegate the first launched is still
     * running inside it after the second has taken the next turn.
     */
    const callsBySessionKey = new Map<string, Set<string>>();
    /**
     * The run's cap on callee turns working at once ({@link turnCap}), at
     * every call depth. Only a FRESH turn waits for room; see
     * `utils/turn-semaphore.ts` for why a blocked turn stops counting and a
     * resumed one or a wake never queues.
     */
    const activeTurns = createTurnSemaphore(this.turnCap());
    /** Each counted callee turn's slot, by the conversation it speaks in. */
    const turnSlots = new Map<string, TurnSlot>();
    /**
     * Conversations the broker reports BLOCKED (`RunCallCapability.turnBlocked`)
     * — kept so a slot taken while its conversation is blocked starts blocked.
     */
    const blockedConversations = new Set<string>();
    /** The way out of the queue for each call waiting to start, by call id. */
    const queuedStarts = new Map<string, AbortController>();
    /** The way out of its preparation for each callee turn being started, by call id. */
    const startingCalls = new Map<string, AbortController>();
    const holdTurnSlot = (caller: string, slot: TurnSlot): void => {
      turnSlots.set(caller, slot);
      if (blockedConversations.has(caller)) {
        slot.block();
      }
    };
    const dropTurnSlot = (caller: string, slot: TurnSlot): void => {
      slot.release();
      if (turnSlots.get(caller) === slot) {
        turnSlots.delete(caller);
      }
    };
    const noteTurnBlocked = (caller: string, blocked: boolean): void => {
      if (blocked) {
        blockedConversations.add(caller);
        turnSlots.get(caller)?.block();
      } else {
        blockedConversations.delete(caller);
        turnSlots.get(caller)?.unblock();
      }
    };
    /** The user's messages a turn that waited for a terminal opens with, by member, until its CLI is started. */
    const waitedOpenings = new Map<string, readonly UserOpening[]>();
    /** By call: see {@link HeldCall}. */
    const heldCalls = new Map<string, HeldCall>();
    /** Say that no agent got these, in the team's feed or in the call they were sent into. */
    const sayNotSent = (
      messages: readonly (UserRow | Promise<UserRow>)[],
      call: { callId: string; nodeId: string } | null = null,
    ): void => {
      if (messages.length === 0 || this.shuttingDown) {
        return;
      }
      enqueue(async () => {
        const written = (await Promise.allSettled(messages)).flatMap(
          (settled) => (settled.status === 'fulfilled' ? [settled.value] : []),
        );
        for (const { id } of written) {
          await this.itemDao.markUndelivered(runId, id);
        }
        const row = mapEventToItem({
          type: 'follow_up_dropped',
          deliveryIds: written.map(({ id, deliveryId }) => deliveryId ?? id),
        });
        if (row !== null && written.length > 0) {
          await persistItem(call?.nodeId ?? null, row.kind, row.role, {
            ...row.payload,
            ...call,
          });
        }
      });
    };
    /** The member's turn never started: a message it waited with was taken back by the Stop. */
    const dropWaitedOpening = (memberId: string): void => {
      this.terminals?.ended(runId, nodeSessionKey(runId, memberId));
      const said = waitedOpenings.get(memberId) ?? [];
      waitedOpenings.delete(memberId);
      if (cancelRequested) {
        sayNotSent(said);
      }
    };
    /** The call's turn has started: it takes what the user sent meanwhile. */
    const giveHeldMessages = (
      callId: string,
      callee: TeamMember,
      handle: AgentTurnHandle,
    ): void => {
      const held = heldCalls.get(callId);
      heldCalls.delete(callId);
      const refused: Promise<UserRow>[] = [];
      for (const message of held?.messages ?? []) {
        const { text, images, deliveryId } = message;
        if (
          handle.sendUserMessage({ text, images, deliveryId, fromUser: true })
        ) {
          noteCallMessage(callId, message.storedText);
        } else {
          refused.push(message.row);
        }
      }
      sayNotSent(refused, { callId, nodeId: callee.id });
    };
    /** The call is over and no turn of it took these. */
    const dropHeldMessages = (callId: string): void => {
      const held = heldCalls.get(callId);
      heldCalls.delete(callId);
      if (held !== undefined) {
        sayNotSent([...held.inPrompt, ...held.messages.map(({ row }) => row)], {
          callId,
          nodeId: held.calleeId,
        });
      }
    };
    let liveSubTurns = 0;
    const calleeTurnCounts = new Map<string, number>();
    // Live turns per member id — the approval sweep must wait for a member's LAST
    // turn (a member can hold its own turn and callee turns at once).
    const liveTurnsByNode = new Map<string, number>();
    const retainNodeTurn = (memberId: string): void => {
      liveTurnsByNode.set(memberId, (liveTurnsByNode.get(memberId) ?? 0) + 1);
    };
    const releaseNodeTurn = (memberId: string): boolean => {
      const next = (liveTurnsByNode.get(memberId) ?? 1) - 1;
      if (next <= 0) {
        liveTurnsByNode.delete(memberId);
        return true;
      }
      liveTurnsByNode.set(memberId, next);
      return false;
    };
    /**
     * Live turns per CONVERSATION (caller key, `utils/caller-key.ts`) — what
     * the broker's liveness question is answered from.
     *
     * Not the member count above, which counts a member's callee turns too:
     * by that count a member whose OWN conversation has ended reads as live
     * while any call to it runs, so a question or a result owed to that
     * conversation would neither reach it (nothing can be handed to a turn it
     * does not have) nor wake it — and a callee that is itself a caller would
     * be woken as the MEMBER, in a new process with none of the call's
     * context.
     */
    const liveConversations = new Map<string, number>();
    /**
     * The turn each conversation's CLI runs now, gone the moment it ends there:
     * one is live above for longer, its automatic compaction included.
     */
    const conversationTurns = new Map<string, AgentTurnHandle>();
    const cardsBeingKept = new Set<string>();
    const parkedLeadTurns = new Map<string, ParkedLeadTurn>();
    const retainConversation = (caller: string): void => {
      this.cacheKeepAlive?.stop(runId, caller);
      parkedLeadTurns.delete(caller);
      liveConversations.set(caller, (liveConversations.get(caller) ?? 0) + 1);
      if (callerConversationOf(caller) === null) {
        this.commandEndWakes?.turnStarted(memberWakeOwner(runId, caller));
      }
    };
    /**
     * One conversation's turn has ended: it is live no more, and what its
     * callees left it — a parked question, an uncollected result — is drained
     * to it now (`CallBroker.drainCaller`), each conversation on its own.
     */
    const endConversationTurn = (caller: string): void => {
      const next = (liveConversations.get(caller) ?? 1) - 1;
      if (next > 0) {
        liveConversations.set(caller, next);
        return;
      }
      liveConversations.delete(caller);
      if (callerConversationOf(caller) === null) {
        this.commandEndWakes?.turnEnded(memberWakeOwner(runId, caller));
      }
      // A message the turn never took reaches the conversation as its next
      // turn's prompt, not inside a wait of this one.
      this.callBroker.forgetUserMessage(runId, caller);
      this.callBroker.returnNamedFailures(runId, caller);
      this.callBroker.drainCaller(runId, caller);
      // What the turn was handed and did not drop, it took. What it dropped is
      // delivered again now — after the drain, so it joins any turn the drain
      // opened rather than racing it.
      for (const [deliveryId, prompted] of promptDeliveries) {
        if (prompted.caller === caller) {
          promptDeliveries.delete(deliveryId);
        }
      }
      const dropped = droppedPrompts.get(caller) ?? [];
      droppedPrompts.delete(caller);
      for (const redeliver of dropped) {
        redeliver();
      }
      this.notifyConversationTurnEnded(runId, caller);
      const parked = parkedLeadTurns.get(caller);
      parkedLeadTurns.delete(caller);
      if (
        parked !== undefined &&
        !liveConversations.has(caller) &&
        this.callBroker.owedACallOrMonitor(runId, caller)
      ) {
        this.cacheKeepAlive?.keepWarm({
          runId,
          conversation: caller,
          ...parked,
          owed: () =>
            !liveConversations.has(caller) &&
            this.callBroker.owedACallOrMonitor(runId, caller),
          onWarmed: (usage) =>
            this.recordPromptCacheWarmup(runId, caller, parked, usage),
        });
      }
    };
    let cancelRequested = false;
    /** Fires with {@link cancelRequested}, so a turn still being prepared stops waiting. */
    const stopSignal = new AbortController();
    /**
     * Whether the run's cancel came from somebody ASKING — a Stop, an archive,
     * a delete — rather than from the shutdown reap. Decided by the FIRST
     * cancel, which is the only one the aggregate handle acts on: a Stop
     * pressed a moment before quitting is still the user's, and the reap that
     * follows it changes nothing.
     */
    let stoppedByUser = false;
    /**
     * Whether this pass is ending because the DAEMON is going away rather than
     * because anyone stopped it — see {@link TeamExecutorService.shuttingDown}.
     * Read at the two places a run's own status is written from a walk, and
     * only for an ending other than `completed`: a pass whose every member
     * finished as the shutdown began completed, and says so.
     */
    const endedByShutdown = (status: RunStatus): boolean =>
      status !== 'completed' && leftForBoot();
    /**
     * Whether a turn ending now unfinished was ended by the shutdown rather
     * than by anyone: its ending is then left unwritten, member row and call
     * result alike, so the next boot finds the work open and may continue it.
     */
    const leftForBoot = (): boolean => this.shuttingDown && !stoppedByUser;
    /**
     * A turn cancelled to go on — by the shutdown ahead of an update or a
     * restart, or by a Resume press on its stalled call — keeps its row, which
     * carries its usage, marked so nothing reads it as a Stop.
     */
    const markedForContinuation = (
      event: AgentEvent,
      mapped: MappedItem | null,
      resumed = false,
    ): MappedItem | null =>
      mapped !== null &&
      event.type === 'turn_cancelled' &&
      (resumed || (leftForBoot() && this.shutdownContinues))
        ? { ...mapped, payload: { ...mapped.payload, continues: true } }
        : mapped;
    let runFinished = false;
    /**
     * Whether the run's current reopened stretch was started by output of
     * monitors still running alone — its settle is then a host turn's
     * (`hostTurn`), which posts no banner. Set only by the wake that reopens
     * the run; any other turn, wake or user message in the stretch clears it
     * for the rest of it.
     */
    let wokenOnlyByMonitors = false;
    let persistenceFailed = false;

    // One serialized write chain for the whole pass: persist-then-emit ordering
    // stays correct while N members stream at once. The seq itself comes from the
    // SHARED allocator rather than a counter of this pass's own, because this
    // pass is no longer the run's only writer: its agents' processes outlive
    // it, and what they do between passes is written by the sinks of the pass
    // that spawned them while a later pass may already be writing.
    let chain: Promise<void> = Promise.resolve();
    const enqueue = (work: () => Promise<void> | void): void => {
      chain = chain.then(work).catch((err: unknown) => {
        persistenceFailed = true;
        this.writeFailures?.note(runId, err);
        this.logger.error(
          `team run ${runId} event handling failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    };

    /** Resolves once every write queued so far has run. */
    const drained = (): Promise<void> =>
      new Promise<void>((resolve) => {
        enqueue(() => resolve());
      });

    const persistItem = async (
      memberId: string | null,
      kind: ItemKind,
      role: string | null,
      payload: unknown,
      id?: string,
    ): Promise<ItemWire> =>
      this.persist(
        em,
        runId,
        memberId,
        await this.seqs.reserve(runId),
        kind,
        role,
        payload,
        undefined,
        id,
      );

    /**
     * Add the wall time of this member's settled turns its CLI did not time
     * (`WallWorkService`). Run on this chain after the turn's
     * `turn_complete` row is written. Bookkeeping, so a failure is logged and
     * never fails the turn — the next catch-up (or the boot sweep) finds the
     * turn still above the member's mark.
     */
    const catchUpWallWork = (memberId: string): Promise<void> =>
      this.wallWork.catchUpNode(runId, memberId, em).catch((err: unknown) => {
        this.logger.warn(
          `wall work for team run ${runId} member ${memberId} not measured: ${err instanceof Error ? err.message : String(err)}`,
        );
      });

    /** How long cards held the run's CLI-timed turns (`HeldWorkService`), on the same terms. */
    const catchUpHeldWork = async (): Promise<void> => {
      await this.heldWork?.catchUpRun(runId, em).catch((err: unknown) => {
        this.logger.warn(
          `card-held time for team run ${runId} not measured: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    };

    /**
     * Drop one member's pending approvals NOW and hand back the work that
     * records each as `unanswerable`.
     *
     * Two halves because they belong at different moments: the sweep must be
     * synchronous at the settle point (a verdict must not slip into the gap),
     * while the rows are written on the serialized chain like every other
     * item. One helper for all FOUR settle paths in this method — a path that
     * swept without writing the rows would leave a card on screen with live
     * buttons that answer into nothing, which is precisely the reported bug.
     */
    const sweepApprovals = (memberId: string): (() => Promise<void>) => {
      const cards = this.conversationCards.get(nodeSessionKey(runId, memberId));
      const swept = this.approvals.sweepNode(
        runId,
        memberId,
        (cardId) => cards?.get(cardId)?.betweenTurns === true,
      );
      for (const { requestId } of swept) {
        cards?.delete(requestId);
      }
      return recordUnanswerable(memberId, swept);
    };

    /**
     * The row-writing half of a sweep, for cards already dropped from the
     * registry — shared by the member-wide sweep above and a single turn's own
     * retirement (`beginAgentTurn`'s `retireCards`).
     */
    const recordUnanswerable = (
      memberId: string,
      swept: ReturnType<ApprovalRegistry['sweepNode']>,
      cause?: UnanswerableWire['cause'],
    ): (() => Promise<void>) => {
      // Every settle path sweeps through here, so this one announce is what
      // takes the badge down for all four — a swept card is no longer
      // something the run waits on.
      if (swept.length > 0) {
        this.announceAwaiting(runId);
      }
      return async () => {
        for (const approval of swept) {
          await persistItem(memberId, 'unanswerable', null, {
            ...unanswerablePayload(approval, cause),
            nodeId: memberId,
          }).catch((err: unknown) => {
            this.logger.error(
              `team run ${runId} unanswerable item write failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          });
        }
      };
    };

    /**
     * State the ending of the work this run's transcript still declares out:
     * every delegate and — with `withShells` — every detached command, or only
     * what ONE session's process was running when `scope` names it.
     *
     * The process that owed each ending is gone or about to be: a delegate
     * lives inside the CLI process that launched it, and a detached command is
     * that process's own child. `ChatService`'s session-close hook cannot say
     * so for a team run: it keys by RUN and is handed this executor's
     * per-turn session key.
     *
     * Read from the transcript, so one fold answers both callers, and written
     * through `persistItem`, so the rows take this run's own seq.
     */
    const closeStrandedWork = async (
      scope: { callId: string } | { memberId: string } | null,
      withShells: boolean,
      /** The user's Stop is what ended the process. */
      stopped = false,
    ): Promise<void> => {
      const inScope = (unit: {
        memberId: string | null;
        callId: string | null;
      }): boolean =>
        scope === null ||
        ('callId' in scope
          ? unit.callId === scope.callId
          : unit.callId === null && unit.memberId === scope.memberId);
      const closes: {
        event: AgentEvent;
        owner: { memberId: string | null; callId: string | null };
      }[] = [];
      for (const delegate of strandedDelegates(
        await this.itemDao.subagentInfoRows(runId, em),
      )) {
        if (inScope(delegate)) {
          closes.push({
            event: stopped
              ? delegateCloseEvent(delegate.id, 'stopped')
              : processEndedCloseEvent(delegate.id),
            owner: delegate,
          });
        }
      }
      if (withShells) {
        for (const shell of strandedShells(
          await this.itemDao.shellRows(runId, em),
        )) {
          if (inScope(shell)) {
            closes.push({ event: shellCloseEvent(shell), owner: shell });
          }
        }
      }
      for (const { event, owner } of closes) {
        // The count comes down with the row that states the ending.
        this.backgroundWork.record(runId, event, owner.memberId);
        const mapped = mapEventToItem(event);
        if (mapped) {
          await persistItem(owner.memberId, mapped.kind, mapped.role, {
            ...mapped.payload,
            ...ownerFields(owner),
          });
        }
      }
    };

    let resolveAllDone!: () => void;
    /** The off-turn stretches holding this pass's run open — see {@link holdRunForStretch}. */
    const stretchHolds = new Set<() => void>();
    /**
     * The aggregate handle THIS pass registered last — what tells the pass's own
     * registry entry apart from a LATER pass's claim on the same run (see
     * {@link supersededByNextPass}).
     */
    let ownAggregate: AgentTurnHandle | null = null;
    /**
     * Register a fresh aggregate handle for this run — once at the start of the
     * pass, and again each time the run WAKES BACK UP for work its own agents
     * started (see {@link reopenRun}).
     *
     * A handle's `done` is fixed when the handle is built and the registry
     * drops an entry whose `done` has settled, so waking up needs a NEW one:
     * re-using the settled handle would leave the callee turn spawned
     * afterwards reachable by neither Stop nor shutdown — which is exactly the
     * objection `launchCalleeTurn` used to answer by refusing the call.
     *
     * {@link resolveAllDone} is re-assigned with it, so a finalizer that has
     * already run cannot settle the handle its own successor registered.
     */
    const registerAggregate = (): void => {
      const done = new Promise<void>((resolve) => {
        resolveAllDone = resolve;
      });
      const aggregateHandle: AgentTurnHandle = {
        done,
        cancel: () => {
          if (cancelRequested) {
            return;
          }
          cancelRequested = true;
          stoppedByUser = !this.shuttingDown;
          stopSignal.abort();
          for (const handle of runningHandles.values()) {
            handle.cancel();
          }
          for (const { handle } of subTurns.values()) {
            handle.cancel();
          }
          for (const queued of queuedStarts.values()) {
            queued.abort();
          }
          for (const handle of continuationHandles.values()) {
            handle.cancel();
          }
          for (const handle of compactionHandles) {
            handle.cancel();
          }
          if (stoppedByUser) {
            // After the turns' own cancels, which a close waits out, and ahead
            // of the releases below, so a stretch's words land before the
            // run's ending. A shutdown closes the processes itself.
            this.sessions.closeStoppedRun(runId);
          }
          // A call HELD for its callee's own calls runs no turn to cancel.
          this.callBroker.releaseHolds(runId);
          for (const release of [...stretchHolds]) {
            release();
          }
          // Nodes that never started settle as cancelled in the next pass.
          enqueue(() => schedule());
        },
        // Approvals route through the ApprovalRegistry per request, not the
        // aggregate — a run-level respond has no single target turn.
        respondApproval: () => false,
        // Same reason: a run fanning out over N members has no ONE conversation a
        // follow-up belongs to. A team's follow-up goes through
        // `sendMessage`, which hands it to the agents the trigger feeds.
        sendUserMessage: () => false,
        attributableDelegate: () => null,
        setApprovalMode: () => false,
      };
      ownAggregate = aggregateHandle;
      this.registry.register(runId, aggregateHandle);
    };
    registerAggregate();

    /**
     * Whether a LATER pass of this run holds it now — a follow-up message's walk
     * has claimed the registry (or already registered its own handle), so this
     * pass, and the call surface it registered, are about to be replaced.
     *
     * Only meaningful once this pass has finished: until then its own handle is
     * the registry entry and no follow-up can claim over it. A kept process can
     * still reach this pass's call surface in that window, and serving it there
     * was what put two passes on one run — the wake's `register` overwrote the
     * claim, so the follow-up's walk started too, its broker registration
     * replaced the call the wake had minted (`UNKNOWN_CALL` on collection), and
     * Stop reached only the newer handle, leaving the first callee running.
     */
    const supersededByNextPass = (): boolean =>
      runFinished &&
      this.registry.has(runId) &&
      this.registry.runningHandle(runId) !== ownAggregate;

    /**
     * Whether the pass's own bookkeeping failed, as it stood when the pass
     * rolled up. A woken run stays failed for it, but a write that fails
     * during a wake does not pin every later wake as well.
     */
    let passPersistenceFailed = false;
    /**
     * The status the run's last closing `team_<status>` row names, or null
     * while none has been written. A woken run writes a closing row of its own
     * only when it settles to a different status, so the feed never ends on
     * a stale one while a wake that changes nothing adds no row.
     */
    let closingRowStatus: RunStatus | null = null;
    /** The run is AWAKE again, for work its own agents started. */
    let reopened = false;
    /**
     * The pass's roll-up while it is being written, so a call arriving in that
     * window waits for it instead of racing it — see {@link reopenRun}.
     */
    let finalizing: Promise<void> | null = null;
    /**
     * A wake's settle while it writes the pass's status back — the twin of
     * {@link finalizing} for {@link settleReopenedIfIdle}, and null when none
     * is in flight.
     */
    let sleeping: Promise<void> | null = null;

    /**
     * Wake the run back up for a call one of its agents makes after the pass
     * has ended.
     *
     * A member's CLI process is KEPT between passes, so a Manager that set itself
     * a timer wakes on its own and dispatches to its team — into a run that had
     * already let go of everything needed to run one. That is why the call used
     * to be refused outright, and the refusal reached the agent as
     * `RUN_NOT_ACTIVE: this run is not accepting agent calls`: REPORTED after a
     * Manager woke on time with three briefs prepared and could not hand out a
     * single one, having spent hours getting them ready.
     *
     * So the refusal becomes a WAKE. The run's own PASS is deliberately
     * untouched — `runFinished` stays true — so a USER's follow-up still walks
     * a fresh pass from the trigger rather than being delivered into a walk
     * that is over, which is the one thing here that already worked.
     *
     * It answers `stopped` for a run that must not wake, and re-reads the row
     * to decide rather than trusting this closure: the call surface now
     * outlives the walk, and an archive stops the run through the registry
     * without this pass ever hearing of it. It answers `superseded` when a
     * follow-up message has claimed the run for its next pass meanwhile
     * ({@link supersededByNextPass}) — decided in the same synchronous stretch
     * as the registration, since the claim lands during the awaits above it.
     */
    const reopenRun = async (
      monitorProgress = false,
    ): Promise<'awake' | 'stopped' | 'superseded'> => {
      if (!monitorProgress) {
        wokenOnlyByMonitors = false;
      }
      // The roll-up writes this run's terminal status; waking ahead of it puts
      // `running` on the row and has it overwritten a moment later.
      await finalizing;
      // The same for a previous wake going back to sleep, which has already
      // said `reopened = false` and is writing the pass's status. Waking under
      // it registered a handle that settle then resolved as its own — dropping
      // the registry entry of a run with a callee still spawning, so Stop found
      // nothing, a delete waited on nothing and a follow-up could walk a second
      // pass beside it — and its status landed over this wake's `running`. A
      // loop, because the check below must see no settle in flight at the
      // moment it reads `reopened`, and another may have begun while this one
      // was awaited.
      while (sleeping !== null) {
        await sleeping;
      }
      if (cancelRequested || this.deleting.has(runId)) {
        return 'stopped';
      }
      if (reopened) {
        return 'awake';
      }
      const run = await this.runDao.getById(runId, em);
      if (!run || run.archivedAt !== null || run.status === 'cancelled') {
        return 'stopped';
      }
      // Asked again after the read: two calls waking the run at once both got
      // past the check above, and each registered a handle — the first of
      // which nothing would ever settle.
      if (reopened) {
        return 'awake';
      }
      if (cancelRequested || this.deleting.has(runId)) {
        return 'stopped';
      }
      // A follow-up's walk claimed the run during the awaits above. Registering
      // now would overwrite that claim — see `supersededByNextPass`.
      if (supersededByNextPass()) {
        return 'superseded';
      }
      reopened = true;
      wokenOnlyByMonitors = monitorProgress;
      registerAggregate();
      // A user's message reaches an AWAKE run through the same control a live
      // pass offers — the wake holds the run's claim, so the walk a settled run
      // takes instead would refuse every message RUN_BUSY for as long as the
      // woken work runs.
      if (liveControl !== null) {
        this.liveRuns.set(runId, liveControl);
      }
      await this.setRunStatus(em, runId, 'running');
      return 'awake';
    };

    /**
     * Put the run back once the work it woke for has drained — the other half
     * of {@link reopenRun}, and the only thing that settles the handle that one
     * registered.
     *
     * Reached through {@link finishRunIfSettled}, which every path already
     * calls after decrementing `liveSubTurns`; a second settle point of its own
     * would be one more place for a path to forget.
     */
    const settleReopenedIfIdle = async (quiet: boolean): Promise<void> => {
      if (!reopened || liveSubTurns > 0) {
        return;
      }
      reopened = false;
      // Back to a settled run, whose messages walk a fresh pass.
      if (liveControl !== null && this.liveRuns.get(runId) === liveControl) {
        this.liveRuns.delete(runId);
      }
      // THIS wake's handle, captured before the write — the rule
      // `finishRunIfSettled` follows for the pass's own. `reopenRun` now waits
      // for this settle, so nothing re-assigns `resolveAllDone` under it; the
      // capture is what keeps that true if a second path ever registers one.
      const settleWake = resolveAllDone;
      let slept!: () => void;
      sleeping = new Promise<void>((resolve) => {
        slept = resolve;
      });
      try {
        const status = cancelRequested
          ? 'cancelled'
          : passPersistenceFailed || failedMembers.size > 0
            ? 'failed'
            : 'completed';
        // A wake the shutdown ended leaves the `running` it wrote, on the
        // roll-up's own terms below.
        if (!endedByShutdown(status)) {
          // Without a closing row the open thread's working state is this
          // announce's to end; with one, the row ends it, as a pass's does.
          const closes = status !== closingRowStatus;
          await this.setRunStatus(em, runId, status, {
            ...(closes ? {} : { noTerminalItem: true }),
            ...(wokenOnlyByMonitors && this.stillMonitoring(runId)
              ? { hostTurn: true }
              : {}),
            ...(await this.endingWords(runId, status, quiet)),
          });
          if (closes) {
            await persistItem(null, 'turn_complete', null, {
              usage: null,
              stopReason: `team_${status}`,
            });
            closingRowStatus = status;
          }
          wokenOnlyByMonitors = false;
          if (status === 'completed' && !this.shuttingDown) {
            this.notifyRunSettledCompleted(runId);
          }
        }
      } finally {
        // The handle settles even if the write failed, as the pass's own does
        // — otherwise the registry entry outlives the work it stood for.
        settleWake();
        sleeping = null;
        slept();
      }
    };

    const finishRunIfSettled = async (
      monitorProgress = false,
      quiet = false,
    ): Promise<void> => {
      // Sub-turns stay OUT of the denominator, but a live one (a
      // fire-and-forget still streaming) holds the run open until it settles.
      const silent = quiet || compactedLeads.size > 0;
      if (runFinished) {
        // The PASS is over, so there is nothing here left to roll up — but the
        // run may have woken since for work its own agents started, and this is
        // the one point every path reaches after decrementing `liveSubTurns`.
        await settleReopenedIfIdle(silent);
        return;
      }
      if (settled.size !== passMembers.length || liveSubTurns > 0) {
        return;
      }
      runFinished = true;
      // Captured BEFORE the body: from here on a call can wake the run, and a
      // wake re-assigns `resolveAllDone` to the handle IT registered.
      const settlePass = resolveAllDone;
      let finalized!: () => void;
      // What {@link reopenRun} waits on. `runFinished` is already true, so a
      // call arriving now would otherwise race the roll-up below and have its
      // `running` overwritten by this pass's own terminal status.
      finalizing = new Promise<void>((resolve) => {
        finalized = resolve;
      });
      // EVERY final write is inside the try: the skipped-marking loop, the
      // status roll-up, and the run update must all sit under the finally, or
      // a SQLite failure in the skipped loop would leave runFinished true with
      // the aggregate handle never settling — the registry entry and call
      // token would leak and the run would wedge as `running` forever.
      try {
        // A call-only member no pass has called (still `pending`, since
        // `calleeTurnCounts` counts this pass only) settles 'skipped' so its
        // chip does not read as pending forever — in `node_state` alone, with
        // no transcript row: the agents panel says what became of every
        // member, and the transcript records what happened, which for an
        // uncalled member is nothing.
        for (const node of nodes) {
          if (
            passMemberIds.has(node.id) ||
            (calleeTurnCounts.get(node.id) ?? 0) > 0
          ) {
            continue;
          }
          const state = await this.nodeStateDao.getByRunNode(
            runId,
            node.id,
            em,
          );
          if (state !== null && state.status !== 'pending') {
            continue;
          }
          await this.nodeStateDao.setStatus(
            runId,
            node.id,
            { status: 'skipped', endedAt: Date.now() },
            em,
          );
        }
        // A delegate or detached command still out at the end of a pass is NOT
        // stranded: its process is kept (see the `finally`), so it is still
        // running and says its own ending when it has one. What dies with a
        // process is written when that process goes, by its closer.
        //
        // A user cancel rolls up cancelled; any other non-completed member (a
        // failure, or a CLI killed externally without cancel()) is a failure,
        // so the run must never read as success.
        for (const [memberId, outcome] of settled) {
          if (outcome !== 'completed') {
            failedMembers.add(memberId);
          }
        }
        const status = cancelRequested
          ? 'cancelled'
          : failedMembers.size > 0 || persistenceFailed
            ? 'failed'
            : 'completed';
        passPersistenceFailed = persistenceFailed;
        if (endedByShutdown(status)) {
          // Nobody stopped this run: the daemon is shutting down, and that is
          // what ended its turns. Neither the status nor the closing
          // `team_<status>` row is written — the run stays `running`, and
          // the next boot's reconcile closes it with the `interrupted` error a
          // SIGKILL leaves, which is what the task board reads it as.
          this.logger.log(
            `team run ${runId}: pass ended by the daemon shutting down — left running for the next boot to close as interrupted`,
          );
        } else {
          await this.setRunStatus(em, runId, status, {
            ...(monitorProgress &&
            status === 'completed' &&
            this.stillMonitoring(runId)
              ? { hostTurn: true }
              : {}),
            ...(await this.endingWords(runId, status, silent)),
          });
          await persistItem(null, 'turn_complete', null, {
            usage: null,
            stopReason: `team_${status}`,
          });
          closingRowStatus = status;
          if (status === 'completed' && !this.shuttingDown) {
            this.notifyRunSettledCompleted(runId);
          }
        }
      } catch (err) {
        persistenceFailed = true;
        passPersistenceFailed = true;
        this.writeFailures?.note(runId, err);
        this.logger.error(
          `team run ${runId} finalization failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        await this.setRunStatus(em, runId, 'failed').catch(
          (statusErr: unknown) => {
            this.logger.error(
              `team run ${runId} failure-status write failed: ${statusErr instanceof Error ? statusErr.message : String(statusErr)}`,
            );
          },
        );
        closingRowStatus = 'failed';
        await persistItem(null, 'error', null, {
          message: 'team finalization persistence failed',
        }).catch((itemErr: unknown) => {
          this.logger.error(
            `team run ${runId} terminal failure item write failed: ${itemErr instanceof Error ? itemErr.message : String(itemErr)}`,
          );
        });
      } finally {
        // First, so a follow-up arriving during the teardown below is walked
        // again from the trigger instead of being handed to a process that is
        // being closed.
        if (liveControl !== null && this.liveRuns.get(runId) === liveControl) {
          this.liveRuns.delete(runId);
        }
        // After the status: leads going idle under a run still `running` is
        // the Manager replying with calls out, which marks the thread unread.
        for (const memberId of leadIds) {
          markRootWorking(memberId, false, monitorProgress, quietly(silent));
        }
        // The aggregate handle MUST settle even if the final writes fail, or
        // the ProcessRegistry entry leaks and the run can never be re-driven.
        //
        // The agents' PROCESSES are deliberately left running, as a chat's are
        // between its turns: a reply ends a PASS, not the conversation, and what
        // an agent started in the background — a dev server the user is about
        // to open — lives inside its process. REPORTED as "This site can't be
        // reached" right after a Manager started `web` and `api` and handed over
        // the links: closing every session here killed both the moment its
        // reply settled. The next message reuses each kept process (same key);
        // the registry reaps one that goes unused, never while a detached
        // command is still running; and a delete or archive ends them all
        // (`AgentSessionRegistry.closeRun`). Their closers stay armed, so the
        // endings of what dies with a process are still written when it goes.
        //
        // The call surface OUTLIVES the pass, exactly as the processes above
        // do and for the same reason: a kept Manager wakes on its own when
        // work it backgrounded reports back, and dispatching to its team is
        // the whole of what it wakes up to do. It used to be dropped here, so
        // that call was answered `RUN_NOT_ACTIVE` and the team went unused.
        // `reopenRun` is what makes serving it safe; a later pass REPLACES the
        // registration, and the run's teardown drops it along with the caller
        // tokens — which were already kept for this reason, a kept process
        // presenting the token it spawned with.
        //
        // The live plane's per-member state ends with the pass, exactly as a
        // chat's ends with its turn. The remembered window survives (it
        // describes the model), so a re-run of the same team is scaled from
        // its first request.
        this.partials.clearRun(runId);
        // THIS pass's handle, captured before the body ran: a call that woke
        // the run meanwhile has registered a handle of its own, and settling
        // that one here would drop a registry entry whose callee is still
        // spawning.
        settlePass();
        finalized();
      }
    };

    /**
     * What the member's requested approval mode actually becomes, answered by
     * the CLI's own adapter: a mode the installed binary was PROVED to reject
     * degrades, an unprobed one rides through so a genuine rejection stays
     * loud, and a CLI with no permission channel at all lands on auto. The
     * degrade line is surfaced by persistTurnStart below, never silent.
     */
    // Settled once per run, per CLI: a member is judged only by its own CLI's
    // verdict, and a CLI no member asked a probed mode of reads as unprobed.
    const resolveApproval = (node: TeamMember): ApprovalResolution =>
      this.adapterFor(node.agent).resolveApprovalMode(
        node.approval,
        approvalSupport.get(node.agent) ?? { supported: {} },
      );

    /**
     * The member's "turn is starting" bookkeeping shared by the pass's own
     * launches and callee sub-turns: node_state → running, the status item, and the
     * approval-degrade note. A callee sub-turn passes its callId so the
     * renderer can attribute the status to ONE call even when two parallel
     * calls target the same member.
     *
     * It also ENDS an off-turn stretch the same conversation was still
     * carrying — the third of {@link restoreOffTurnNodeBadge}'s endings, and
     * the one that is reached on ACP at all. A continuation's own terminal
     * event never comes there (an agent speaking unprompted is answered by no
     * `session/prompt` reply), and the process is KEPT, so the close could be
     * half an hour away: a `thread:` continuation was handed the very process
     * still holding the badge, the stretch's `running` row was never answered,
     * and the renderer counted that callee as working for good. Measured on
     * run `20a2b92b`: QA's call-8 stretch took the badge at 23:41:50, call-9
     * continued the thread at 23:47:23, and an empty `QA · Forging…` block
     * stood at the end of the transcript long after call-9 completed. A turn
     * of ours starting on the process is proof the stretch is over.
     */
    const persistTurnStart = (
      node: TeamMember,
      sessionKey: string,
      callId: string | null = null,
      pool: {
        /** The settings holding the member's own conversation. */
        stamp: TeamMember;
        /** False for a launch the pool retries on its next member: the first launch already said so. */
        announce: boolean;
      } = { stamp: node, announce: true },
    ): void => {
      enqueue(async () => {
        await restoreOffTurnNodeBadge(sessionKey);
        await this.nodeStateDao.setStatus(
          runId,
          node.id,
          // agentKind and model stamp WHAT ran this turn — the terminal mirror
          // must resume against both even after the team YAML is edited.
          {
            status: 'running',
            startedAt: Date.now(),
            agentKind: pool.stamp.agent,
            model: pool.stamp.model ?? null,
          },
          em,
        );
        // A wake and a pool hand-on start turns of their own and say so too:
        // every reader takes a second `running` on an open stretch as that
        // same stretch.
        if (pool.announce) {
          await persistItem(node.id, 'status', null, {
            nodeId: node.id,
            status: 'running',
            ...(callId ? { callId } : {}),
          });
        }
        const degradeReason = resolveApproval(node).degradeReason;
        if (degradeReason !== null) {
          // A degrade the user cannot see reads as enforced permissions that
          // never were — so ANY mode the CLI could not honour says so here,
          // not just the one that looks dangerous.
          await persistItem(node.id, 'system', null, {
            message: degradeReason,
          });
        }
      });
    };

    /**
     * Keep the run open while a member works by itself between turns, as a
     * sub-turn does, waking a run whose pass has already settled: a member
     * still working is not a finished team, and its report may wake a caller.
     * Null when the run must not wake (stopped, archived, or claimed by the
     * next pass); otherwise what lets go, once.
     */
    const holdRunForStretch = async (): Promise<
      ((quiet?: boolean) => void) | null
    > => {
      if (cancelRequested) {
        return null;
      }
      liveSubTurns += 1;
      if (runFinished) {
        // Woken as a monitor wakes it: a stretch alone settles as a host turn,
        // and a wake its report starts makes the run's work real again.
        const woke = await reopenRun(true).catch(async (err: unknown) => {
          liveSubTurns -= 1;
          await finishRunIfSettled().catch(() => undefined);
          throw err;
        });
        if (woke !== 'awake') {
          liveSubTurns -= 1;
          await finishRunIfSettled();
          return null;
        }
      }
      let held = true;
      const release = (quiet = false): void => {
        if (!held) {
          return;
        }
        held = false;
        stretchHolds.delete(release);
        liveSubTurns -= 1;
        enqueue(() => finishRunIfSettled(false, quiet));
      };
      stretchHolds.add(release);
      return release;
    };

    /** Hold the run open for the stretch `sessionKey` just claimed, unless it has ended meanwhile. */
    this.stretchHolders.set(runId, holdRunForStretch);
    const holdForClaimedStretch = async (sessionKey: string): Promise<void> => {
      const claim = this.offTurnNodes.get(sessionKey);
      const release = await (
        this.stretchHolders.get(runId) ?? holdRunForStretch
      )();
      if (claim !== undefined && this.offTurnNodes.get(sessionKey) === claim) {
        claim.release = release;
      } else {
        release?.();
      }
    };

    /**
     * Say a member is working again, for an off-turn row that means it is.
     *
     * A team member's liveness is read off its `status` ROWS and nothing
     * else: the renderer counts `running` rows against terminal ones
     * (`computeAgentActivity`'s `activeTurns`) and draws its live row from that
     * count, so rows arriving with no `running` above them draw nothing —
     * whatever the RUN's own badge says, which is a different question and is
     * answered by `shellsOpen`. Writing this pair is therefore what makes the
     * stretch visible, and — just as much — what ENDS it, since the terminal
     * row is what takes the count back down.
     *
     * Once per stretch: the map is the CLAIM as well as the memory.
     */
    const takeOffTurnNodeBadge = async (
      sessionKey: string,
      memberId: string,
      callId: string | null,
    ): Promise<void> => {
      if (this.offTurnNodes.has(sessionKey)) {
        return;
      }
      // Inside a call still open the member is `running` already, and the
      // call's own ending is still owed: only the stretch is said.
      if (
        callId !== null &&
        this.callBroker.callOpenBetweenTurns(runId, callId)
      ) {
        this.offTurnNodes.set(sessionKey, {
          memberId,
          callId,
          restoreTo: null,
          release: null,
        });
        await holdForClaimedStretch(sessionKey);
        await persistItem(memberId, 'status', null, {
          nodeId: memberId,
          status: 'running',
          callId,
          offTurn: true,
        });
        this.callBroker.reviewCallsWaiting(runId);
        return;
      }
      const status = (await this.nodeStateDao.getByRunNode(runId, memberId, em))
        ?.status;
      // Only a member whose turn has ENDED has a badge to take — see
      // {@link NODE_OUTCOMES}. A member with no row at all is one this run never
      // started, and is not this stretch's to describe.
      if (status === undefined || !NODE_OUTCOMES.has(status)) {
        return;
      }
      this.offTurnNodes.set(sessionKey, {
        memberId,
        callId,
        restoreTo: status as NodeOutcome,
        release: null,
      });
      await holdForClaimedStretch(sessionKey);
      await this.nodeStateDao.setStatus(
        runId,
        memberId,
        { status: 'running' },
        em,
      );
      await persistItem(memberId, 'status', null, {
        nodeId: memberId,
        status: 'running',
        ...(callId ? { callId } : {}),
        // Not a turn starting: `teamClockFrom` ends a lost card only on that.
        offTurn: true,
      });
    };

    /**
     * Hand a member's badge back when its off-turn stretch ends.
     *
     * Two endings, and neither can stand in for the other: the continuation's
     * own terminal event, and the PROCESS closing — which is the one that owed
     * that event, so once it is gone nothing else could ever take the row down.
     * The chat side learned the same thing the same way
     * (`settleAfterSessionClosed`).
     */
    const restoreOffTurnNodeBadge = async (
      sessionKey: string,
      /** The stretch's own `turn_complete` was just written. */
      endedByRow = false,
    ): Promise<void> => {
      const held = this.offTurnNodes.get(sessionKey);
      if (held === undefined) {
        return;
      }
      this.offTurnNodes.delete(sessionKey);
      this.callBroker.reviewCallsWaiting(runId);
      try {
        await writeStretchEnding(held, endedByRow);
      } finally {
        const conversationId = callConversationOf(sessionKey);
        if (conversationId !== null) {
          this.callBroker.reviewHeldCallee(
            runId,
            callerKey(held.memberId, conversationId),
          );
        }
        held.release?.(
          endedByRow &&
            held.callId === null &&
            leadIds.has(held.memberId) &&
            (await this.threadAnswers?.endingOf(runId))?.quiet === true,
        );
      }
    };

    const writeStretchEnding = async (
      held: {
        memberId: string;
        callId: string | null;
        restoreTo: NodeOutcome | null;
      },
      endedByRow: boolean,
    ): Promise<void> => {
      if (held.restoreTo === null) {
        // A stretch with no `turn_complete` of its own (ACP late work, an
        // error, the process closing, a wake starting, the call ending) still
        // ends as a turn does, so every clock closes it and `wall_turns`
        // measures it; an ending status would close it unmeasured.
        if (!endedByRow) {
          await persistItem(held.memberId, 'turn_complete', null, {
            usage: null,
            nodeId: held.memberId,
            callId: held.callId,
          });
          await catchUpWallWork(held.memberId);
        }
        return;
      }
      await this.nodeStateDao.setStatus(
        runId,
        held.memberId,
        { status: held.restoreTo },
        em,
      );
      await persistItem(held.memberId, 'status', null, {
        nodeId: held.memberId,
        status: held.restoreTo,
        ...(held.callId ? { callId: held.callId } : {}),
      });
    };

    /** What a callee's event says of its silence before it becomes a row. */
    const noteCalleeSpeech = (callId: string, event: AgentEvent): void => {
      if (event.type === 'turn_held') {
        this.callBroker.noteCalleeTurnHeld(
          runId,
          callId,
          event.open,
          event.unit ?? 'agent',
        );
      } else if (SPEAKS_WITHOUT_A_ROW.has(event.type)) {
        this.callBroker.noteCalleeActivity(runId, callId);
      }
    };

    /** The tool calls and background delegates a callee has open, for its silence window. */
    const noteCalleeWork = (
      callId: string,
      node: TeamMember,
      event: AgentEvent,
    ): void => {
      // A tool call in flight holds the watchdog off until it answers: the
      // callee is waiting on its own work, however long that takes (a delegate
      // can run for many minutes and say nothing on the wire).
      if (event.type === 'tool_call') {
        this.callBroker.noteCalleeToolStarted(runId, callId, event.id, {
          label: openToolLabel(event.name, event.input, HOST_MCP_SERVER_NAME),
          delegate: this.adapterFor(node.agent)
            .getConfig()
            .subagents.launchToolNames.includes(event.name),
        });
      } else if (event.type === 'tool_result') {
        this.callBroker.noteCalleeToolFinished(runId, callId, event.id);
      } else if (
        event.type === 'subagent_info' &&
        (event.parentToolUseId === null || event.parentToolUseId === undefined)
      ) {
        // A BACKGROUND delegate is the same wait, outliving the tool call that
        // launched it — a cursor turn is held open for its delegates with
        // nothing on the wire until they end. Keyed apart from tool ids, since
        // a delegate's id IS its launching call's, which already answered.
        const unit = `delegate:${event.id}`;
        if (event.backgroundOpen === true) {
          this.callBroker.noteCalleeToolStarted(runId, callId, unit, {
            label: 'a background sub-agent',
            delegate: true,
          });
        } else if (
          event.backgroundOpen === false ||
          (event.backgroundOutcome !== null &&
            event.backgroundOutcome !== undefined)
        ) {
          this.callBroker.noteCalleeToolFinished(runId, callId, unit);
        }
      }
    };

    /** Close the process working by itself inside `callId`; false when none does. */
    const closeCallStretch = (
      callId: string,
      reason: string,
      cause?: SessionCloseCause,
    ): boolean => {
      const keys = [...this.offTurnNodes]
        .filter(
          ([key, stretch]) =>
            key.startsWith(runSessionKeyPrefix(runId)) &&
            stretch.callId === callId,
        )
        .map(([key]) => key);
      for (const key of keys) {
        this.sessions.close(key, reason, cause);
      }
      return keys.length > 0;
    };

    /** End `memberId`'s open stretch inside `callId` ahead of the call's own ending. */
    const endStretchInCall = async (
      memberId: string,
      callId: string | null,
    ): Promise<void> => {
      if (callId === null) {
        return;
      }
      const prefix = runSessionKeyPrefix(runId);
      for (const [key, held] of [...this.offTurnNodes]) {
        if (
          key.startsWith(prefix) &&
          held.restoreTo === null &&
          held.memberId === memberId &&
          held.callId === callId
        ) {
          await restoreOffTurnNodeBadge(key);
        }
      }
    };

    /**
     * Whether this agent kind may hold the call tools in THIS run — the shared
     * `callToolsAdmitted` rule, which the "May call" block also reads through
     * `holdsCallTools`, so a change there cannot silently miss a sibling gate.
     */
    const callCapable = (node: TeamMember): boolean =>
      callToolsAdmitted(this.adapterFor(node.agent).getConfig());

    /**
     * Nodes handed the MCP endpoint: EVERY call-capable agent, not callers
     * alone — otherwise a callee, and any member of an ordinary run, has none of
     * geniro's own tools at all, and an agent asked for a Geniro artifact
     * writes a real HTML page and opens it in a browser instead. What each
     * member is OFFERED on the endpoint is still decided per request: the call
     * tools need callees, the page tool the publisher below; the board tools
     * go to every holder, under the member's own approval mode.
     */
    const holdsEndpoint = (node: TeamMember): boolean => callCapable(node);

    /**
     * The member's MCP grant: every call-capable member gets the endpoint
     * (`holdsEndpoint`); what it is offered there depends on what it can use.
     * Null when the server has no bound port yet or the run's token is already
     * revoked.
     */
    const mcpEndpointFor = (
      node: TeamMember,
      /**
       * The callee conversation this turn speaks in, or null for the member's
       * own. It is the endpoint's last segment, and so the caller identity the
       * broker keys everything this process calls by (`utils/caller-key.ts`):
       * every conversation of a member is its own process, and a process can
       * only be told apart from its siblings by the address it was given.
       */
      conversationId: string | null = null,
    ): { url: string; token: string; serverName: string } | null => {
      if (!holdsEndpoint(node)) {
        return null;
      }
      const token = this.callTokens.get(runId, node.id);
      const port = this.runtime.port;
      if (token === null || port === null) {
        return null;
      }
      return {
        url: `http://127.0.0.1:${port}${hostEndpointPath(runId, node.id, conversationId)}`,
        token,
        serverName: HOST_MCP_SERVER_NAME,
      };
    };

    /**
     * Spawn one adapter turn for `node` and wire its event stream into the
     * transcript (session save, text/terminal capture, item persistence,
     * approval tracking). Shared by the pass's own launches and callee sub-turns — the
     * paths differ only in prompt source, handle registry, and settle
     * bookkeeping. `finish()` applies the synthetic-completion fallback (a
     * clean exit with no result line still completes) and is only meaningful
     * after `handle.done` AND the event chain drained — call it from an
     * enqueue()d continuation.
     */
    const beginAgentTurn = async (
      node: TeamMember,
      prompt: string,
      /**
       * A callee turn's identity: its call, the session it resumes when no
       * kept process holds the conversation, and the CONVERSATION it belongs
       * to — the call id its kept process is keyed by (see `sessionKey`).
       */
      callContext?: {
        callId: string;
        resumeSessionId?: string | null;
        conversationId: string;
        /** The callee pool member this turn runs as; absent without a pool. */
        poolMember?: number;
        /** The conversation's subfolder of the run's folder (`utils/call-folder.ts`). */
        folder?: string;
        /** What the call's own opening attempts carry after its brief — never a wake's. */
        opening?: CallOpeningContext;
        /** The line naming the calls already in this folder, for the opening attempts. */
        sharedFolder?: string;
        trustedFolder?: string;
        /** False once the call has used its wakes, so a completed turn cannot hold it. */
        mayHold?: boolean;
      },
      /**
       * What a member's OWN turn carries beyond its prompt: the session to resume
       * when no kept process holds the conversation, and the pictures a seed
       * or a follow-up came with. A callee's resume rides `callContext`.
       */
      extras: {
        resumeSessionId?: string | null;
        images?: TurnImage[];
        /** {@link AgentTurnInput.messageId} of the user's message it opens with. */
        messageId?: string;
        /** The user's messages it opens with, oldest first. */
        said?: readonly UserOpening[];
        /** {@link RestartPass.unsent}. */
        unsent?: string | null;
        poolMember?: number;
        compaction?: boolean;
        /** The user's own `/compact`, when `compaction` carries it out. */
        typed?: TypedCompaction;
        /** Written ahead of a carried compaction's summary row, once it has one. */
        compactionNotice?: string;
        trustedFolder?: string;
        /** Runs once the CLI showed it took the prompt. */
        onPromptTaken?: () => void;
        /** {@link AgentTurnInput.onPromptSent}. */
        onPromptSent?: () => void;
      } = {},
    ): Promise<{
      handle: AgentTurnHandle;
      finish: () => NodeTurnResult;
      /**
       * How the turn ended, known the moment its terminal event arrives —
       * {@link finish}'s outcome without waiting for the bookkeeping to drain.
       */
      endedAs: () => NodeOutcome;
      retireCards: () => () => Promise<void>;
    }> => {
      // A new turn's ending is news until it proves to be a compaction.
      compactedLeads.clear();
      const adapter = this.adapterFor(node.agent);
      const windowGeneration = windowGenerations.get(node.id) ?? 0;
      const windowOutdated = (): boolean =>
        (windowGenerations.get(node.id) ?? 0) !== windowGeneration;
      this.partials.resumeWindow(
        runId,
        partialOwnerKey(node.id, callContext?.callId ?? null),
      );
      const callStart =
        callContext === undefined
          ? undefined
          : startingCalls.get(callContext.callId);
      const startSignal =
        callStart === undefined
          ? stopSignal.signal
          : AbortSignal.any([stopSignal.signal, callStart.signal]);
      const untilStopped = <T>(work: Promise<T>): Promise<T> =>
        untilAborted(work, startSignal, STOPPED_BEFORE_LAUNCH);
      const assertNotStopped = (): void => {
        if (
          cancelRequested ||
          !this.registry.canStart(runId) ||
          (callContext !== undefined && cancelledCalls.has(callContext.callId))
        ) {
          throw new Error(STOPPED_BEFORE_LAUNCH);
        }
      };
      await untilStopped(adapter.validateModel(node.model));
      cwd = await this.turnFolderOf(runId, cwd);
      const turnCwd =
        callContext?.folder === undefined
          ? cwd
          : callTurnFolder(cwd, callContext.folder);
      // A member a pass starts owns a separate conversation. Its call
      // turns must never overwrite that conversation's session or context.
      // A call-only member keeps pool member 1's readings on its member row.
      const turnPoolMember = extras.poolMember ?? callContext?.poolMember;
      const otherPoolMember =
        callContext?.poolMember !== undefined && callContext.poolMember !== 1;
      const separateCallState =
        otherPoolMember ||
        (callContext !== undefined && !onDemand.has(node.id));
      // The member's own reading, which a separate call never takes: it runs
      // another conversation, on another pool member's model at times.
      const ownWindow = separateCallState
        ? null
        : (nodeWindows.get(node.id) ?? null);
      // Without one, its model's known window arms the turn — see
      // `firstTurnWindow`. Asked only of a member that
      // has a threshold, since resolving a model may probe the CLI, and ahead
      // of the stop check below so a Stop during the probe is still honoured.
      const firstWindow =
        node.autoCompactPercent && ownWindow === null
          ? await untilStopped(
              firstTurnWindow(
                adapter,
                this.partials,
                node.model ?? null,
                node.configDir ?? null,
                node.contextWindow ?? null,
              ),
            )
          : null;
      assertNotStopped();
      // One registry key per CONVERSATION — see the note at `startTurn` below.
      const sessionKey = callContext
        ? callSessionKey(runId, callContext.conversationId)
        : nodeSessionKey(runId, node.id);
      // WHO this turn is, to the call broker: the member, in this conversation.
      const caller = callerKey(node.id, callContext?.conversationId ?? null);
      const noteConversation = {
        memberId: callerNodeOf(caller),
        conversationId: callerConversationOf(caller),
      };
      const openNoteReads = new Map<string, boolean>();
      const forgetNotesNotSeen = (event: AgentEvent): void => {
        if (
          event.type === 'tool_call' &&
          isHostToolCall(HOST_MCP_SERVER_NAME, event.name, HOST_TEAM_NOTES_TOOL)
        ) {
          openNoteReads.set(event.id, event.parentToolUseId !== undefined);
          return;
        }
        if (event.type === 'tool_result') {
          const byDelegate = openNoteReads.get(event.id);
          if (byDelegate === undefined) {
            return;
          }
          openNoteReads.delete(event.id);
          if (byDelegate || event.isError) {
            this.teamNotes?.forgetShown(runId, noteConversation);
          }
          return;
        }
        if (
          event.type === 'context_compacted' &&
          event.phase === 'finished' &&
          event.parentToolUseId === undefined
        ) {
          this.teamNotes?.contextReset(runId, noteConversation);
        }
      };
      const forgetNoteReadsLeftOpen = (): void => {
        if (openNoteReads.size > 0) {
          openNoteReads.clear();
          this.teamNotes?.forgetShown(runId, noteConversation);
        }
      };
      const plainTurn =
        !extras.compaction &&
        adapter.geniroCommandFor(prompt) === null &&
        !isSlashCommand(prompt);
      const deliveryNotice = plainTurn
        ? this.callBroker.messageDeliveryNotice(runId, caller)
        : null;
      const stageLine =
        plainTurn && stageMap !== null ? await this.stageNoticeOf(runId) : null;
      const joinedLine = plainTurn ? joinedLineOf(node.id) : null;
      // A call's opening notes carry the sheet themselves.
      const notesSheet =
        plainTurn && !callContext?.opening
          ? await this.notesSheetOf(runId, node.id, caller, prompt)
          : null;
      let deliveryNoticeAcknowledged = false;
      const threadMessages =
        plainTurn && callContext === undefined && leadIds.has(node.id)
          ? ((await this.threadInbox?.takeForTurn(runId, this.em.fork())) ?? [])
          : [];
      const permissionReminder =
        plainTurn && callContext === undefined && leadIds.has(node.id)
          ? ((await this.threadInbox?.permissionReminder(
              runId,
              threadMessages,
            )) ?? null)
          : null;
      let threadMessagesTaken = false;
      let pullRequestNews =
        plainTurn && callContext === undefined && leadIds.has(node.id)
          ? ((await this.pullRequestNews?.takeForTurn(runId)) ?? null)
          : null;
      const pullRequestPrompt = pullRequestNews?.prompt ?? null;
      // An automatic carried compaction replaced this conversation: its summary
      // rides this turn, once, and the session it replaced is not resumed.
      const carried = this.carriedSummaries.get(sessionKey) ?? null;
      this.carriedSummaries.delete(sessionKey);
      /**
       * Put the summary back for a turn that never delivered it — a start that
       * threw, or a turn that ended before its CLI opened a session. Without
       * it the conversation would resume the replaced session with no summary,
       * and measure its pre-compaction size as the new baseline.
       */
      const restoreCarried = (): void => {
        if (carried !== null && !this.carriedSummaries.has(sessionKey)) {
          this.carriedSummaries.set(sessionKey, carried);
        }
      };
      const preparing = async <T>(work: Promise<T>): Promise<T> => {
        try {
          return await untilStopped(work);
        } catch (err) {
          restoreCarried();
          throw err;
        }
      };
      // The newest context reading this turn reported, for auto-compaction.
      let lastContextTokens: number | null = null;
      let lastWindowTokens: number | null = null;
      let firstContextTokens: number | null = null;
      let promptCacheTtlMs: number | null = null;
      const textChunks: string[] = [];
      let finalText: string | null = null;
      /**
       * How the turn ended, set as its terminal event ARRIVES rather than once
       * the event's bookkeeping drains — so a call learns it the moment the
       * turn is over (`endedAs`), and `finish` reads the same value.
       */
      let outcome: NodeOutcome | null = null;
      const endedAs = (): NodeOutcome =>
        outcome ?? (cancelRequested ? 'cancelled' : 'completed');
      /**
       * Tool calls not yet added to the member's total, counted here because no
       * CLI reports a total and the transcript a client loads is windowed.
       *
       * The `turn_complete` write zeroes it in the same breath: the durable
       * write ADDS, and `finish` adds whatever is left, so a count left
       * standing would be added twice.
       */
      let toolCalls = 0;
      // Never zeroed, unlike the counter above: whether the turn ACTED at all,
      // which decides if a failed pool member's call may be handed to the next.
      let madeToolCalls = false;
      // The turn's own CLI session — the broker's thread-resume handle.
      let capturedSessionId: string | null = null;
      /**
       * The last failure this turn's CLI reported, verbatim — the fact a CALLER
       * used to be denied (see `utils/callee-failure.ts`).
       *
       * The LAST rather than the first: a turn can report a recoverable error
       * and carry on, so what matters is whatever it said closest to ending.
       * Captured here, in the same closure `outcome` lives in, because the
       * `error` event is the only place the sentence exists — by `finish()` it
       * has already been written to the transcript and gone.
       */
      let lastError: string | null = null;
      let refusedFolder: UntrustedFolder | null = null;
      let startRefused = false;
      /**
       * The cards THIS turn raised that nobody has answered yet — what
       * `retireCards` closes when the turn ends. See there for why the
       * member-wide sweep is not enough. A member's own conversation keeps one
       * map across its turns ({@link conversationCards}).
       */
      const openCards: OpenCards =
        (callContext ? undefined : this.conversationCards.get(sessionKey)) ??
        new Map();
      if (callContext === undefined) {
        this.conversationCards.set(sessionKey, openCards);
      }
      /**
       * Take one of this turn's cards down: its blockers released, its
       * registry entry abandoned — the card handed back for its row, or null
       * when the registry no longer held it.
       */
      const releaseCard = (
        cardId: string,
        blockerId: string,
      ): ReturnType<ApprovalRegistry['abandon']> => {
        openCards.delete(cardId);
        if (callContext) {
          this.callBroker.noteCalleeUnblocked(runId, callContext.callId);
        }
        this.callBroker.noteCallerUnblocked(runId, caller, blockerId);
        return this.approvals.abandon(runId, cardId);
      };
      /** What a request's card draws beyond the request itself. */
      const requestCardFields = async (
        event: ApprovalRequestEvent,
        questions: unknown,
      ): Promise<Record<string, unknown>> => ({
        ...(await threadCardFields(
          this.runDao,
          this.em.fork(),
          HOST_MCP_SERVER_NAME,
          event.toolName,
          event.input,
        )),
        ...(await this.questionAttachments?.cardFields(runId, questions)),
      });
      /**
       * Hold a request's card open for the user's verdict, which `send` writes
       * to the CLI: the turn's handle in a turn, the process between turns.
       */
      const trackCard = (
        event: ApprovalRequestEvent,
        cardId: string,
        isQuestion: boolean,
        send: (
          allow: boolean,
          input?: unknown,
          option?: ApprovalOption,
        ) => boolean,
      ): void => {
        // A CALLEE parked on a card is waiting on a person, not wedged —
        // stand its silence window down until the verdict lands, the same
        // carve-out `spawn-cli.ts` makes for its own deadline. A CALLER
        // parked on one cannot answer its callees until the verdict lands
        // either, so the questions they park wait with it rather than
        // expiring against a caller that cannot see them.
        //
        // Any member, a callee included: one that is itself a caller
        // (Manager → Engineer → Researcher) is blocked by its cards on the
        // same terms. The BLOCKER is named by its session and request id —
        // not by the card id, which is fresh per card — so a request
        // re-offered to a later turn of the same process is one blocker
        // rather than two.
        const blockerId = `${sessionKey}#${event.id}`;
        if (callContext) {
          this.callBroker.noteCalleeBlocked(
            runId,
            callContext.callId,
            isQuestion ? 'question' : 'approval',
          );
        }
        this.callBroker.noteCallerBlocked(runId, caller, blockerId);
        openCards.set(cardId, {
          blockerId,
          betweenTurns: openCards.get(cardId)?.betweenTurns ?? false,
        });
        this.approvals.track({
          runId,
          memberId: node.id,
          requestId: cardId,
          toolName: event.toolName,
          input: event.input,
          // Already decided from this member's adapter — the registry never
          // re-derives it (`PendingApproval.question`).
          question: isQuestion,
          agentCall: true,
          respond: (allow, answer, pickedOptionId) => {
            openCards.delete(cardId);
            // A gateway grant is Geniro's to keep, not the CLI's.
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
            // The card is gone whatever the delivery outcome, so the
            // window restarts either way — a refused delivery leaves the
            // callee unblocked from this side's point of view.
            if (callContext) {
              this.callBroker.noteCalleeUnblocked(runId, callContext.callId);
            }
            this.callBroker.noteCallerUnblocked(runId, caller, blockerId);
            const { delivered, record } = deliverApprovalAnswer(
              adapter,
              event,
              allow,
              answer,
              // Arity-preserving: a one-time verdict sends no option.
              (input, option) =>
                option === undefined
                  ? send(allow, input)
                  : send(allow, input, option),
              optionId,
              this.userQuestions?.canAsk(runId, caller) === true
                ? 'geniro'
                : 'cli',
            );
            if (delivered) {
              enqueue(async () => {
                await persistItem(node.id, 'approval_verdict', null, {
                  id: cardId,
                  nodeId: node.id,
                  allow,
                  ...record,
                });
              });
            }
            // The registry dropped this entry before calling here, so the
            // reading is already the post-verdict one — whatever the
            // delivery outcome, the card is gone.
            this.announceAwaiting(runId);
            return delivered && drained();
          },
        });
        this.announceAwaiting(runId);
      };
      /** Take down the cards `which` names, and hand back the work that records them. */
      const closeCards = (
        which: (card: OpenCard) => boolean,
        cause?: UnanswerableWire['cause'],
      ): (() => Promise<void>) => {
        const closed: ReturnType<ApprovalRegistry['sweepNode']> = [];
        for (const [cardId, card] of [...openCards]) {
          const released = which(card)
            ? releaseCard(cardId, card.blockerId)
            : null;
          if (released !== null) {
            closed.push(released);
          }
        }
        return recordUnanswerable(node.id, closed, cause);
      };
      /** The CLI took request `protocolId` back, so nobody is left to deliver a verdict to. */
      const withdrawCard = (protocolId: string): Promise<void> => {
        const withdrawn = `${sessionKey}#${protocolId}`;
        return closeCards(
          (card) => card.blockerId === withdrawn,
          'withdrawn',
        )();
      };

      /**
       * geniro's own `ask_user_question`, offered to every member turn: a CLI
       * with a question tool of its own still needs it to put a published page
       * on the card. A CLI that will not hold the call open for a person is
       * answered at once and continued with the answer later.
       */
      const deferQuestions =
        adapter.getConfig().hostQuestionDeferredReason !== null;
      /** The question cards this turn has up, swept when it ends. */
      const standingQuestions = new StandingQuestions((requestId) => {
        void this.answerOutbox?.handedOver(runId, [requestId]);
        heldAnswers.get(requestId)?.();
      });
      /** What ends the wait on each answer given while no ask was on the line. */
      const heldAnswers = new Map<string, () => void>();
      /** What each of this turn's own cards asks, by card id, for a hand-over at its end. */
      const askedCards = new Map<
        string,
        { questions: HostQuestion[]; title: string | null }
      >();
      /**
       * A callee's question goes to its CALLER, as a claude callee's own
       * AskUserQuestion does: parked on its call and answered with
       * `answer_agent`.
       */
      let parkedAsk: { key: string; callId: string } | null = null;
      /** What the caller answered with no ask of the callee on the line, by card key. */
      const unheardAnswers = new Map<
        string,
        { question: string; answer: string }
      >();
      const askCaller = async (
        callId: string,
        questions: HostQuestion[],
        title: string | null,
        signal?: AbortSignal,
        artifacts: readonly string[] = [],
        reply: string | null = null,
      ): Promise<HostQuestionOutcome> => {
        const asked = adapterQuestionOf(
          hostCardQuestions(questions),
          [reply, title].filter((part) => part !== null).join('\n\n') || null,
        );
        const unparked: HostQuestionOutcome = {
          status: 'unavailable',
          reason:
            'the call you are answering has ended, or a question of yours in it is still waiting',
        };
        if (asked === null) {
          return unparked;
        }
        const payload = hostQuestionCardInput(title, questions);
        const pages = await this.questionPagesOf(runId, questions, artifacts);
        if (deferQuestions) {
          return this.callBroker.parkQuestion(runId, callId, {
            question: asked.text,
            options: asked.options,
            payload,
            pages,
            deferred: true,
          })
            ? { status: 'posted' }
            : unparked;
        }
        const key = StandingQuestions.keyFor(title, questions);
        let parkedCard: StandingHostQuestion | null = null;
        parkedAsk = { key, callId };
        return askThroughStanding(
          standingQuestions,
          key,
          signal,
          () =>
            Promise.resolve(
              this.callBroker.parkQuestion(runId, callId, {
                question: asked.text,
                options: asked.options,
                payload,
                pages,
                keepsTurn: true,
                deliver: (answer) => {
                  if (parkedCard === null || parkedCard.closed) {
                    return false;
                  }
                  const heard = standingQuestions.deliver(key, parkedCard, {
                    status: 'answered',
                    answer,
                  });
                  if (!heard) {
                    unheardAnswers.set(key, { question: asked.text, answer });
                  }
                  return true;
                },
                fail: () => {
                  if (parkedCard !== null) {
                    standingQuestions.deliver(key, parkedCard, {
                      status: 'unanswered',
                    });
                  }
                },
              })
                ? callId
                : unparked,
            ),
          (_requestId, card) => {
            parkedCard = card;
          },
        );
      };
      /** What the CLI's `ask_user_question` reaches in this turn. */
      const asker: HostQuestionAsker = (
        questions,
        title,
        signal,
        artifacts = [],
        origin,
        reply = null,
      ) =>
        callContext !== undefined
          ? askCaller(
              callContext.callId,
              questions,
              title,
              signal,
              artifacts,
              reply,
            )
          : deferQuestions
            ? this.askMemberDeferred(
                runId,
                node.id,
                questions,
                title,
                artifacts,
                origin,
                askingStopped,
                reply,
              )
            : askUser(questions, title, signal, artifacts, origin, reply);
      const askingStopped = (): boolean =>
        this.userQuestions?.stopped(asker) === true;
      /** Turn off the buttons of a card that was drawn and will not be tracked. */
      const closeUnraisedQuestion = async (
        cardId: string,
        toolName: string,
      ): Promise<void> => {
        await persistItem(node.id, 'unanswerable', null, {
          id: cardId,
          toolName,
          nodeId: node.id,
        });
      };
      /**
       * A member's own question, on a CLI that holds the call open: one card in
       * its flow, closed with the turn like every card this turn raises — unless
       * the turn completes with it unanswered ({@link handOverQuestions}).
       */
      const askUser = (
        questions: HostQuestion[],
        title: string | null,
        signal?: AbortSignal,
        artifacts: readonly string[] = [],
        origin?: RowOrigin,
        reply: string | null = null,
      ): Promise<HostQuestionOutcome> => {
        const key = StandingQuestions.keyFor(title, questions);
        const input = hostQuestionCardInput(title, questions);
        return askThroughStanding(
          standingQuestions,
          key,
          signal,
          async () => {
            const cardId = this.approvals.mintCardId(randomUUID(), sessionKey);
            try {
              const standing = await this.memberQuestionCards?.standing(
                runId,
                node.id,
                { title, questions },
              );
              if (standing) {
                return standing;
              }
              const attached = await this.questionAttachments?.cardFields(
                runId,
                hostCardQuestions(questions),
                artifacts,
              );
              const askedBack = await askedBackFields(
                this.itemDao,
                runId,
                node.id,
                questions,
                reply,
                node.name,
                em,
              );
              if (askingStopped()) {
                return ASKED_AFTER_STOP;
              }
              await persistItem(node.id, 'approval_request', null, {
                id: cardId,
                toolName: HOST_QUESTION_TOOL,
                input,
                questions: hostCardQuestions(questions),
                ...attached,
                ...askedBack,
                nodeId: node.id,
                ...originFields(origin),
              });
              // The turn's own sweep may already be over.
              if (askingStopped()) {
                await closeUnraisedQuestion(cardId, HOST_QUESTION_TOOL);
                return ASKED_AFTER_STOP;
              }
            } catch (err) {
              return {
                status: 'unavailable',
                reason: err instanceof Error ? err.message : String(err),
              };
            }
            return cardId;
          },
          (cardId, card) => {
            const blockerId = `${sessionKey}#${cardId}`;
            this.callBroker.noteCallerBlocked(runId, caller, blockerId);
            openCards.set(cardId, { blockerId, betweenTurns: false });
            askedCards.set(cardId, { questions, title });
            this.approvals.track({
              runId,
              memberId: node.id,
              requestId: cardId,
              toolName: HOST_QUESTION_TOOL,
              input,
              question: true,
              respond: (allow, answer) => {
                if (card.closed) {
                  return false;
                }
                openCards.delete(cardId);
                this.callBroker.noteCallerUnblocked(runId, caller, blockerId);
                const heard = standingQuestions.deliver(
                  key,
                  card,
                  hostQuestionOutcomeOf(allow, answer),
                );
                if (!heard && allow) {
                  void this.answerOutbox?.accept(
                    runId,
                    cardId,
                    deferredAnswerMessage(allow, answer),
                    node.id,
                  );
                }
                const handedOver = heard
                  ? undefined
                  : new Promise<void>((resolve) => {
                      heldAnswers.set(cardId, resolve);
                    });
                enqueue(async () => {
                  await persistItem(node.id, 'approval_verdict', null, {
                    id: cardId,
                    nodeId: node.id,
                    allow,
                    ...(allow && answer !== undefined ? { answer } : {}),
                  });
                });
                this.announceAwaiting(runId);
                return handedOver === undefined
                  ? drained()
                  : drained().then(() => handedOver);
              },
            });
            this.announceAwaiting(runId);
          },
        );
      };

      let ranOn: TurnAccount | null = null;
      const stampUsage =
        otherPoolMember ||
        extras.poolMember !== undefined ||
        (callContext !== undefined &&
          !onDemand.has(node.id) &&
          nodePoolMembers.has(node.id));
      // Stamped on every row that can carry this turn's spend, in the turn and
      // after it: which CLI and model that spend is filed under
      // (`turnMemberOf`), and on a member's own turn the CLI alone, which a
      // later move to another one must not change (`turnAgentKindOf`).
      const usageOwner = (kind: string): Record<string, unknown> => {
        if (!carriesUsage(kind)) {
          return {};
        }
        return {
          [TURN_ACCOUNT_KEY]: ranOn,
          ...(stampUsage
            ? {
                agentKind: node.agent,
                ...(node.model !== undefined ? { agentModel: node.model } : {}),
              }
            : { turnAgentKind: node.agent }),
        };
      };
      // A sub-agent can outweigh the turn in `usage.contextModel`, so the announced model is stamped.
      const turnStamp = (
        kind: string,
        callId: string | null,
      ): Record<string, string | number> => {
        if (callId === null || !carriesUsage(kind)) {
          return {};
        }
        const model = this.partials.announcedModel(
          runId,
          ownerKey,
          adapter.getConfig().kind,
          turnPoolMember ?? null,
        );
        return {
          ...(model !== null ? { turnModel: model } : {}),
          ...(turnPoolMember !== undefined ? { turnPoolMember } : {}),
        };
      };
      const saveSessionId = createSessionIdSaver(
        this.nodeStateDao,
        runId,
        node.id,
        null,
        em,
        separateCallState,
      );
      const rememberCallSession = (callId: string, sessionId: string): void => {
        enqueue(() =>
          this.callContextDao
            .rememberSession(runId, callId, node.id, sessionId, em)
            .catch(() => {}),
        );
      };
      /**
       * Every member's turn can raise a question — a callee's goes to its
       * caller, any other to the user's card — so every turn spawns in the
       * CLI's ask mode (stdin control protocol, stdin held open): headless
       * claude strips its question tool entirely under
       * --dangerously-skip-permissions (probe-verified on 2.1.202). The daemon
       * auto-approves the plain permission requests in onEvent below, so an
       * 'auto' member keeps today's unattended semantics. A CLI with no
       * question channel is never question-capable, so it keeps its requested
       * mode.
       */
      const questionCapable = adapter.getConfig().questionToolName !== null;
      const approval = resolveApproval(node).mode;
      const nodeWindow = ownWindow ?? firstWindow;
      // Asked of the adapter, never inferred from the agent kind — the team
      // twin of `ChatService`'s probe, and the answer is per INSTALLED binary
      // (an older claude rejects the flag on argv). Without it a member never
      // streams the `tool_compose` frames the card loader is drawn from, so a
      // team agent writing an artifact showed nothing until the card landed.
      const liveStream = await adapter
        .liveStreamSupport()
        .catch(() => NO_LIVE_STREAM);
      // Never the session a carried compaction replaced: resuming it would
      // hand the summary to the conversation it summarised.
      const resumeSessionId =
        carried !== null
          ? null
          : (callContext?.resumeSessionId ?? extras.resumeSessionId ?? null);
      // The member's instructions and character, the blocks addressed to it,
      // the answering-a-call note and "May call" block — built by the helper
      // the inspector's size readout measures with. Blocks are joined there
      // because the order of several blocks is the team's, which no adapter
      // could recover; the rest are peers ranked by `turnInstructionParts`.
      const geniroTools = this.geniroToolsMode?.mode ?? 'classic';
      const teamFields = memberInstructionFields(node, {
        blocks: blocksOf.get(node.id),
        callees: namedCallees(node.id),
        chat: this.scopeOf(runId, run.lead).kind === 'chat',
        leads: node.id === run.lead,
        answeringACall: callContext !== undefined,
        config: adapter.getConfig(),
        stageMap,
        geniroTools,
      });
      const mcpEndpoint = mcpEndpointFor(
        node,
        callContext?.conversationId ?? null,
      );
      const teamInstructions = joinTurnInstructionParts(
        adapter.turnInstructionParts(
          { ...teamFields, internalProbe: true },
          mcpEndpoint !== null,
        ),
      );
      const teamInstructionsHash = teamInstructionsHashOf(teamInstructions);
      const ranUnder = readConversationInstructions(
        (await this.runDao.getById(runId, this.em.fork()))
          ?.conversationInstructions ?? null,
      )[sessionKey];
      const connections = await preparing(
        this.runTeams.connectionSwitchesOf(runId, node),
      );
      const allowList = await preparing(
        mcpAllowListOf(
          {
            names: connections.mcpAllowed,
            agent: node.agent,
            configDir: node.configDir ?? null,
            cwd: turnCwd,
            mcp: adapter.getConfig().mcp,
            isOff: (name) =>
              this.mcpGateway?.isOffEverywhere(node.agent, name) ?? false,
          },
          this.agentMcp,
          (message) => this.logger.warn(message),
        ),
      );
      const mcpAllowed = allowList?.servers;
      if (allowList !== undefined && allowList.unreachable.length > 0) {
        await this.warnUnreachableConnectors(
          runId,
          node.id,
          turnPoolMember ?? null,
          allowList.unreachable,
          (message) =>
            persistItem(node.id, 'system', null, {
              message,
              severity: 'warning',
              ...(callContext ? { callId: callContext.callId } : {}),
            }),
        );
      }
      if (this.terminals !== undefined) {
        const said = extras.said ?? [];
        const heldCall = callContext && heldCalls.get(callContext.callId);
        await preparing(
          this.terminals.beforeTurn({
            runId,
            key: sessionKey,
            adapter,
            place:
              resumeSessionId === null
                ? null
                : {
                    sessionId: resumeSessionId,
                    configDir: node.configDir ?? null,
                    cwd: turnCwd,
                  },
            turn:
              extras.compaction ||
              (said.length === 0 && extras.messageId !== undefined)
                ? null
                : said.length > 0
                  ? {
                      openerSeq: null,
                      prompt: extras.unsent ?? null,
                      messageSeqs: said.map(({ seq }) => seq),
                    }
                  : {
                      openerSeq: null,
                      prompt,
                      messageSeqs:
                        heldCall?.messages.flatMap(({ seq }) => seq ?? []) ??
                        [],
                    },
            signal: startSignal,
            onWait: (waiting) => {
              const blockerId = `${sessionKey}#terminal`;
              if (waiting) {
                if (callContext) {
                  this.callBroker.noteCalleeBlocked(
                    runId,
                    callContext.callId,
                    'terminal',
                  );
                }
                this.callBroker.noteCallerBlocked(runId, caller, blockerId);
                if (callContext) {
                  if (!heldCalls.has(callContext.callId)) {
                    heldCalls.set(callContext.callId, {
                      calleeId: node.id,
                      sessionKey,
                      messages: [],
                      inPrompt: [],
                    });
                  }
                } else {
                  startingTurns.get(node.id)?.hold();
                  waitedOpenings.set(node.id, said);
                }
                void this.noteOnRun(runId, node.id, {
                  message: WAITS_FOR_TERMINAL,
                  severity: 'info',
                  waitsForTerminal: true,
                  ...(callContext ? { callId: callContext.callId } : {}),
                });
              } else {
                if (callContext) {
                  this.callBroker.noteCalleeUnblocked(
                    runId,
                    callContext.callId,
                  );
                }
                this.callBroker.noteCallerUnblocked(runId, caller, blockerId);
                if (!callContext) {
                  startingTurns.get(node.id)?.unhold();
                }
              }
              this.announceAwaiting(runId);
            },
          }),
        );
      }
      const codeAccount =
        (await preparing(
          Promise.resolve(this.codeAccounts?.startTurn(runId, caller)),
        )) ?? null;
      const accountWarning =
        this.codeAccounts?.warningFor(runId, codeAccount) ?? null;
      if (accountWarning !== null) {
        await this.noteOnRun(runId, node.id, accountWarning);
      }
      const port = this.runtime.port;
      const gateway =
        mcpEndpoint === null || port === null || this.mcpGateway === undefined
          ? null
          : await preparing(
              this.mcpGateway.forTurn({
                runId,
                memberId: node.id,
                projectId:
                  (await this.runDao.getById(runId, this.em.fork()))
                    ?.projectId ?? null,
                agent: node.agent,
                configDir: node.configDir ?? null,
                cwd: turnCwd,
                memberDisabled: connections.mcpRegistryDisabled ?? [],
                readOnly: false,
              }),
            );
      const gatewayNotes = gatewayNotesRow(gateway?.notes ?? []);
      if (gatewayNotes !== null) {
        await this.noteOnRun(runId, node.id, gatewayNotes);
      }
      const mcpGateway =
        gateway === null || mcpEndpoint === null || port === null
          ? []
          : gatewayTurnServers({
              port,
              hostEndpoint: hostEndpointPath(runId, node.id, null),
              token: mcpEndpoint.token,
              names: gateway.servers,
              toolsHidden: geniroTools === 'code',
              sameServers: gateway.sameServers,
            });
      const sameServers = gatewaySameServerPrompt(
        mcpGateway.length > 0 ? (gateway?.sameServers ?? []) : [],
        geniroTools === 'code',
      );
      const mcpDisabled = [
        ...new Set([
          ...(connections.mcpDisabled ?? []),
          ...(gateway?.cliOff ?? []),
        ]),
      ];
      let contextReadingAsked = false;
      const instructionsChanged =
        plainTurn &&
        resumeSessionId !== null &&
        ranUnder !== undefined &&
        ranUnder !== teamInstructionsHash &&
        adapter.getConfig().resumeKeepsInstructionsReason !== null;
      const openingContext = plainTurn ? (callContext?.opening ?? null) : null;
      let openingNotesShown = false;
      const markOpeningNotesShown = (): void => {
        if (notesSheet !== null || openingContext?.sheet === true) {
          this.teamNotes?.markSheetShown(runId, noteConversation);
        }
        if (openingContext !== null && openingContext.noteSeqs.length > 0) {
          this.teamNotes?.markShown(
            runId,
            noteConversation,
            openingContext.noteSeqs,
          );
        }
      };
      const trustedFolder = callContext?.trustedFolder ?? extras.trustedFolder;
      const notePromptRead = (): void => {
        this.terminals?.taken(runId, sessionKey);
        if (!extras.compaction) {
          this.callBroker.notePromptRead(runId, caller);
          extras.onPromptTaken?.();
        }
      };
      const input: AgentTurnInput = {
        onPromptTaken: notePromptRead,
        ...(extras.compaction ? {} : { onPromptSent: extras.onPromptSent }),
        // A slash command reads anything after it as its arguments.
        ...(!plainTurn && !extras.compaction && callContext?.sharedFolder
          ? { promptAside: callContext.sharedFolder }
          : {}),
        ...(liveStream.partials ? { streamPartials: true } : {}),
        ...(liveStream.reasoning ? { streamReasoning: true } : {}),
        prompt: withCarriedContext(
          carried,
          [
            instructionsChanged
              ? changedInstructionsNote(teamInstructions)
              : null,
            deliveryNotice?.prompt ?? null,
            prompt,
            plainTurn ? (callContext?.sharedFolder ?? null) : null,
            openingContext?.text ?? null,
            notesSheet,
            threadMessages.length === 0
              ? null
              : threadMessagesPrompt(threadMessages),
            permissionReminder,
            pullRequestPrompt,
            joinedLine,
            stageLine,
          ]
            .filter((part): part is string => part !== null)
            .join('\n\n'),
        ),
        ...(extras.images?.length ? { images: extras.images } : {}),
        ...(extras.messageId === undefined
          ? {}
          : { messageId: extras.messageId }),
        ...(trustedFolder !== undefined ? { trustedFolder } : {}),
        cwd: turnCwd,
        model: node.model ?? null,
        // Per MEMBER like the model, and already checked against this CLI's own
        // `listEfforts` at run start — a level it does not accept was dropped
        // there with a system item, so nothing unsupported reaches argv.
        effort: node.effort ?? null,
        // Per MEMBER too, and deliberately NOT pre-checked at run start the way
        // the effort is: the sizes belong to the model rather than to the CLI,
        // so there is no list here to check against — the turn's own driver
        // reports a size the model does not offer, against the live agent.
        contextWindow: node.contextWindow ?? null,
        modelParameters: node.modelParameters ?? null,
        // The member's threshold handed to the CLI ITSELF, so a turn that fills
        // the window compacts inside itself rather than running to the end and
        // being judged by `compactIfDue` when it is already too late. The same
        // percent both rules read, so the two can only ever agree.
        ...(node.autoCompactPercent
          ? {
              autoCompact: {
                percent: node.autoCompactPercent,
                windowTokens: nodeWindow,
              },
            }
          : {}),
        resumeSessionId,
        ...teamFields,
        // A PEER of the member's instructions rather than something joined
        // into them: the two are composed by `AgentAdapter.composeSystemPrompt`,
        // which ranks the member's instructions after this so a member
        // authored for one job still outranks a standing preference. Joining them here would put that ordering in
        // the executor and leave the chat path free to disagree about it.
        customInstructions,
        replyLanguage,
        projectInstructions,
        memoryIndex,
        knowledgeIndex,
        nativeMemoryOff,
        // A peer on the same terms; ranked right after the user's own text.
        taskInstructions,
        env:
          commitTeam === null && codeAccount === null
            ? undefined
            : {
                ...(commitTeam === null
                  ? {}
                  : this.commitAttribution?.envFor(
                      commitIdentity,
                      commitTeam,
                      node,
                    )),
                ...codeAccountEnv(codeAccount),
              },
        geniroTools,
        codeModeBridges: this.geniroToolsMode?.bridges,
        // This member's own CLI's slice, the user's current switches first (the
        // run's copy until Electron has pushed any); an option it does not carry
        // reads as that option's declared default, never as off.
        agentOptions: this.agentOptionsLive
          ? this.agentOptionsLive.forTurn(node.agent, agentOptions)
          : agentOptions[node.agent],
        // A questionCapable AUTO member spawns in ask mode when its CLI's
        // question channel COSTS that posture (the daemon auto-approves plain
        // permissions below, so unattended semantics survive).
        // ask/acceptEdits already carry the dialogue and spawn as themselves.
        // A CLI whose questions arrive out-of-band declares the cost as false
        // and keeps `auto` — forcing ask there would park every permission in
        // an unwatched team on a human verdict that never comes.
        approvalMode:
          questionCapable &&
          isUnattendedApproval(approval) &&
          adapter.getConfig().questionsCostAskPosture
            ? 'ask'
            : approval,
        mcpEndpoint,
        // Per MEMBER, not per run: two members pointed at different plugin
        // directories are meant to run with different tools. Already refused
        // at startRun if unusable.
        configDir: node.configDir ?? null,
        // The servers this member — or, on a call, the pool MEMBER it runs as,
        // since `node` is that member's resolved view — switched off. Every
        // turn of the member carries them: its own turn, a callee sub-turn, a
        // continuation and the member's own compaction turn all come through
        // here. Each CLI applies them in its own adapter.
        // …and the CLI's own copies of the servers moved into Geniro, while
        // Geniro's copy is ready (D13, D19).
        ...(mcpDisabled.length > 0 ? { mcpDisabled } : {}),
        ...(gateway?.accountConnectionsOff
          ? { accountConnectionsOff: true }
          : {}),
        ...(mcpGateway.length > 0 ? { mcpGateway } : {}),
        ...(callContext === undefined
          ? {}
          : { silenceDeadlineMs: CALLEE_TURN_SILENCE_MS }),
        ...(mcpAllowed !== undefined ? { mcpAllowed } : {}),
      };
      // This turn's compaction, until the row recording it is written — the
      // chat path's `compactions`, for a member's or a callee's own window.
      const compactions = new CompactionRows();
      const carriedRows =
        extras.compaction === true &&
        adapter.geniroCommandFor(AUTO_COMPACT_COMMAND)?.replacesSession === true
          ? new CarriedCompactionRows()
          : null;
      let compacted = false;
      let compactingAnnounced = false;
      const announceCompacting = (on: boolean): void => {
        if (compactingAnnounced === on) {
          return;
        }
        compactingAnnounced = on;
        this.bus.publishRunStatus({
          runId,
          status: null,
          activity: on ? COMPACTING_ACTIVITY : null,
        });
      };
      const onEvent = (event: AgentEvent): void => {
        const promptTaken = showsPromptTaken(event);
        if (promptTaken && callContext !== undefined && !extras.compaction) {
          this.callBroker.confirmWakingMessages(runId, callContext.callId);
        }
        // A kept process may still be ending work of its own as this turn
        // opens: neither its words, on a CLI that says itself when it took the
        // prompt, nor that work's ending is proof this prompt was read.
        if (
          event.type === 'turn_complete'
            ? event.answeredByContinuation !== true
            : promptTaken && !adapter.getConfig().followUp.consumptionReported
        ) {
          notePromptRead();
        }
        // Writing its reply: no longer in the gap between two waits.
        if (
          event.parentToolUseId === undefined &&
          (event.type === 'text' || event.type === 'text_delta')
        ) {
          this.callBroker.noteOwnerReplying(runId, caller);
        }
        if (callContext !== undefined) {
          noteCalleeSpeech(callContext.callId, event);
        }
        const arrived = terminalStatus(event);
        const ended =
          arrived === 'completed' ||
          arrived === 'failed' ||
          arrived === 'cancelled';
        if (ended) {
          outcome = arrived;
        }
        // A lead whose turn is HELD has finished its reply and
        // waits only on its background sub-agents; a message delivered into it
        // ends the hold, so it stops counting in `rootsWorking` until the hold
        // ends. A hold can also end with no `open: 0` (the silence deadline, an
        // idle with units unreported), so the terminal counts it again: the
        // compaction that may follow is work, and the walk's own idle mark is
        // what announces the end. Only the agents a message goes to, and not
        // their compaction turns: a compacting agent refuses messages.
        if (callContext === undefined && !extras.compaction) {
          if (event.type === 'turn_held' && event.open > 0) {
            heldOwnTurns.add(node.id);
          } else if (event.type === 'turn_held' || ended) {
            heldOwnTurns.delete(node.id);
          }
          if (leadIds.has(node.id)) {
            if (event.type === 'turn_held') {
              this.setRootHeld(runId, node.id, event.open > 0);
              markRootWorking(node.id, event.open === 0);
            } else if (ended) {
              this.setRootHeld(runId, node.id, false);
              markRootWorking(node.id, true);
            }
          }
        }
        enqueue(async () => {
          if (ended) {
            announceCompacting(false);
          }
          if (ended && callContext === undefined) {
            // On the chain, so a drop this turn reported ahead of its terminal
            // has been matched first. A call sub-turn of the same member holds
            // none of them.
            await forgetRootDeliveries(node.id);
          }
          // Whether THIS event's approval request is the agent asking something
          // — set by the routing branch below and read by the registry track
          // further down. Per-event, declared here because the two blocks that
          // need it are siblings; false for every non-request event, which
          // never reaches either.
          let isQuestion = false;
          // The id this request's CARD goes by — its transcript row, its
          // registry entry and the verdict that comes back — minted once here
          // and scoped to this turn's process. `event.id` is unique only
          // within that process (cursor numbers `n:0`, `n:1`, … per
          // connection), so two cursor members, or two calls to one cursor
          // callee, both parked `n:1` and a verdict for one answered the other
          // (`ApprovalRegistry.mintCardId`). The CLI is still answered under
          // `event.id`, which the closures below keep.
          const cardId =
            event.type === 'approval_request'
              ? this.approvals.mintCardId(event.id, sessionKey)
              : null;
          if (event.type === 'follow_up_taken') {
            // A wait started from here on has nothing to make way for.
            this.callBroker.forgetUserMessage(runId, caller);
            const rooted = rootDeliveries.get(event.deliveryId);
            const read = mapEventToItem(
              rooted === undefined
                ? event
                : { ...event, deliveryId: rooted.delivery.rowDeliveryId },
            );
            if (read !== null) {
              await persistItem(
                rooted === undefined ? node.id : null,
                read.kind,
                read.role,
                {
                  ...read.payload,
                  ...(callContext ? { callId: callContext.callId } : {}),
                },
              );
            }
            return;
          }
          if (event.type === 'approval_withdrawn') {
            await withdrawCard(event.id);
            return;
          }
          if (event.type === 'follow_up_dropped') {
            // Each marker is written where the row it names lives: a run
            // follow-up's at run level — under the root that answered last it
            // opened an empty member block, since the row draws itself on the
            // message — and a message into this turn's call in that call.
            const runDeliveries: string[] = [];
            const userDeliveries: string[] = [];
            for (const deliveryId of event.deliveryIds) {
              const prompted = promptDeliveries.get(deliveryId);
              const brokered = brokerDeliveries.get(deliveryId);
              const rooted = rootDeliveries.get(deliveryId);
              if (prompted !== undefined) {
                promptDeliveries.delete(deliveryId);
                if (prompted.redeliver !== undefined) {
                  redeliverWhenEnded(prompted.caller, prompted.redeliver);
                }
              } else if (brokered !== undefined) {
                brokerDeliveries.delete(deliveryId);
                this.callBroker.markMessageDropped(
                  runId,
                  brokered.callId,
                  brokered.text,
                  deliveryId,
                );
              } else if (rooted !== undefined) {
                rootDeliveries.delete(deliveryId);
                rooted.delivery.dropped.push({
                  memberId: rooted.memberId,
                  name: rooted.name,
                });
                const rowId = await settleSharedDelivery(rooted.delivery);
                if (rowId !== null) {
                  runDeliveries.push(rowId);
                }
              } else {
                userDeliveries.push(deliveryId);
              }
            }
            const runMarker =
              runDeliveries.length === 0
                ? null
                : mapEventToItem({ ...event, deliveryIds: runDeliveries });
            if (runMarker) {
              await persistItem(
                null,
                runMarker.kind,
                runMarker.role,
                runMarker.payload,
              );
            }
            const mapped =
              userDeliveries.length === 0
                ? null
                : mapEventToItem({ ...event, deliveryIds: userDeliveries });
            if (mapped) {
              await persistItem(node.id, mapped.kind, mapped.role, {
                ...mapped.payload,
                nodeId: node.id,
                ...(callContext ? { callId: callContext.callId } : {}),
              });
            }
            return;
          }
          if (event.type === 'session_assigned') {
            // Recorded before the CLI's own `session` so a call cut off while
            // its CLI starts is continued in this session; nothing in memory
            // takes it, since the CLI may never write it.
            if (callContext) {
              await saveSessionId(event.sessionId);
              rememberCallSession(callContext.callId, event.sessionId);
            }
            return;
          }
          if (event.type === 'session') {
            capturedSessionId = event.sessionId;
            if (!callContext) {
              nodeSessionIds.set(node.id, event.sessionId);
            }
            this.terminals?.opened(sessionKey, {
              runId,
              adapter,
              place: {
                sessionId: event.sessionId,
                configDir: node.configDir ?? null,
                cwd: turnCwd,
              },
              agent: node.name ?? node.id,
            });
            this.teamNotes?.sessionOpened(
              runId,
              noteConversation,
              event.sessionId,
            );
            // A new session id forgets what the conversation was shown, the
            // notes this turn's own message carried included.
            if (openingNotesShown) {
              markOpeningNotesShown();
            }
            if (resumeSessionId === null && !contextReadingAsked) {
              contextReadingAsked = true;
              void this.contextRecorder?.record({
                adapter,
                live: turnSession ?? this.sessions.peek(sessionKey),
                runId,
                memberId: node.id,
                poolMember: turnPoolMember ?? null,
                sessionId: event.sessionId,
                agent: node.agent,
                model: node.model ?? null,
                configDir: node.configDir ?? null,
              });
            }
            await saveSessionId(event.sessionId);
            if (callContext) {
              rememberCallSession(callContext.callId, event.sessionId);
            }
            return;
          }
          // Session creation alone does not mean the CLI took its prompt.
          if (
            (openingContext !== null || notesSheet !== null) &&
            !openingNotesShown &&
            promptTaken
          ) {
            openingNotesShown = true;
            markOpeningNotesShown();
          }
          if (
            deliveryNotice !== null &&
            !deliveryNoticeAcknowledged &&
            promptTaken
          ) {
            deliveryNoticeAcknowledged = true;
            this.callBroker.acknowledgeMessageDeliveryNotice(
              runId,
              caller,
              deliveryNotice,
            );
          }
          if (
            threadMessages.length > 0 &&
            !threadMessagesTaken &&
            promptTaken
          ) {
            threadMessagesTaken = true;
            await this.threadInbox?.markDelivered(
              runId,
              threadMessages.map((message) => message.id),
            );
            await persistItem(
              null,
              'system',
              null,
              threadMessagesRow(threadMessages),
            );
          }
          if (pullRequestNews !== null && promptTaken) {
            const news = pullRequestNews;
            pullRequestNews = null;
            await persistItem(null, 'system', null, news.row);
            await this.pullRequestNews?.markTold(runId, news);
          }
          if (event.type === 'slash_commands') {
            // The CLI's own invokable set for this run's cwd — feeds the
            // composer's `/` autocomplete, never the transcript.
            // Keyed by the MEMBER's config directory for the reason the MCP
            // harvest below takes it: a CLI answers for the plugins installed
            // in the profile it is running under.
            this.skillHarvest.record(
              node.agent,
              turnCwd,
              node.configDir ?? null,
              event.commands,
            );
            return;
          }
          if (event.type === 'mcp_servers') {
            // What this member actually loaded — feeds the MCP panel so it need
            // not re-dial every server to answer, never the transcript. Keyed
            // by the MEMBER's config directory, because a plugin ships its own
            // servers: two members on one CLI pointed at different ones load
            // genuinely different sets, and filing both under the folder alone
            // would serve each the other's answer.
            // An allow-listed turn reports only its list, not the folder's servers.
            if (mcpAllowed === undefined) {
              this.mcpHarvest.record(
                node.agent,
                turnCwd,
                node.configDir ?? null,
                event.servers,
              );
            }
            this.noteMcpMismatch(
              runId,
              node.id,
              callContext?.callId ?? null,
              node.agent,
              turnCwd,
              node.configDir ?? null,
              event.servers,
              { allowListed: mcpAllowed !== undefined, disabled: mcpDisabled },
            );
            return;
          }
          // The member's words and reasoning as they are written, each turn
          // and call under its own key — the team twin of `ChatService`'s
          // arms. Ephemeral: the durable row retires the tail below, and a
          // delegate's stream never reaches the member's tail.
          if (isLiveWordsEvent(event)) {
            if (
              event.parentToolUseId === undefined &&
              !(carriedRows !== null && event.type === 'text_delta')
            ) {
              this.partials.feed(runId, ownerKey, node.id, event);
            }
            return;
          }
          if (event.type === 'tool_compose') {
            // The model is serializing a tool call — the team twin of
            // `ChatService`'s site, and ephemeral like it: the live plane's
            // `composingTool` is what the transcript draws a card's loader from,
            // and the finished call is the durable copy. A delegate's frames
            // are already dropped by the claude mapper.
            this.partials.composing(runId, ownerKey, node.id, event);
            return;
          }
          if (event.type === 'delegate_progress') {
            this.partials.delegate(runId, ownerKey, node.id, event);
            return;
          }
          if (event.type === 'usage_progress') {
            // The member's own running bill for this turn — the team twin of
            // `ChatService`'s site, and ephemeral for the same reason: the
            // turn's `turn_complete` usage is the durable copy.
            this.partials.spend(runId, ownerKey, node.id, event);
            return;
          }
          if (event.type === 'cost_progress') {
            // The dollars this turn has spent that no durable row carries yet,
            // under the same owner key — so a CALL's card adds its own running
            // turn to what its finished turns recorded, rather than showing the
            // finished turns alone as if they were the bill.
            this.partials.cost(
              runId,
              ownerKey,
              node.id,
              event.costUsd,
              event.estimatedCostUsd ?? null,
            );
            return;
          }
          if (event.type === 'context_progress') {
            lastContextTokens = event.contextTokens;
            if (firstContextTokens === null && event.contextTokens > 0) {
              firstContextTokens = event.contextTokens;
            }
            // BEFORE the figure it scales — `context` publishes, so a window
            // remembered after it would not reach the client until the next
            // reading. See the same pair in `ChatService`.
            const ownWindow =
              event.contextWindowTokens !== undefined &&
              event.contextWindowTokens !== null &&
              this.partials.rememberWindow(
                runId,
                ownerKey,
                event.contextWindowTokens,
                event.contextModel ?? null,
                node.contextWindow ?? null,
                true,
              );
            if (ownWindow) {
              lastWindowTokens = event.contextWindowTokens ?? lastWindowTokens;
            }
            // EPHEMERAL, like a text delta: the durable copy is the
            // turn_complete usage. This is what lets a MEMBER's meter move while
            // its turn runs — the owner key is the member, so a fan-out's agents
            // each report their own conversation rather than one shared figure.
            this.partials.context(
              runId,
              ownerKey,
              node.id,
              event.contextTokens,
            );
            // …and the DURABLE copy, which is what a client with no live plane
            // reads. The live plane is dropped on a reload, a reconnect and a
            // first open, and a member parked in `await_agent` emits nothing for
            // minutes — so without this the ring simply went blank on exactly
            // the member the reader was asking about. Fire-and-forget for the
            // reason every other write on this path is: a failed bookkeeping
            // write must not fail the turn.
            //
            // A reading naming no window borrows the one the live plane holds
            // for this owner, resolved HERE rather than inside the queued
            // callback: the queue drains later, and a model change in between
            // deletes that entry — so a deferred read would file null for a
            // reading that had a window at the moment it was taken.
            const windowTokens = windowOutdated()
              ? null
              : ((ownWindow ? event.contextWindowTokens : null) ??
                this.partials.windowFor(runId, ownerKey));
            // Separate call conversations keep their readings on the call
            // row; the member's own account and window must stay untouched.
            if (!separateCallState) {
              rememberNodeWindow(node.id, windowTokens);
              enqueue(() =>
                this.nodeStateDao
                  .rememberContext(
                    runId,
                    node.id,
                    {
                      contextTokens: event.contextTokens,
                      contextWindowTokens: windowOutdated()
                        ? null
                        : windowTokens,
                    },
                    em,
                  )
                  .catch(() => {}),
              );
            }
            // And again per CALL, where there is one: a turn the pass started
            // carries no `callContext` and no call identity to key a row on, so
            // it writes the member row above and nothing here.
            if (callContext) {
              enqueue(() =>
                this.callContextDao
                  .rememberContext(
                    runId,
                    callContext.callId,
                    node.id,
                    {
                      contextTokens: event.contextTokens,
                      contextWindowTokens: windowTokens,
                    },
                    em,
                  )
                  .catch(() => {}),
              );
            }
            return;
          }
          if (event.type === 'turn_model') {
            // Named at session start, before any usage exists — this is what
            // lets a member's FIRST request be scaled against the real window,
            // and what teaches the cross-run cache a model it has never seen.
            this.partials.useModel(
              runId,
              ownerKey,
              adapter.getConfig().kind,
              event.model,
              node.contextWindow ?? null,
              turnPoolMember ?? null,
            );
            return;
          }
          if (
            event.type === 'tool_call' &&
            event.parentToolUseId === undefined
          ) {
            // This member's OWN tools, never its delegates'. `parentToolUseId` is
            // the daemon-side twin of the renderer's `subagentIdOf` exclusion:
            // a delegate has its own card and its own rows, so folding its
            // toolbelt in here would report a fan-out's total as one member's.
            toolCalls += 1;
            madeToolCalls = true;
          }
          if (event.type === 'text') {
            textChunks.push(event.text);
          }
          if (event.type === 'turn_complete') {
            finalText = event.finalText ?? textChunks.join('');
            lastContextTokens = event.usage?.contextTokens ?? lastContextTokens;
            if (firstContextTokens === null && (lastContextTokens ?? 0) > 0) {
              firstContextTokens = lastContextTokens;
            }
            promptCacheTtlMs =
              event.usage?.promptCacheTtlMs ?? promptCacheTtlMs;
            // The ONLY line carrying the model's window — under the model that
            // REPORTED it, so a member that fell back to a second model cannot
            // file that model's window under the requested one, nor take it as
            // its own.
            const ownWindow = this.partials.rememberWindow(
              runId,
              ownerKey,
              event.usage?.contextWindowTokens ?? null,
              event.usage?.contextModel ?? null,
              node.contextWindow ?? null,
              event.usage?.contextCarried,
            );
            if (ownWindow) {
              lastWindowTokens =
                event.usage?.contextWindowTokens ?? lastWindowTokens;
            }
            // The result line is the ONLY one carrying the window, so it is
            // where a member's denominator becomes durable — the count beside it
            // is written too, since a turn that reported none mid-flight still
            // states its total here. A result line that names no window falls
            // back to the live plane, resolved eagerly for the reason the
            // reading above states.
            const settledWindowTokens = windowOutdated()
              ? null
              : ((ownWindow ? event.usage?.contextWindowTokens : null) ??
                this.partials.windowFor(runId, ownerKey));
            if (!separateCallState) {
              rememberNodeWindow(node.id, settledWindowTokens);
              enqueue(() =>
                this.nodeStateDao
                  .rememberContext(
                    runId,
                    node.id,
                    {
                      contextTokens: event.usage?.contextTokens ?? null,
                      contextWindowTokens: windowOutdated()
                        ? null
                        : settledWindowTokens,
                      contextEstimated: event.usage?.contextEstimated === true,
                    },
                    em,
                  )
                  .catch(() => {}),
              );
            }
            if (callContext) {
              enqueue(() =>
                this.callContextDao
                  .rememberContext(
                    runId,
                    callContext.callId,
                    node.id,
                    {
                      contextTokens: event.usage?.contextTokens ?? null,
                      contextWindowTokens: settledWindowTokens,
                      contextEstimated: event.usage?.contextEstimated === true,
                    },
                    em,
                  )
                  .catch(() => {}),
              );
            }
            // This turn's worked time and tool count, ADDED to the member's
            // running totals. `rememberWork` rather than another
            // `rememberContext` because these are totals rather than levels —
            // the reading above may be overwritten harmlessly, this one may not.
            // Read out and zeroed HERE, synchronously, for the reason the window
            // above is resolved eagerly: the queue drains later, and by then the
            // next turn's calls would already have moved the counter.
            const turnToolCalls = toolCalls;
            toolCalls = 0;
            const turnWorkedMs = event.usage?.durationMs ?? null;
            enqueue(() =>
              this.nodeStateDao
                .rememberWork(runId, node.id, turnWorkedMs, turnToolCalls, em)
                .catch(() => {}),
            );
            // A turn the CLI did not time (every ACP agent) is measured by the
            // wall clock from the member's durable rows instead. Queued from
            // INSIDE this task, so it runs after the task has finished — and
            // with it the `persistItem` below that writes this turn's
            // `turn_complete` row, which the fold needs to see the turn end.
            if (cliTurnDurationMs({ usage: event.usage }) === null) {
              enqueue(() => catchUpWallWork(node.id));
            } else {
              // Same placement, for the card time inside a CLI-timed turn.
              enqueue(catchUpHeldWork);
            }
          }
          if (event.type !== 'turn_complete' && endsCliTimedTurn(event)) {
            // A failed or stopped turn's own CLI time counts too, on the same
            // chain, after its terminal row is written.
            enqueue(catchUpHeldWork);
          }
          if (event.type === 'error') {
            lastError = event.message;
            refusedFolder = event.detail?.untrustedFolder ?? null;
            startRefused = event.startRefused !== undefined;
          }
          const terminal = terminalStatus(event);
          if (
            (terminal === 'failed' || terminal === 'cancelled') &&
            capturedSessionId === null
          ) {
            restoreCarried();
          }
          if (event.type === 'approval_request') {
            // The caller-bridge admits ONLY AskUserQuestion by NAME: bridging
            // on the CLI-owned requires_user_interaction flag alone could let
            // a future interactive tool bypass an 'ask' member's human gate via
            // version drift. A flag-only request stays on the approval path
            // (card or daemon auto-approve per member.approval) with a warning
            // so the drift is loud, never silent.
            // Read ONCE per request and kept for the track below, which sits in
            // a second `approval_request` block further down: recomputing it
            // there would be a second reading of one adapter fact, free to
            // disagree with the branch that already routed this request.
            isQuestion = isUserQuestion(
              adapter.getConfig().questionToolName,
              event.toolName,
            );
            if (!isQuestion && event.requiresUserInteraction === true) {
              this.logger.warn(
                `interactive control_request for unrecognized tool '${event.toolName}' on ${node.id} — kept on the approval path, not bridged to the caller`,
              );
            }
            const refusal = isQuestion
              ? await this.questionAttachments?.cliQuestionRefusal(runId, {
                  questions: event.questions,
                  hostQuestionToolReason:
                    adapter.getConfig().hostQuestionToolReason,
                  // A member never runs in plan mode.
                  hostToolCallable:
                    this.userQuestions?.canAsk(runId, caller) === true,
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
              handle.respondApproval(event.id, false);
              return;
            }
            if (callContext && isQuestion && !asksForSecret(event.questions)) {
              // A call-initiated callee's question goes to its CALLER (the
              // M4 Q&A bridge) — never to a renderer card. The broker parks
              // it; answer_agent delivers the answer through these closures.
              //
              // Except a question asking for a SECRET, which falls through to
              // the user's own card: only the user can answer it, and a caller
              // escalating it would ask on a card of its own CLI, which cannot
              // mask the field or keep the answer out of the transcript.
              //
              // The payload is the CLI's own, so the ADAPTER projects it and
              // folds the answer back in: the executor bridges the question
              // without ever knowing which CLI's shape it is carrying.
              const question = adapter.questionFrom(event.input);
              const refusalCarriesWords =
                adapter.getConfig().questionRefusalCarriesWords;
              const parked =
                question !== null &&
                this.callBroker.parkQuestion(runId, callContext.callId, {
                  ...(refusalCarriesWords ? { keepsTurn: true as const } : {}),
                  question: question.text,
                  options: question.options,
                  payload: event.input,
                  deliver: (answer) =>
                    deliverApprovalAnswer(
                      adapter,
                      event,
                      true,
                      answer,
                      (input) => handle.respondApproval(event.id, true, input),
                    ).delivered,
                  fail: () => {
                    if (refusalCarriesWords) {
                      handle.respondApproval(
                        event.id,
                        false,
                        undefined,
                        undefined,
                        UNANSWERED_BY_CALLER,
                      );
                    } else {
                      handle.cancel();
                    }
                  },
                });
              if (!parked) {
                // Unknown/settled call (or a second question raced the
                // first) — deny so the callee continues instead of hanging
                // on a question nobody can answer. An adapter that projects
                // NO question takes this path too: parking a blank question
                // would strand the caller on something it cannot answer.
                handle.respondApproval(event.id, false);
              }
              return;
            }
            if (
              questionCapable &&
              isUnattendedApproval(approval) &&
              !isQuestion
            ) {
              // The daemon-side stand-in for --dangerously-skip-permissions:
              // ONLY an 'auto' member spawned in ask mode (for the question
              // channel) skips plain permissions — approve with the input
              // unchanged, no transcript item (matching auto-mode silence).
              // ask/acceptEdits members keep the human card for every
              // permission the CLI routes to the stdio dialogue.
              handle.respondApproval(event.id, true, event.input);
              return;
            }
            if (
              !isQuestion &&
              (teamApprovesHostTool(HOST_MCP_SERVER_NAME, event.toolName) ||
                (this.mcpGrants?.allows(runId, event.toolName, event.input) ??
                  false))
            ) {
              handle.respondApproval(event.id, true, event.input);
              return;
            }
          }
          if (
            event.type === 'context_compacted' &&
            event.parentToolUseId === undefined
          ) {
            if (event.phase === 'started') {
              this.partials.retire(runId, ownerKey, node.id);
            }
            if (event.phase === 'finished') {
              compacted = true;
              // Every reading so far is of the conversation it replaced:
              // `compactIfDue` judges the new one by its own, from here on.
              firstContextTokens = null;
              lastContextTokens = event.postTokens || null;
              this.compactionBaselines.set(sessionKey, 'pending');
            }
            if (callContext === undefined) {
              announceCompacting(event.phase === 'started');
            }
          }
          if (endsReasoningStretch(event)) {
            this.partials.endThinking(runId, ownerKey, node.id);
          }
          this.backgroundWork.record(runId, event, node.id);
          this.trackExecuteCall(runId, node.id, event);
          const mapped = markedForContinuation(
            event,
            mapEventToItem(event),
            callContext !== undefined && callResumes.has(callContext.callId),
          );
          // A compaction the agent finished: stamped onto its summary, or
          // written on its own ahead of this row — nothing else records one.
          forgetNotesNotSeen(event);
          for (const row of compactions.rowsBefore(event, mapped)) {
            await persistItem(node.id, row.kind, row.role, {
              ...row.payload,
              nodeId: node.id,
              ...(callContext ? { callId: callContext.callId } : {}),
            });
          }
          const rowOwner = {
            nodeId: node.id,
            ...(callContext ? { callId: callContext.callId } : {}),
          };
          if (carriedRows !== null && ended) {
            for (const row of carriedRows.endingRows(
              arrived === 'completed',
              finalText,
              {
                preTokens: lastContextTokens,
                trigger: extras.typed === undefined ? 'auto' : 'manual',
              },
            )) {
              if (row.kind === 'system' && extras.compactionNotice) {
                await persistItem(node.id, 'system', null, {
                  message: extras.compactionNotice,
                  severity: 'info',
                  ...rowOwner,
                });
              }
              await persistItem(node.id, row.kind, row.role, {
                ...row.payload,
                ...rowOwner,
              });
            }
          }
          if (carriedRows?.holds(event, mapped) === true) {
            this.partials.retire(runId, ownerKey, node.id);
          } else if (mapped) {
            // A callee sub-turn tags every streamed item with its callId so
            // the renderer can nest the whole sub-turn under its call block —
            // unambiguous even when parallel calls hit the SAME member.
            try {
              await persistItem(node.id, mapped.kind, mapped.role, {
                ...mapped.payload,
                ...this.partials.thoughtFields(
                  runId,
                  ownerKey,
                  mapped.kind,
                  endsReasoningStretch(event),
                ),
                // A card row carries the CARD id, which is what the renderer
                // sends back as the verdict's `requestId`.
                ...(cardId !== null ? { id: cardId } : {}),
                ...(event.type === 'approval_request'
                  ? await requestCardFields(event, mapped.payload.questions)
                  : {}),
                nodeId: node.id,
                ...(callContext ? { callId: callContext.callId } : {}),
                ...usageOwner(mapped.kind),
                ...turnStamp(mapped.kind, callContext?.callId ?? null),
                ...(mapped.kind === 'turn_complete'
                  ? {
                      sessionId: capturedSessionId,
                      ...(turnPoolMember !== undefined
                        ? { nodePoolMember: turnPoolMember }
                        : {}),
                    }
                  : {}),
              });
              // Only the member's own message: a delegate's is the durable copy
              // of words that were never on this tail.
              if (
                mapped.kind === 'message' &&
                event.parentToolUseId === undefined
              ) {
                this.partials.retire(runId, ownerKey, node.id);
              }
              if (callContext) {
                noteCalleeWork(callContext.callId, node, event);
                // This callee is demonstrably alive — restart its silence
                // watchdog. The broker holds a promise and nothing else, so
                // this seam is the only place a callee's output is visible.
                this.callBroker.noteCalleeActivity(runId, callContext.callId);
              }
            } catch (err) {
              // The card can't be shown — deny to unblock the parked member CLI
              // so the member settles instead of hanging forever on a verdict
              // that can never arrive (mirrors the chat service's card path;
              // the track below, which routes the verdict, would be skipped).
              if (event.type === 'approval_request') {
                handle.respondApproval(event.id, false);
              }
              throw err;
            }
          }
          if (event.type === 'approval_request' && cardId !== null) {
            if (isQuestion && askingStopped()) {
              handle.respondApproval(event.id, false);
              await closeUnraisedQuestion(cardId, event.toolName);
              return;
            }
            trackCard(event, cardId, isQuestion, (...verdict) =>
              handle.respondApproval(event.id, ...verdict),
            );
          }
        });
      };
      /**
       * What the CLI does AFTER this turn's terminal line, filed under the member
       * that was working — the team's half of `ChatService`'s own between-turn
       * handler, and the reason the process is now kept.
       *
       * A turn's `result` ends what the AGENT was saying; it does not stop the
       * process, which routinely opens a further turn of its own when work it
       * backgrounded reports back. Every row of that used to be dropped here —
       * `adapter.start` supplied no sink — so a callee that launched a build and
       * said so left nothing in the transcript afterwards but the sentence that
       * it had started.
       *
       * Rows ONLY. It deliberately touches none of the turn bookkeeping above:
       * `outcome`, `finalText` and `textChunks` describe a turn whose envelope
       * the caller has already been handed, and rewriting any of them would
       * change an answer that has been acted on. So this makes the work VISIBLE
       * without re-opening a settled call.
       *
       * It goes on writing after this PASS has ended: the process is kept
       * between passes, so a dev server exiting, or the CLI reacting to it,
       * is real work that happened in this run and must reach its transcript —
       * dropping it left a finished command listed as running for good. Only a
       * run being DELETED is refused, since its rows are going.
       */
      const offTurnCompactions = new CompactionRows();
      // The main-thread tool calls of a stretch the CLI runs by itself, added
      // to the member's totals with its ending, as a turn of ours adds its own.
      let offTurnToolCalls = 0;
      /** The stretch's own words so far — its report when its result line carries none. */
      let stretchText: string[] = [];
      /**
       * The process this turn runs in, set once `startTurn` returns. A process
       * the registry has since replaced may still flush stdout through this
       * sink; its words must not land on the tail of the conversation's live
       * process, which writes under the same key.
       */
      let turnSession: AgentSession | null = null;
      /** When a live event of this stretch last asked for the member's badge. */
      let offTurnBadgeAskedAt = 0;
      const onOffTurnEvent = (event: AgentEvent): void => {
        if (
          event.type === 'follow_up_dropped' ||
          event.type === 'follow_up_taken'
        ) {
          // Its ids name deliveries of a turn that is over, not rows.
          return;
        }
        if (event.type === 'approval_withdrawn') {
          enqueue(() => withdrawCard(event.id));
          return;
        }
        // Read as the event ARRIVES: by the time the write chain reaches it,
        // the process that sent it may have closed, and its own last message
        // must still take its words down.
        const liveProcess = this.sessions.peek(sessionKey);
        const ownsLivePlane =
          turnSession !== null && liveProcess === turnSession;
        // No process writes under this key any more, so a message the exiting
        // one still delivers takes its own words down before its closer would
        // keep them as a partial row.
        const mayRetire = ownsLivePlane || liveProcess === null;
        if (
          event.type === 'shell_info' &&
          event.ending !== undefined &&
          !callContext &&
          adapter.getConfig().shells.lateEndWakeReason !== null &&
          !this.deleting.has(runId)
        ) {
          this.commandEndWakes?.ended(
            memberWakeOwner(runId, node.id),
            event.workId,
            event.ending,
            () => liveConversations.has(caller),
          );
        }
        if (event.type === 'text') {
          stretchText.push(event.text);
        }
        const report =
          event.type === 'turn_complete' && event.insideTurn !== true
            ? (event.finalText ?? stretchText.join('')).trim()
            : '';
        if (
          event.type === 'off_turn_started' ||
          terminalStatus(event) !== null
        ) {
          stretchText = [];
        }
        if (event.type === 'tool_call' && event.parentToolUseId === undefined) {
          offTurnToolCalls += 1;
        } else if (terminalStatus(event) !== null) {
          const toolCalls = offTurnToolCalls;
          offTurnToolCalls = 0;
          const workedMs =
            event.type === 'turn_complete'
              ? (event.usage?.durationMs ?? null)
              : null;
          enqueue(() =>
            this.nodeStateDao
              .rememberWork(runId, node.id, workedMs, toolCalls, em)
              .catch(() => {}),
          );
        }
        enqueue(async () => {
          if (this.deleting.has(runId)) {
            return;
          }
          this.backgroundWork.record(runId, event, node.id);
          this.trackExecuteCall(runId, node.id, event);
          // A stretch of late calls has no terminal; this event, which maps to
          // no row, is what ends it.
          if (endsOffTurnStretch(event)) {
            if (ownsLivePlane) {
              offTurnBadgeAskedAt = 0;
              await restoreOffTurnNodeBadge(sessionKey);
            }
            return;
          }
          const callId = callContext ? callContext.callId : null;
          if (callId !== null && ownsLivePlane) {
            noteCalleeSpeech(callId, event);
          }
          // A stretch's spend counts from nothing, as a turn's does.
          if (event.type === 'off_turn_started') {
            if (ownsLivePlane) {
              this.partials.startTurn(runId, ownerKey);
            }
            return;
          }
          const takeBadgeOnce = async (): Promise<void> => {
            const now = Date.now();
            if (now - offTurnBadgeAskedAt >= OFF_TURN_BADGE_REASK_MS) {
              offTurnBadgeAskedAt = now;
              await takeOffTurnNodeBadge(sessionKey, node.id, callId);
            }
          };
          if (isLiveWordsEvent(event)) {
            if (event.parentToolUseId === undefined && ownsLivePlane) {
              await takeBadgeOnce();
              this.partials.feed(runId, ownerKey, node.id, event);
            }
            return;
          }
          if (event.type === 'tool_compose') {
            if (ownsLivePlane) {
              await takeBadgeOnce();
              this.partials.composing(runId, ownerKey, node.id, event);
            }
            return;
          }
          // The member's own readings of a stretch it runs by itself, as a
          // chat's between-turn arms publish them.
          if (event.type === 'delegate_progress') {
            // A final reading also files the delegate's stored figures, so it
            // is kept whichever process delivers it.
            if (ownsLivePlane || event.final) {
              this.partials.delegate(runId, ownerKey, node.id, event);
            }
            return;
          }
          if (event.type === 'usage_progress') {
            if (ownsLivePlane) {
              this.partials.spend(runId, ownerKey, node.id, event);
            }
            return;
          }
          if (event.type === 'cost_progress') {
            if (ownsLivePlane) {
              this.partials.cost(
                runId,
                ownerKey,
                node.id,
                event.costUsd,
                event.estimatedCostUsd ?? null,
              );
            }
            return;
          }
          if (event.type === 'context_progress') {
            if (!ownsLivePlane) {
              return;
            }
            const ownWindow =
              event.contextWindowTokens !== undefined &&
              event.contextWindowTokens !== null &&
              this.partials.rememberWindow(
                runId,
                ownerKey,
                event.contextWindowTokens,
                event.contextModel ?? null,
                node.contextWindow ?? null,
                true,
              );
            this.partials.context(
              runId,
              ownerKey,
              node.id,
              event.contextTokens,
            );
            // The level a client with no live plane reads, filed where the
            // in-turn arm files it.
            const reading = {
              contextTokens: event.contextTokens,
              contextWindowTokens: windowOutdated()
                ? null
                : ((ownWindow ? event.contextWindowTokens : null) ??
                  this.partials.windowFor(runId, ownerKey)),
            };
            if (!separateCallState) {
              await this.nodeStateDao
                .rememberContext(runId, node.id, reading, em)
                .catch(() => {});
            }
            if (callContext) {
              await this.callContextDao
                .rememberContext(
                  runId,
                  callContext.callId,
                  node.id,
                  reading,
                  em,
                )
                .catch(() => {});
            }
            return;
          }
          const mapped = markedForContinuation(event, mapEventToItem(event));
          const settles = terminalStatus(event) !== null;
          // AHEAD of the rows this event produces, so the live row stands above
          // the work rather than appearing under the last of it.
          //
          // `restatesRunAsWorking` is the same predicate the chat side applies,
          // and it earns its place here for the same reason: a backgrounded
          // command's own open and close are bookkeeping ABOUT work rather than
          // an agent producing any, and a close emits nothing after it — so
          // reading one as the member working would latch a spinner that nothing
          // could take down. A TERMINAL event is excluded on top of it, or a
          // stretch that begins with one (a held result released off-turn)
          // would write a `running` and restore it in the same breath.
          //
          // A BRACKETED delegate's own rows are excluded too, as the chat side
          // excludes them from its lease: the delegate is on the card already
          // (its block, `subagentsOut`), its close is what ends it, and a close
          // is no terminal event — so its steps, read as the MEMBER working,
          // latched the member `running` for good after its sub-agents finished.
          // Measured on a codex callee whose sub-agents stream their steps.
          const bracketedDelegateRow =
            event.parentToolUseId !== undefined &&
            this.backgroundWork.isDelegateOut(runId, event.parentToolUseId);
          if (
            ownsLivePlane &&
            mapped !== null &&
            !settles &&
            !bracketedDelegateRow &&
            restatesRunAsWorking(event)
          ) {
            await takeOffTurnNodeBadge(sessionKey, node.id, callId);
          }
          forgetNotesNotSeen(event);
          for (const row of offTurnCompactions.rowsBefore(event, mapped)) {
            await persistItem(node.id, row.kind, row.role, {
              ...row.payload,
              nodeId: node.id,
              ...(callId ? { callId } : {}),
            });
          }
          if (!mapped) {
            return;
          }
          if (ownsLivePlane && endsReasoningStretch(event)) {
            this.partials.endThinking(runId, ownerKey, node.id);
          }
          const later =
            callId !== null && ownsLivePlane && report !== ''
              ? this.callBroker.noteLateReport(runId, callId, report)
              : null;
          const row = await persistItem(node.id, mapped.kind, mapped.role, {
            ...mapped.payload,
            ...(ownsLivePlane
              ? this.partials.thoughtFields(
                  runId,
                  ownerKey,
                  mapped.kind,
                  endsReasoningStretch(event),
                )
              : {}),
            nodeId: node.id,
            ...(callId ? { callId } : {}),
            ...usageOwner(mapped.kind),
            ...turnStamp(mapped.kind, callId),
            ...(later === null ? {} : { [LATER_REPORT_KEY]: later }),
          });
          if (callId !== null && ownsLivePlane) {
            noteCalleeWork(callId, node, event);
            if (restatesRunAsWorking(event)) {
              this.callBroker.noteCalleeActivity(runId, callId);
            }
          }
          if (
            mayRetire &&
            mapped.kind === 'message' &&
            event.parentToolUseId === undefined
          ) {
            this.partials.retire(runId, ownerKey, node.id);
          }
          if (settles && this.sessions.peek(sessionKey) === null) {
            // A process closed mid-stretch bills it on this row, and its own
            // `cost_progress` zero is no longer read (above).
            this.partials.retireCost(runId, ownerKey, node.id);
          }
          // A turn the callee's kept process ran on its own after the call
          // settled refreshed that conversation's cache: the caller's listing
          // and its cold-resume refusal must see it, as the nodes route does.
          if (callId !== null && event.type === 'turn_complete') {
            this.callBroker.noteConversationTurnEnded(runId, callId, {
              endedAt: Date.now(),
              promptCacheTtlMs: event.usage?.promptCacheTtlMs ?? null,
              contextTokens: event.usage?.contextTokens ?? null,
              contextWindowTokens: this.partials.acceptsReading(
                runId,
                ownerKey,
                event.usage?.contextModel ?? null,
                event.usage?.contextCarried,
              )
                ? (event.usage?.contextWindowTokens ?? null)
                : null,
            });
          }
          // A continuation the CLI did not time is wall work like an in-turn
          // one, and its row is durable by now (written just above).
          if (
            event.type === 'turn_complete' &&
            cliTurnDurationMs({ usage: event.usage }) === null
          ) {
            await catchUpWallWork(node.id);
          } else if (endsCliTimedTurn(event)) {
            await catchUpHeldWork();
          }
          // A call that has settled took an earlier answer as its result: this
          // one reaches its caller too. Before the restore below lets go of
          // the run, so a wake it starts is counted first.
          if (callId !== null && later !== null) {
            this.callBroker.deliverLateReport(runId, callId, row.id, later);
          }
          // AFTER the terminal row, which is the continuation ENDING: the badge
          // goes back to whatever this stretch took it from.
          if (settles && ownsLivePlane) {
            offTurnBadgeAskedAt = 0;
            await restoreOffTurnNodeBadge(
              sessionKey,
              mapped.kind === 'turn_complete',
            );
          }
        });
      };
      /**
       * The same verdict the in-turn path gives, for a request that arrives with
       * no turn left to carry it — see the `questionCapable && auto` branch in
       * `onEvent`.
       *
       * Without it the between-turn default (refuse a permission) would reach
       * the agent as the USER's own "no" on an unattended team member, for a card
       * nobody was ever shown — and the continuation that a backgrounded unit's
       * report opens is made almost entirely of tool calls, so keeping the
       * process alive while refusing everything it then tries to do would be a
       * worse failure than killing it.
       *
       * Everything else is not decided here (`null`): a member's own
       * conversation asks the user on a card ({@link onHeldApproval}). A callee's
       * request HOLDS, since it can no longer be bridged to a caller whose call
       * has settled, and stays parked until the run closes the session.
       *
       * The same verdict after this PASS has ended as during it: the process is
       * kept between passes and `onOffTurnEvent` goes on recording what it does,
       * so the grant is no longer one with no transcript — which was the only
       * reason it used to hold everything once the pass had finished.
       */
      const onBetweenTurnApproval = (request: {
        toolName: string;
        input?: unknown;
      }): boolean | null => {
        if (
          (questionCapable &&
            isUnattendedApproval(approval) &&
            !isUserQuestion(
              adapter.getConfig().questionToolName,
              request.toolName,
            )) ||
          teamApprovesHostTool(HOST_MCP_SERVER_NAME, request.toolName) ||
          (this.mcpGrants?.allows(runId, request.toolName, request.input) ??
            false)
        ) {
          return true;
        }
        if (callContext !== undefined) {
          enqueue(() => {
            this.callBroker.reviewHeldCallee(runId, caller);
          });
        }
        return null;
      };
      /**
       * Ask the user what {@link onBetweenTurnApproval} left undecided, on the
       * same card an in-turn request gets — a chat's `raiseHeldApproval`. Held
       * instead, the run read as working for good with nothing to answer.
       */
      const onHeldApproval: NonNullable<CliSessionOptions['onHeldApproval']> = (
        event,
        respond,
      ) => {
        const mapped = mapEventToItem(event);
        if (callContext !== undefined || mapped === null) {
          return false;
        }
        if (
          turnSession === null ||
          this.sessions.peek(sessionKey) !== turnSession
        ) {
          respond(false);
          return true;
        }
        const cardId = this.approvals.mintCardId(event.id, sessionKey);
        // Before the row is written: a withdrawal or the process closing
        // meanwhile takes the card out, and it is then never tracked.
        openCards.set(cardId, {
          blockerId: `${sessionKey}#${event.id}`,
          betweenTurns: true,
        });
        enqueue(async () => {
          if (!openCards.has(cardId)) {
            return;
          }
          try {
            await persistItem(node.id, mapped.kind, mapped.role, {
              ...mapped.payload,
              id: cardId,
              ...(await requestCardFields(event, mapped.payload.questions)),
              nodeId: node.id,
            });
          } catch (err) {
            openCards.delete(cardId);
            respond(false);
            throw err;
          }
          if (!openCards.has(cardId)) {
            await closeUnraisedQuestion(cardId, event.toolName);
            return;
          }
          trackCard(
            event,
            cardId,
            isUserQuestion(
              adapter.getConfig().questionToolName,
              event.toolName,
            ),
            respond,
          );
        });
        return true;
      };
      // One registry key per CONVERSATION, never per member: a member
      // can hold its own turn and several callee turns at once, and a key
      // serving two concurrent turns would have the second refused — which the
      // registry reads as "replace it", killing the first turn's process
      // mid-work. A member's own turns are one conversation, so `node:<id>` is its key;
      // a callee's is the FIRST call of its conversation, which a `thread:`
      // continuation shares with every call before it. It was the call's own
      // id for a while, and that spawned a second `--resume <session>` process
      // for every continuation while the previous call's process was still
      // kept under the previous id — two live CLIs on one session, both
      // answering one message and editing one worktree (measured: an Engineer
      // found two, then three, `claude -p --resume 43bb7bb7…` children of the
      // daemon in its worktree). Keyed by the conversation, the continuation
      // is handed to the kept process, and the session is resumed in a fresh
      // one only once that process is gone. The broker refuses a continuation
      // while a call on that conversation is live, which is what keeps the
      // "one turn per key" premise of the registry true. The `call:`/`node:`
      // prefixes keep a callable member's two kinds of turn from colliding on
      // its own id.
      // The live plane's key for THIS turn. Per CALL rather than per member,
      // because a member can hold several at once — a caller running two of the
      // same callee had both write to one key, so the panel showed one ring
      // flickering between two unrelated conversations while honestly counting
      // "2 active · 2 threads" above it. The published nodeId stays the member's,
      // so a client can still attribute the reading.
      const ownerKey = partialOwnerKey(node.id, callContext?.callId ?? null);
      // One conversation, one live tail. A continuation can arrive while the
      // kept process is still writing an off-turn stretch under the previous
      // call's key; that key is closed on the write chain, behind the events
      // its sink already queued, or its stretch would stay open for good.
      const supersededOwner = this.partials.moveConversation(
        runId,
        sessionKey,
        ownerKey,
      );
      if (supersededOwner !== null) {
        enqueue(() => {
          this.partials.closeOwner(runId, supersededOwner, node.id);
        });
      }
      // The turn's spend starts from nothing, as a chat turn's does — and
      // BEFORE the turn can emit a reading: a member's own key is reused by
      // every pass, and a figure a previous process left on it (persisted
      // across a restart) is the CLI's to bill on this session's next
      // `result`, not still owed beside it.
      this.partials.startTurn(runId, ownerKey);
      const disposeQuestions =
        input.mcpEndpoint !== null && this.userQuestions !== undefined
          ? this.userQuestions.register(runId, caller, asker, {
              answersAtOnce: deferQuestions,
              noteRepeat: (questions, origin) =>
                persistItem(node.id, 'system', null, {
                  ...repeatedQuestionRow(questions, origin),
                  nodeId: node.id,
                  ...(callContext === undefined
                    ? {}
                    : { callId: callContext.callId }),
                }),
            })
          : null;
      this.turnFolders?.oweMoveNote(runId, sessionKey);
      if (sameServers !== null) {
        this.sessions.oweKeyNote(sessionKey, sameServers);
      }
      let handle: AgentTurnHandle;
      try {
        assertNotStopped();
        handle = this.sessions.startTurn(
          sessionKey,
          adapter,
          input,
          onEvent,
          onBetweenTurnApproval,
          onOffTurnEvent,
          onHeldApproval,
          (session) => {
            turnSession = session;
          },
        );
        turnSession = this.sessions.peek(sessionKey);
        ranOn = this.sessions.accountOf(sessionKey);
        // The CLI is still blocked on what it asked between turns, so this turn
        // is too, and closes the card if it ends with it unanswered.
        for (const card of openCards.values()) {
          card.betweenTurns = false;
        }
        if (
          (plainTurn || resumeSessionId === null) &&
          ranUnder !== teamInstructionsHash
        ) {
          enqueue(async () => {
            await this.recordConversationInstructions(
              runId,
              sessionKey,
              teamInstructionsHash,
              em,
            );
          });
        }
      } catch (err) {
        this.terminals?.ended(runId, sessionKey);
        disposeQuestions?.();
        restoreCarried();
        throw err;
      }
      // A replaced session's compaction is an ordinary prompt to the CLI, so
      // nothing else says it is compacting.
      if (extras.typed !== undefined && carriedRows !== null) {
        announceCompacting(true);
      }
      /**
       * A holding CLI can end its turn while calls still wait on their cards:
       * its script or code mode yields the call back to the model, which was
       * told the answer arrives later. On a completed turn of the member's own
       * conversation no such card is closed with it: each moves to the standing
       * member cards under its own id, and the user's verdict wakes this
       * conversation as a turn of its own.
       */
      const handOverQuestions = (): void => {
        const cards = this.memberQuestionCards;
        if (cards === null || outcome !== 'completed' || askingStopped()) {
          return;
        }
        const keeping = standingQuestions
          .unanswered()
          .flatMap(({ key, requestId }) => {
            const asked = askedCards.get(requestId);
            const card = openCards.get(requestId);
            const released =
              asked === undefined || card === undefined
                ? null
                : releaseCard(requestId, card.blockerId);
            if (asked === undefined || released === null) {
              return [];
            }
            const parked = standingQuestions.handOver(key);
            return cards
              .ask(runId, node.id, asked.questions, asked.title, requestId)
              .catch((err: unknown): HostQuestionOutcome => {
                this.logger.error(
                  `team run ${runId} could not keep ${node.id}'s question standing: ${err instanceof Error ? err.message : String(err)}`,
                );
                enqueue(recordUnanswerable(node.id, [released]));
                return { status: 'unavailable', reason: TURN_ENDED_UNANSWERED };
              })
              .then((kept) => {
                parked?.(kept);
                return kept.status === 'posted';
              });
          });
        if (keeping.length === 0) {
          return;
        }
        cardsBeingKept.add(node.id);
        void Promise.all(keeping).then((kept) => {
          cardsBeingKept.delete(node.id);
          if (!kept.includes(true) && !liveConversations.has(node.id)) {
            this.callBroker.drainCaller(runId, node.id);
          }
        });
      };
      /**
       * The user's answers no retry collected: with no ask left to take them,
       * they wake this conversation, unless the user stopped it.
       */
      const sendHeldAnswers = (): void => {
        const held = standingQuestions.takeHeld();
        if (callContext !== undefined || this.shuttingDown) {
          return;
        }
        for (const { requestId, outcome: said } of held) {
          const settled = heldAnswers.get(requestId);
          if (outcome === 'cancelled') {
            void Promise.resolve(
              this.answerOutbox?.notSent(runId, [requestId]),
            ).finally(settled);
          } else if (said.status === 'answered' || said.status === 'declined') {
            this.memberQuestionCards?.tell(
              runId,
              node.id,
              requestId,
              said,
              settled,
            );
          }
        }
      };
      /** The caller's answers no ask of a completed callee turn came back for continue it inside its call. */
      const oweUnheardAnswers = (): void => {
        if (callContext === undefined || outcome !== 'completed') {
          return;
        }
        for (const [key, { question, answer }] of unheardAnswers) {
          if (standingQuestions.collectHeld(key) !== null) {
            this.callBroker.oweUnheardAnswer(
              runId,
              callContext.callId,
              question,
              answer,
            );
          }
        }
      };
      /**
       * A completed callee turn whose question to its caller is still
       * unanswered leaves the question standing and its call open: the call is
       * held on it, and the answer continues the callee inside the same call.
       * Its tool call, already handed back, is answered `posted`, so nothing
       * tells it again to ask in its reply.
       */
      const keepAskedCaller = (): void => {
        if (parkedAsk === null || outcome !== 'completed') {
          return;
        }
        const { key, callId } = parkedAsk;
        const card = standingQuestions.peek(key);
        if (card === undefined || card.closed) {
          return;
        }
        const continuable =
          callContext?.mayHold !== false &&
          (capturedSessionId ?? callContext?.resumeSessionId ?? null) !== null;
        if (!continuable) {
          standingQuestions.handOver(key)?.({
            status: 'unavailable',
            reason: CALL_ENDS_UNANSWERED,
          });
          return;
        }
        if (!this.callBroker.deferParked(runId, callId)) {
          return;
        }
        standingQuestions.handOver(key)?.({ status: 'posted' });
      };
      if (disposeQuestions !== null) {
        const endQuestions = (): void => {
          disposeQuestions();
          if (callContext === undefined) {
            this.keepMemberAsker(runId, node.id);
          }
          oweUnheardAnswers();
          sendHeldAnswers();
          handOverQuestions();
          keepAskedCaller();
          standingQuestions.sweep({
            status: 'unavailable',
            reason: TURN_ENDED_UNANSWERED,
          });
        };
        void handle.done.then(endQuestions, endQuestions);
      }
      // The registry may close this process at any time — reaped as unused,
      // evicted, replaced as stale, or ended by the run's archive — during this
      // pass or long after it, since the process is kept between passes. Every
      // delegate inside it dies with it. Its detached commands need nothing
      // from here: the process exit announces their closes through
      // `onOffTurnEvent` itself.
      //
      // Installed AFTER `startTurn`, never before it: a kept process that
      // cannot serve this turn is REPLACED inside that call and its close
      // fires synchronously, so a closer installed first was consumed by the
      // replacement of the process before it — closing nothing that process
      // had left out, and leaving the new process with no closer at all.
      //
      // For a callee it covers every CALL the process has served, not this one
      // alone ({@link callsBySessionKey}).
      if (callContext) {
        const calls = callsBySessionKey.get(sessionKey) ?? new Set<string>();
        calls.add(callContext.callId);
        callsBySessionKey.set(sessionKey, calls);
      }
      conversationTurns.set(caller, handle);
      this.hostCallWaits?.turnStarted(runId, caller, handle);
      let turnEnded = false;
      const endTurn = (): void => {
        turnEnded = true;
        this.terminals?.ended(runId, sessionKey);
        if (conversationTurns.get(caller) === handle) {
          conversationTurns.delete(caller);
        }
      };
      void handle.done.then(endTurn, endTurn);
      this.sessionClosers.set(sessionKey, (cause) => {
        // Read as the process CLOSES: the calls it served are the ones whose
        // work died with it, and a process spawned on this key later starts
        // its own list.
        const scopes: Parameters<typeof closeStrandedWork>[0][] = callContext
          ? [...(callsBySessionKey.get(sessionKey) ?? [])].map((callId) => ({
              callId,
            }))
          : [{ memberId: node.id }];
        callsBySessionKey.delete(sessionKey);
        const recordClosedCards = closeCards((card) => card.betweenTurns);
        const settleClosed = async (): Promise<void> => {
          // A deleted run's rows are going; every other close is written.
          if (this.deleting.has(runId)) {
            return;
          }
          await recordClosedCards();
          for (const scope of scopes) {
            await closeStrandedWork(
              scope,
              false,
              cause === 'user-stop' || cause === 'open-in-terminal',
            );
            const callId =
              scope !== null && 'callId' in scope ? scope.callId : null;
            // The spend stays up: the process's last bill, still to come,
            // takes it down with its own row.
            const owner = partialOwnerKey(node.id, callId);
            const tail = this.partials.tailText(runId, owner);
            if (tail !== null) {
              await persistPartialTail(tail, callId);
              this.partials.retire(runId, owner, node.id);
            }
          }
          if (callContext) {
            this.callBroker.noteCalleeProcessClosed(runId, callContext.callId);
          }
          // The process that owed this stretch's terminal event is gone, so
          // nothing else could ever end it — the second of the two endings
          // {@link restoreOffTurnNodeBadge} exists for. A no-op unless this
          // conversation actually took a badge.
          await restoreOffTurnNodeBadge(sessionKey);
        };
        if (turnEnded) {
          enqueue(settleClosed);
          return;
        }
        // A stopped turn still prints its own ending, and often the whole
        // message its live words were the start of.
        const settleLater = (): void => enqueue(settleClosed);
        void handle.done.then(settleLater, settleLater);
      });

      let tailTaken = false;
      /** Words the user watched being written that no message covers, kept as one partial message. */
      const persistPartialTail = async (
        tail: string,
        callId: string | null,
      ): Promise<void> => {
        if (this.deleting.has(runId)) {
          return;
        }
        await persistItem(node.id, 'message', 'assistant', {
          text: tail,
          partial: true,
          nodeId: node.id,
          ...(callId === null ? {} : { callId }),
        });
      };
      const finish = (): NodeTurnResult => {
        forgetNoteReadsLeftOpen();
        // What this turn spent that no row carries is either recorded by now
        // or will be by a line this key no longer answers for — so the live
        // figure comes down with the turn, never to be added twice.
        this.partials.retireCost(runId, ownerKey, node.id);
        // A turn that died mid-block keeps its words, as a chat's finalizer
        // does. Taken at the first `finish` only: a later one runs after the
        // kept process may already be writing a stretch of its own under the
        // same key.
        const tail = tailTaken
          ? null
          : this.partials.takeTail(runId, ownerKey, node.id);
        tailTaken = true;
        if (tail !== null) {
          enqueue(() =>
            persistPartialTail(tail, callContext ? callContext.callId : null),
          );
        }
        // A turn that failed, was stopped, or exited with no terminal at all
        // still called its tools; only `turn_complete` adds them earlier. No
        // usage came with them, so the time stays unmeasured.
        if (toolCalls > 0) {
          const leftToolCalls = toolCalls;
          toolCalls = 0;
          enqueue(() =>
            this.nodeStateDao
              .rememberWork(runId, node.id, null, leftToolCalls, em)
              .catch((err: unknown) => {
                this.logger.warn(
                  `run ${runId}: could not add ${leftToolCalls} tool calls to ${node.id}'s total: ${err instanceof Error ? err.message : String(err)}`,
                );
              }),
          );
        }
        // A clean exit with no result line still completes the member — the
        // synthetic-completion mirror of the chat turn's finalizer.
        const finalOutcome = endedAs();
        const text =
          finalOutcome === 'completed'
            ? (finalText ?? textChunks.join(''))
            : finalText;
        if (callContext === undefined && leadIds.has(node.id)) {
          // A compaction's session is not one to keep warm: it may be retired.
          if (
            finalOutcome === 'completed' &&
            capturedSessionId !== null &&
            extras.typed === undefined
          ) {
            parkedLeadTurns.set(node.id, {
              adapter,
              input,
              sessionId: capturedSessionId,
              endedAt: Date.now(),
              promptCacheTtlMs,
              contextTokens: lastContextTokens,
            });
          } else {
            parkedLeadTurns.delete(node.id);
          }
        }
        return {
          outcome: finalOutcome,
          finalText: text,
          sessionId: capturedSessionId,
          reading: {
            tokens: lastContextTokens,
            window: windowOutdated()
              ? null
              : (lastWindowTokens ?? this.partials.windowFor(runId, ownerKey)),
          },
          firstTokens: firstContextTokens,
          sessionKey,
          error: lastError,
          untrustedFolder: refusedFolder,
          startRefused,
          madeToolCalls,
          ranOn,
          promptCacheTtlMs,
          typed:
            extras.typed === undefined ? null : { ...extras.typed, compacted },
        };
      };
      /**
       * Close the cards THIS turn left unanswered, and release the blockers
       * they held — for a settle path to call when the turn ends while its member
       * still has OTHER live turns, where the member-wide sweep does not run.
       *
       * Each such card is dead the moment its turn settles: its buttons answer
       * the settled turn's handle, which refuses the write, and a request the
       * CLI still holds is offered to the next turn as a card of its own. Left
       * in place, the card stayed on screen answering into nothing, and its
       * blocker kept every question this member's own callees parked
       * TTL-suspended until the member's LAST turn ended — so a callee that was
       * itself a caller could never time its callees' questions out while any
       * other call to it was running.
       *
       * The same two halves as `sweepApprovals`: the registry and the broker
       * are released now, synchronously, and the rows are written by the
       * returned work on the chain.
       */
      const retireCards = (): (() => Promise<void>) => {
        return closeCards((card) => !card.betweenTurns);
      };
      return { handle, finish, endedAs, retireCards };
    };

    /**
     * Compact one conversation right after the turn that filled it, while the
     * unit that owns its session key still holds it — so nothing else can open
     * a turn on that key meanwhile: a callee's call is still active
     * (`THREAD_BUSY`), and a member's own turn is still retained and unsettled.
     * The member's settle, and a sync caller's result, simply wait for it.
     *
     * NEVER called from inside `enqueue`: the compaction's own events are
     * enqueued, and awaiting them from a queued callback would wait forever.
     *
     * `onStart` fires only when a compaction actually begins, which is what
     * lets a member's settle path mark it busy for exactly that long.
     */
    /**
     * How many delegates ONE call launched that its transcript still declares
     * out — read on the write chain, so every row the turn produced has landed.
     * A read that fails
     * answers 0: it only decides whether the caller is WARNED, and must never
     * cost the call its result.
     */
    const delegatesOutOfCall = (callId: string): Promise<number> =>
      new Promise((resolve) => {
        enqueue(async () => {
          try {
            resolve(
              strandedDelegates(
                await this.itemDao.subagentInfoRows(runId, em),
              ).filter((delegate) => delegate.callId === callId).length,
            );
          } catch {
            resolve(0);
          }
        });
      });

    /**
     * The commands a callee CONVERSATION detached that its transcript still
     * declares running, oldest first, each with the call it was started in and
     * the words its tool call ran it with (null where those were never
     * recorded). An earlier call's count: a continued thread answers in the
     * same kept process, so what its first call started is still the thread's
     * — and a continuation resumed in a fresh process finds none open, since
     * the old process's exit wrote their closes. A call settling closes none
     * of them; they end only with the process. Read on the write chain, and a
     * failed read answers none, for the reason {@link delegatesOutOfCall}
     * gives.
     */
    const shellsOutOfConversation = (
      memberId: string,
      callId: string,
      conversationId: string,
    ): Promise<ShellStillOut[]> =>
      new Promise((resolve) => {
        enqueue(async () => {
          try {
            // The call settling now is not recorded on its thread yet.
            const calls = new Set([
              callId,
              ...this.callBroker.recordedCallsOf(runId, conversationId),
            ]);
            const shells = strandedShells(
              await this.itemDao.shellRows(runId, em),
            ).filter(
              (shell): shell is StrandedShell & { callId: string } =>
                shell.memberId === memberId &&
                shell.callId !== null &&
                calls.has(shell.callId),
            );
            const launching = await this.itemDao.toolCallsByIds(
              runId,
              shells.flatMap((shell) =>
                shell.toolCallId === null ? [] : [shell.toolCallId],
              ),
              em,
            );
            resolve(
              shells.map((shell) => {
                const call = launchingCallOf(shell, launching);
                return {
                  command:
                    call === undefined ? null : shellCommandOf(call.payload),
                  callId: shell.callId,
                };
              }),
            );
          } catch (err) {
            this.logger.warn(
              `team run ${runId} call ${callId}: the read of commands left running failed, so its result names none: ${err instanceof Error ? err.message : String(err)}`,
            );
            resolve([]);
          }
        });
      });

    /** A carried compaction's summary takes the place of the session it summarised. */
    const commitSummary = (
      memberId: string,
      sessionKey: string,
      callId: string | null,
      summary: string,
    ): void => {
      this.carriedSummaries.set(sessionKey, summary);
      this.sessions.retire(sessionKey, 'its conversation was compacted');
      enqueue(async () => {
        // The CONVERSATION's figure: a call's own row for a callee, the
        // member's for its own conversation — never the other one.
        await (
          callId === null
            ? this.nodeStateDao.forgetContext(runId, memberId, em)
            : this.callContextDao.forgetContext(runId, callId, em)
        ).catch(() => {});
      });
    };

    const settleTypedCompaction = async (
      node: TeamMember,
      turn: NodeTurnResult,
      { command, summarised, compacted }: NonNullable<NodeTurnResult['typed']>,
    ): Promise<void> => {
      const summary = turn.finalText?.trim() ?? '';
      const completed = turn.outcome === 'completed';
      if (!completed || (command.replacesSession && summary === '')) {
        enqueue(async () => {
          await persistItem(node.id, 'system', null, {
            message: abandonedCompactionNotice(command.name, completed),
            severity: 'warning',
            nodeId: node.id,
          }).catch(() => {});
        });
        return;
      }
      if (command.replacesSession) {
        commitSummary(node.id, turn.sessionKey, null, summary);
        await summarised();
      }
      if (command.replacesSession || compacted) {
        this.compactionBaselines.set(turn.sessionKey, 'pending');
        compactedLeads.add(node.id);
      }
    };

    const compactIfDue = async (
      node: TeamMember,
      turn: NodeTurnResult,
      callContext:
        | {
            callId: string;
            conversationId: string;
            poolMember?: number;
            folder?: string;
          }
        | undefined,
      onStart: () => void,
    ): Promise<void> => {
      let compactingRows: string | null = null;
      try {
        if (turn.typed !== null) {
          compactingRows = this.compactingRowsKey({ nodeId: node.id });
          this.noteCompacting(runId, callerKey(node.id, null), false);
          await settleTypedCompaction(node, turn, turn.typed);
          return;
        }
        const percent = node.autoCompactPercent ?? null;
        const command = this.adapterFor(node.agent).geniroCommandFor(
          AUTO_COMPACT_COMMAND,
        );
        if (
          percent === null ||
          command === null ||
          turn.outcome !== 'completed' ||
          cancelRequested ||
          // A pass that is over refuses — unless the run is AWAKE for work its
          // own agents started (`reopenRun`), which is where a call-driven
          // team spends nearly all of its life: the Manager dispatches,
          // ends its turn, and every call after that wakes the run. Refusing
          // there meant the rule never ran for a CLI with no in-turn control of
          // its own, nor for a claude member's first turn before its window is
          // known.
          (runFinished && !reopened)
        ) {
          return;
        }
        let baseline = this.compactionBaselines.get(turn.sessionKey);
        if (baseline === 'pending') {
          // What the compaction left behind is the conversation's size at the
          // START of the next turn, never at its end: a long turn that regrew
          // past the threshold was measured as its own baseline, so it had to
          // grow a further tenth of the window before it compacted again.
          const opening = turn.firstTokens ?? turn.reading.tokens;
          if (opening === null) {
            return;
          }
          baseline = opening;
          this.compactionBaselines.set(turn.sessionKey, opening);
        }
        if (!autoCompactDue(percent, turn.reading, baseline ?? null)) {
          return;
        }
        onStart();
        const owner = {
          nodeId: node.id,
          ...(callContext ? { callId: callContext.callId } : {}),
        };
        /**
         * The line explaining the compaction, written ONLY once one has
         * actually happened — the chat path's own rule
         * (`ChatService.autoCompactIfDue` writes it after `/compact` has taken
         * the run), and this path did the opposite.
         *
         * REPORTED as auto-compact "not working", and reconstructed from the
         * reporter's run `8ad93b70`: the row said `Context reached the 80%
         * auto-compact threshold (84% — 840k of 1000k tokens) — compacting the
         * conversation` at seq 2121, five milliseconds after the previous
         * turn's end, and no compaction ever followed it. So the transcript
         * claimed a compaction that did not happen, which is the half of the
         * defect the user could see.
         */
        const sayCompacted = (): void => {
          enqueue(async () => {
            await persistItem(node.id, 'system', null, {
              message: autoCompactNotice(percent, turn.reading),
              severity: 'info',
              ...owner,
            }).catch(() => {});
          });
        };
        /** Said instead when the turn ran and the conversation did not shrink. */
        const sayNotCompacted = (why: string): void => {
          enqueue(async () => {
            await persistItem(node.id, 'system', null, {
              message: `Automatic compaction did not take — ${why}. The conversation was left as it was, and it will be tried again after the next turn.`,
              severity: 'warning',
              ...owner,
            }).catch(() => {});
          });
        };
        const compactingCaller = callerKey(
          node.id,
          callContext?.conversationId ?? null,
        );
        this.noteCompacting(runId, compactingCaller, true);
        compactingRows = this.compactingRowsKey(owner);
        if (compactingRows !== null) {
          this.noteCompactingRows(runId, compactingRows, true);
        }
        let result: NodeTurnResult;
        try {
          const compaction = await beginAgentTurn(
            node,
            command.prompt,
            callContext
              ? { ...callContext, resumeSessionId: turn.sessionId }
              : undefined,
            {
              ...(callContext ? {} : { resumeSessionId: turn.sessionId }),
              compaction: true,
              compactionNotice: autoCompactNotice(percent, turn.reading),
            },
          );
          compactionHandles.add(compaction.handle);
          try {
            await compaction.handle.done;
            await drained();
          } finally {
            compactionHandles.delete(compaction.handle);
          }
          result = compaction.finish();
        } finally {
          this.noteCompacting(runId, compactingCaller, false);
        }
        if (result.outcome !== 'completed') {
          // Stopped or failed: nothing shrank, so the rule stays armed.
          return;
        }
        if (command.replacesSession) {
          const summary = result.finalText?.trim() ?? '';
          if (summary === '') {
            enqueue(async () => {
              await persistItem(node.id, 'system', null, {
                message:
                  'Automatic compaction produced no summary — the conversation was left as it was.',
                severity: 'warning',
                ...owner,
              }).catch(() => {});
            });
            return;
          }
          commitSummary(
            node.id,
            turn.sessionKey,
            callContext?.callId ?? null,
            summary,
          );
        } else {
          /**
           * A CLI that compacts IN PLACE has to be checked, because a turn
           * that "completed" is not a compaction — it is only a turn that
           * ended.
           *
           * MEASURED on run `8ad93b70`: the `/compact` reached the model as
           * ordinary text and it answered in prose, writing a message headed
           * `## State at compaction`, running three shell commands, and leaving
           * the window at 847,339 tokens against the 840k it started from. The
           * CLI's own compaction never ran and no compaction marker was ever
           * written. The likeliest reason is that the process was mid
           * CONTINUATION of its own — that engineer had background work
           * (`shell_info` three rows earlier), and a turn opened on a process
           * already working is delivered as a mid-turn follow-up, where a
           * leading slash command is not expanded.
           *
           * Nothing on the wire announces that, so this does not try to predict
           * it: it checks the one thing a compaction is FOR. The window must
           * have shrunk. An unshrunk window, or a turn that reported no reading
           * at all, is not a compaction — and both leave the rule ARMED, which
           * is what turns the failure into one wasted turn instead of a run.
           *
           * Because without this the failure DISARMED the feature: the baseline
           * below was set anyway, the next turn recorded ~847k as what the
           * compaction had left behind, and at a 1M window the next trigger
           * moved to ~94.7% — so nothing compacted again for the rest of that
           * run, under a transcript line saying one had.
           */
          const before = turn.reading.tokens;
          const after = result.reading.tokens;
          if (before === null || after === null) {
            sayNotCompacted('the agent reported no context reading for it');
            return;
          }
          if (after >= before) {
            sayNotCompacted(
              `the conversation did not shrink (${after} tokens against ${before} before it)`,
            );
            return;
          }
          sayCompacted();
        }
        this.compactionBaselines.set(turn.sessionKey, 'pending');
      } catch (err) {
        this.logger.warn(
          `team run ${runId} member ${node.id} auto-compaction failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        const written = compactingRows;
        if (written !== null) {
          enqueue(async () => {
            this.noteCompactingRows(runId, written, false);
          });
        }
      }
    };

    /**
     * A lead whose own turn failed on a usage limit, its pool spent: promise to
     * start it again at the reset the CLI named, beside the way on of moving it
     * to another profile or model.
     */
    const promiseResetAfterLimit = (
      node: TeamMember,
      turn: NodeTurnResult,
    ): void => {
      // A compaction carries no work on, so it promises none.
      if (
        turn.outcome !== 'failed' ||
        turn.typed !== null ||
        !leadIds.has(node.id)
      ) {
        return;
      }
      const failure = readCalleeFailure(turn.error, (message) =>
        this.adapterFor(node.agent).failureFrom(message),
      );
      if (
        failure.failureClass !== 'rate_limited' ||
        failure.resetsAt === null
      ) {
        return;
      }
      this.callBroker.promiseOwnTurnReset(
        runId,
        node.id,
        node.name ?? node.id,
        failure.resetsAt,
      );
    };

    /** A member's own conversation for a session that lacks it, less the results its prompt carries or its next wake will bring. */
    const ownHistory = async (
      memberId: string,
      carried: ReadonlySet<string> | undefined,
    ): Promise<Item[]> =>
      (await this.itemDao.nodePoolContextRows(runId, memberId, em)).filter(
        (row) => {
          const callId =
            asString(asRecord(parseJsonColumn(row.payload))?.callId) ?? '';
          return (
            row.kind !== 'call_result' ||
            !(carried?.has(callId) || this.callBroker.owesResult(runId, callId))
          );
        },
      );

    /** Whether the member's account holds no session of its conversation yet. */
    const owesHistory = (memberId: string): boolean =>
      sessionMoves.has(memberId) || nodePoolExcerpts.has(memberId);

    /**
     * The turn carrying out a `/compact` the user sent. It summarises the
     * conversation where it is held: no pool member is picked or handed on,
     * and no promised continue is called off.
     */
    const beginTypedCompaction = async (
      node: TeamMember,
      holder: TeamMember,
      command: AgentGeniroCommand,
      extras: {
        resumeSessionId?: string | null;
        images?: TurnImage[];
        messageId?: string;
        said?: readonly UserOpening[];
        unsent?: string | null;
        trustedFolder?: string;
        carried?: ReadonlySet<string>;
      },
    ): Promise<Awaited<ReturnType<typeof beginAgentTurn>>> => {
      const sessionKey = nodeSessionKey(runId, node.id);
      const moved = sessionMoves.has(node.id);
      // Its account holds no session of it yet, so the summary is made from
      // the history it is owed. Only a replaced session gets here owing one.
      const historyOwed = owesHistory(node.id);
      let prompt = command.prompt;
      if (historyOwed) {
        const history = await ownHistory(node.id, extras.carried);
        if (history.length > 0) {
          prompt = nodePoolHandOffPrompt(
            prompt,
            node.id,
            history,
            moved ? SETTINGS_MOVE_TRANSCRIPT_LEAD : undefined,
          );
        }
      }
      if (moved) {
        this.sessions.retire(
          sessionKey,
          'its CLI or profile changed for this run',
        );
      }
      const summarised = async (): Promise<void> => {
        nodePoolExcerpts.delete(node.id);
        if (sessionMoves.delete(node.id)) {
          await this.nodeStateDao.takeSessionMove(runId, node.id, true, em);
        }
      };
      // A compacting agent takes no message, and its rows are housekeeping.
      const caller = callerKey(node.id, null);
      const rows = this.compactingRowsKey({ nodeId: node.id });
      compactingNodes.add(node.id);
      this.noteCompacting(runId, caller, true);
      if (rows !== null) {
        this.noteCompactingRows(runId, rows, true);
      }
      const poolMember =
        holder === node ? undefined : (nodePoolMembers.get(node.id) ?? 1);
      try {
        conversationNodes.set(node.id, holder);
        persistTurnStart(holder, sessionKey);
        return await beginAgentTurn(holder, prompt, undefined, {
          ...extras,
          resumeSessionId: historyOwed ? null : extras.resumeSessionId,
          ...(poolMember === undefined ? {} : { poolMember }),
          compaction: true,
          typed: { command, summarised },
        });
      } catch (err) {
        compactingNodes.delete(node.id);
        this.noteCompacting(runId, caller, false);
        if (rows !== null) {
          this.noteCompactingRows(runId, rows, false);
        }
        throw err;
      }
    };

    /** One member turn keeps its pass slot and caller identity across attempts. */
    const beginNodeTurn = async (
      node: TeamMember,
      prompt: string,
      extras: {
        resumeSessionId?: string | null;
        images?: TurnImage[];
        messageId?: string;
        said?: readonly UserOpening[];
        unsent?: string | null;
        trustedFolder?: string;
        onPromptTaken?: () => void;
        onPromptSent?: () => void;
        /** The results `prompt` hands over, as `WakeResults` names them. */
        carried?: ReadonlySet<string>;
      },
    ): Promise<Awaited<ReturnType<typeof beginAgentTurn>>> => {
      const sessionKey = nodeSessionKey(runId, node.id);
      const holder = node.pool?.length
        ? (poolMemberNode(node, nodePoolMembers.get(node.id) ?? 1) ?? node)
        : node;
      const command = this.adapterFor(holder.agent).geniroCommandFor(prompt);
      // A CLI compacting in place needs its session, which the path below
      // carries over to a new account before handing it the command.
      if (
        command !== null &&
        (command.replacesSession || !owesHistory(node.id))
      ) {
        return beginTypedCompaction(node, holder, command, extras);
      }
      this.callBroker.dropOwnTurnReset(runId, node.id);
      const movedFrom = sessionMoves.get(node.id);
      if (movedFrom !== undefined) {
        sessionMoves.delete(node.id);
        const to = accountOf(node);
        const sessionId = extras.resumeSessionId ?? null;
        this.sessions.retire(
          sessionKey,
          'its CLI or profile changed for this run',
        );
        this.compactionBaselines.delete(sessionKey);
        let fresh = !sameAccount(movedFrom, to);
        if (fresh && sessionId !== null && movedFrom.agent === to.agent) {
          const carried = await this.adapterFor(
            to.agent,
          ).carrySessionToConfigDir({
            sessionId,
            from: movedFrom.configDir,
            to: to.configDir,
          });
          if (carried.carried) {
            fresh = false;
          } else {
            const row = {
              severity: 'info',
              message: sessionCarryFailedNotice(
                node.name ?? node.id,
                carried.reason,
              ),
            };
            enqueue(async () => {
              await persistItem(node.id, 'system', null, row);
            });
          }
        }
        await this.nodeStateDao.takeSessionMove(runId, node.id, fresh, em);
        nodeWindows.delete(node.id);
        if (fresh) {
          nodeSessionIds.delete(node.id);
          resumeSessions.delete(node.id);
          nodePoolExcerpts.delete(node.id);
          const history = await ownHistory(node.id, extras.carried);
          if (sessionId !== null || history.length > 0) {
            prompt = nodePoolHandOffPrompt(
              prompt,
              node.id,
              history,
              SETTINGS_MOVE_TRANSCRIPT_LEAD,
            );
          }
          extras = { ...extras, resumeSessionId: null };
        }
      }
      if (!node.pool?.length) {
        persistTurnStart(node, sessionKey);
        return beginAgentTurn(node, prompt, undefined, extras);
      }
      const cooldowns = this.callBroker.poolCooldowns;
      const held = nodePoolMembers.get(node.id) ?? 1;
      const choice = this.takePoolChoice(runId, node);
      const wasPinned = nodePoolPins.has(node.id);
      const excerptOwed = nodePoolExcerpts.delete(node.id);
      const heldSessionId = excerptOwed
        ? null
        : (extras.resumeSessionId ?? null);
      const heldWindow = nodeWindows.get(node.id);
      const heldBaseline = this.compactionBaselines.get(sessionKey);
      const site = { cwd, runId, memberId: node.id };
      const { standings, proven, order } = cooldowns.order(node, site);
      const start =
        choice ??
        (wasPinned
          ? held
          : conversationStartMember({
              standings,
              proven,
              order,
              held,
              hasSession: heldSessionId !== null,
              holdsWork: this.sessions.holdsWorkFor(sessionKey),
            }));
      const attempts = poolAttempts(node, [
        start,
        ...order.filter((member) => member !== start),
      ]);
      let index = 0;
      let stopped = false;
      let currentPrompt = prompt;
      let resumeSessionId = heldSessionId;
      /** Whether any attempt of this turn so far made a tool call. */
      let turnDidWork = false;
      let finalResult: NodeTurnResult | null = null;
      const failureOf = (turn: NodeTurnResult): CalleeTurnOutcome => ({
        status: turn.outcome === 'skipped' ? 'failed' : turn.outcome,
        finalText: turn.finalText,
        sessionId: turn.sessionId,
        ...readCalleeFailure(turn.error, (message) =>
          this.adapterFor(attempts[index]!.node.agent).failureFrom(message),
        ),
        ...(turn.startRefused ? { startRefused: true } : {}),
      });
      /**
       * Move the member's conversation to member `to`: its session belongs to
       * the account it was opened on, so the next attempt starts a fresh one,
       * and the row records which member now holds the member for later passes.
       */
      /** Write `row` on the pass's chain, after `before`, and wait for it. */
      const recordOnChain = (
        row: Record<string, unknown>,
        before?: () => Promise<void>,
      ): Promise<void> =>
        new Promise<void>((resolve, reject) => {
          enqueue(async () => {
            try {
              await before?.();
              await persistItem(node.id, 'system', null, row);
              resolve();
            } catch (err) {
              reject(err);
            }
          });
        });
      const moveConversation = async (
        from: number,
        to: number,
        previousSessionId: string | null,
        message: string,
        retireReason: string,
        recordRetired?: () => Promise<void>,
        pinnedByUser = false,
        ranOn: TurnAccount | null = null,
      ): Promise<void> => {
        this.sessions.retire(sessionKey, retireReason);
        nodeSessionIds.delete(node.id);
        resumeSessions.delete(node.id);
        nodeWindows.delete(node.id);
        this.compactionBaselines.delete(sessionKey);
        await recordOnChain(
          nodePoolHandOffRow({
            member: to,
            fromMember: from,
            previousSessionId,
            message,
            pinnedByUser,
            ranOn,
          }),
          async () => {
            await recordRetired?.();
            await this.nodeStateDao.clearConversation(runId, node.id, em);
          },
        );
        nodePoolMembers.set(node.id, to);
        if (pinnedByUser) {
          nodePoolPins.add(node.id);
        } else {
          nodePoolPins.delete(node.id);
        }
      };
      const handOn = async (
        outcome: CalleeTurnOutcome,
        madeToolCalls: boolean,
        ranOn: TurnAccount | null,
        retireCards?: () => () => Promise<void>,
      ): Promise<void> => {
        const from = attempts[index]!;
        turnDidWork ||= madeToolCalls;
        cooldowns.record(from.node, site, outcome, true);
        const keychainRefused = await this.keychainRefusedFor(
          from.node,
          outcome,
          stopSignal.signal,
        );
        if (stopped || cancelRequested) {
          throw new Error(STOPPED_BEFORE_LAUNCH);
        }
        const next = attempts[++index]!;
        // Keep the caller retained: its asynchronous calls must still wake
        // this member, and must not be orphaned between accounts.
        const recordRetired = retireCards?.();
        await moveConversation(
          from.member,
          next.member,
          outcome.sessionId,
          poolHandOffNotice(
            node.name ?? node.id,
            from.member,
            next,
            outcome,
            'turn',
            null,
            keychainRefused,
          ),
          'its turn was handed to another pool member',
          recordRetired,
          false,
          ranOn,
        );
        // Back on the member the conversation left before this turn: its own
        // session still holds everything, so it resumes rather than starts
        // over from a transcript excerpt — unless an attempt of this turn
        // already did work, which that session never saw.
        if (next.member === held && heldSessionId !== null && !turnDidWork) {
          resumeSessionId = heldSessionId;
          currentPrompt = prompt;
          if (heldWindow !== undefined) {
            nodeWindows.set(node.id, heldWindow);
          }
          if (heldBaseline !== undefined) {
            this.compactionBaselines.set(sessionKey, heldBaseline);
          }
          return;
        }
        resumeSessionId = null;
        currentPrompt = nodePoolHandOffPrompt(
          prompt,
          node.id,
          await ownHistory(node.id, extras.carried),
        );
      };
      const startAttempt = async (): Promise<
        Awaited<ReturnType<typeof beginAgentTurn>>
      > => {
        for (;;) {
          if (stopped || cancelRequested) {
            throw new Error(STOPPED_BEFORE_LAUNCH);
          }
          const attempt = attempts[index]!;
          conversationNodes.set(node.id, attempt.node);
          persistTurnStart(attempt.node, sessionKey, null, {
            stamp: attempt.node,
            announce: index === 0,
          });
          try {
            return await beginAgentTurn(
              attempt.node,
              currentPrompt,
              undefined,
              {
                ...extras,
                poolMember: attempt.member,
                resumeSessionId,
              },
            );
          } catch (err) {
            if (
              stopped ||
              cancelRequested ||
              index === attempts.length - 1 ||
              isFolderGone(cwd)
            ) {
              throw err;
            }
            await handOn(
              {
                status: 'failed',
                finalText: null,
                sessionId: null,
                ...geniroSideFailure(
                  `turn start failed: ${err instanceof Error ? err.message : String(err)}`,
                ),
              },
              false,
              null,
            );
          }
        }
      };
      const nodeName = node.name ?? node.id;
      if (start !== held) {
        await moveConversation(
          held,
          start,
          heldSessionId,
          choice !== null
            ? poolSwitchNotice(nodeName, attempts[0]!, true)
            : poolMoveNotice(nodeName, held, attempts[0]!),
          choice !== null
            ? 'the user moved its conversation to another pool member'
            : 'its conversation moved to another pool member',
          undefined,
          choice !== null,
        );
      } else if (choice !== null && !wasPinned) {
        await recordOnChain(
          nodePoolHandOffRow({
            member: held,
            fromMember: held,
            previousSessionId: null,
            message: poolSwitchNotice(nodeName, attempts[0]!, false),
            pinnedByUser: true,
            ranOn: null,
          }),
        );
        nodePoolPins.add(node.id);
      }
      if (excerptOwed || (start !== held && heldSessionId !== null)) {
        currentPrompt = nodePoolHandOffPrompt(
          prompt,
          node.id,
          await ownHistory(node.id, extras.carried),
        );
        resumeSessionId = null;
      }
      let current = await startAttempt();
      const done = (async (): Promise<void> => {
        for (;;) {
          await current.handle.done;
          await drained();
          const turn = current.finish();
          const outcome = failureOf(turn);
          if (
            stopped ||
            cancelRequested ||
            index === attempts.length - 1 ||
            !fallsThroughPool(outcome, turn.madeToolCalls, isFolderGone(cwd))
          ) {
            cooldowns.record(attempts[index]!.node, site, outcome, false);
            finalResult = turn;
            return;
          }
          try {
            await handOn(
              outcome,
              turn.madeToolCalls,
              turn.ranOn,
              current.retireCards,
            );
            current = await startAttempt();
          } catch (err) {
            finalResult = {
              ...turn,
              outcome: cancelRequested || stopped ? 'cancelled' : 'failed',
              error: `turn start failed: ${err instanceof Error ? err.message : String(err)}`,
              finalText: null,
              sessionId: null,
            };
            return;
          }
        }
      })();
      return {
        handle: {
          done,
          cancel: () => {
            stopped = true;
            current.handle.cancel();
          },
          respondApproval: (...args) => current.handle.respondApproval(...args),
          sendUserMessage: (message) => current.handle.sendUserMessage(message),
          subagentsAFollowUpCancels: () =>
            current.handle.subagentsAFollowUpCancels?.() ?? 0,
          attributableDelegate: () => current.handle.attributableDelegate(),
          setApprovalMode: (mode) => current.handle.setApprovalMode(mode),
        },
        finish: () => finalResult ?? current.finish(),
        endedAs: () => finalResult?.outcome ?? current.endedAs(),
        retireCards: () => current.retireCards(),
      };
    };

    /** Why a turn never reached its CLI, or undefined for a Stop. */
    const startFailure = (err: unknown): string | undefined =>
      cancelRequested
        ? undefined
        : err instanceof Error
          ? err.message
          : String(err);
    const endingFailure = (turn: NodeTurnResult): string | undefined =>
      turn.outcome === 'cancelled' ? undefined : (turn.error ?? undefined);

    const launchNode = async (node: TeamMember): Promise<void> => {
      startingPassMembers.add(node.id);
      markRootWorking(node.id, true);

      const prompt = seedPrompt;
      const opening = node.id === run.lead ? run.restart?.opening : undefined;
      if (
        node.id === run.lead &&
        this.terminals?.owes(nodeSessionKey(runId, node.id))
      ) {
        waitedOpenings.set(node.id, run.seedMessages ?? []);
      }
      retainNodeTurn(node.id);
      retainConversation(node.id);
      // A synchronous throw out of beginAgentTurn (e.g. prepareTurn's
      // config-file write fails) must settle THIS member as failed and keep the
      // pass going — drive()/startRun promise "never throws", and letting it
      // escape would leave the aggregate handle registered but never settling.
      let handle: AgentTurnHandle;
      let finish: () => NodeTurnResult;
      let retireCards: () => () => Promise<void>;
      try {
        ({ handle, finish, retireCards } = await beginNodeTurn(node, prompt, {
          // An earlier pass of this run left this member a conversation; a
          // follow-up's pass carries it on rather than starting it over.
          resumeSessionId: resumeSessions.get(node.id) ?? null,
          ...(node.id === run.lead
            ? {
                images: run.seedImages,
                messageId: run.seedMessageId,
                said: run.seedMessages,
                unsent: run.restart?.unsent,
              }
            : {}),
          onPromptTaken: opening?.onStarted,
          onPromptSent: opening?.onStarted,
          ...(run.restart?.trustedFolder !== undefined
            ? { trustedFolder: run.restart.trustedFolder }
            : {}),
        }));
      } catch (err) {
        dropWaitedOpening(node.id);
        startingPassMembers.delete(node.id);
        markRootWorking(node.id, false);
        opening?.onNotStarted(startFailure(err));
        // Gated like the three sibling settle paths (:1193, and the two cancel
        // routes): a member can hold live CALLEE turns alongside its own
        // turn — which is why `liveTurnsByNode` exists at all — so sweeping
        // unconditionally here would mark a still-answerable card unanswerable
        // and drain a live caller's parked questions, because an unrelated
        // turn failed to spawn.
        const lastTurn = releaseNodeTurn(node.id);
        const recordSwept = lastTurn ? sweepApprovals(node.id) : null;
        endConversationTurn(node.id);
        const outcome = cancelRequested ? 'cancelled' : 'failed';
        settled.set(node.id, outcome);
        endStart(node.id);
        enqueue(async () => {
          await recordSwept?.();
          if (!leftForBoot()) {
            await this.nodeStateDao
              .setStatus(
                runId,
                node.id,
                {
                  status: outcome,
                  endedAt: Date.now(),
                  error:
                    outcome === 'failed'
                      ? `turn start failed: ${err instanceof Error ? err.message : String(err)}`
                      : null,
                },
                em,
              )
              .catch(() => {});
            await persistItem(node.id, 'status', null, {
              nodeId: node.id,
              status: outcome,
            }).catch(() => {});
          }
          schedule();
        });
        return;
      }
      waitedOpenings.delete(node.id);
      startingPassMembers.delete(node.id);
      runningHandles.set(node.id, handle);
      endStart(node.id);

      void handle.done.then(async () => {
        // Compacted BEFORE the settle, while this turn still owns the member's
        // session key — see `compactIfDue`.
        await drained();
        const settledTurn = finish();
        await compactIfDue(
          conversationNodes.get(node.id) ?? node,
          settledTurn,
          undefined,
          () => {
            compactingNodes.add(node.id);
          },
        );
        enqueue(async () => {
          // Other turns of this member may live on, and then the member-wide sweep
          // does not run — but THIS turn's cards are dead all the same.
          const recordSwept = releaseNodeTurn(node.id)
            ? sweepApprovals(node.id)
            : retireCards();
          opening?.onNotStarted(endingFailure(settledTurn));
          // Ahead of the drain, which keeps a question open for a caller this
          // promise will start again.
          promiseResetAfterLimit(node, settledTurn);
          // What this conversation's callees left it is drained to it now:
          // woken for, or orphaned when it was already told.
          endConversationTurn(node.id);
          await recordSwept();
          runningHandles.delete(node.id);
          const { outcome } = finish();
          try {
            if (outcome === 'completed' || !leftForBoot()) {
              await this.nodeStateDao.setStatus(
                runId,
                node.id,
                {
                  status: outcome,
                  endedAt: Date.now(),
                  error: outcome === 'failed' ? 'member turn failed' : null,
                },
                em,
              );
              await persistItem(node.id, 'status', null, {
                nodeId: node.id,
                status: outcome,
              });
            }
            settled.set(node.id, outcome);
          } catch (err) {
            persistenceFailed = true;
            this.writeFailures?.note(runId, err);
            settled.set(node.id, 'failed');
            const message = `member bookkeeping failed: ${err instanceof Error ? err.message : String(err)}`;
            await this.nodeStateDao
              .setStatus(
                runId,
                node.id,
                {
                  status: 'failed',
                  endedAt: Date.now(),
                  error: message,
                },
                em,
              )
              .catch((statusErr: unknown) => {
                this.logger.error(
                  `team run ${runId} member ${node.id} failure-status write failed: ${statusErr instanceof Error ? statusErr.message : String(statusErr)}`,
                );
              });
            await persistItem(node.id, 'status', null, {
              nodeId: node.id,
              status: 'failed',
              error: message,
            }).catch((itemErr: unknown) => {
              this.logger.error(
                `team run ${runId} member ${node.id} failure item write failed: ${itemErr instanceof Error ? itemErr.message : String(itemErr)}`,
              );
            });
          } finally {
            // The pass must continue even if this member's bookkeeping write
            // throws — schedule() is the only path that enqueues the run
            // finalizer (always AFTER any skip writes, so the run-level
            // turn_complete stays last).
            compactingNodes.delete(node.id);
            // Scheduled FIRST, so the pass moving on never reads as idle; and
            // after `settled`, so a message arriving on a real idle announce
            // finds the root settled, not "still starting".
            schedule();
            enqueue(async () => {
              // Already idle once the pass rolled up, whose settle said the words.
              if (this.workingRoots.get(runId)?.has(node.id) === true) {
                markRootWorking(
                  node.id,
                  false,
                  false,
                  await this.endingWords(
                    runId,
                    outcome,
                    compactedLeads.has(node.id),
                  ),
                );
              }
            });
          }
        });
      });
    };

    const cancelledOutcome: CalleeTurnOutcome = {
      status: 'cancelled',
      finalText: null,
      error: 'run cancelled',
      // A cancel is not a failure, so it carries no class: the broker answers a
      // cancelled call with CALLEE_CANCELLED and never reads these.
      failureClass: null,
      resetsAt: null,
      sessionId: null,
    };

    /**
     * A call the CALLER stopped, before its turn ever ran. Told apart from the
     * run's own cancel in wording alone — the broker stamps the reason the
     * caller gave onto the envelope it finally hands back.
     */
    const callerCancelledOutcome: CalleeTurnOutcome = {
      status: 'cancelled',
      finalText: null,
      error: 'cancelled by the calling agent',
      failureClass: null,
      resetsAt: null,
      sessionId: null,
    };

    /**
     * A call that reached this pass after a follow-up message had claimed the
     * run for its next one — see `supersededByNextPass`. Nothing ran, so it is
     * geniro's own side and the caller's right move is to make it again: by
     * then the next pass serves the call surface.
     */
    const supersededOutcome: CalleeTurnOutcome = {
      status: 'failed',
      finalText: null,
      ...geniroSideFailure(
        'a new message to this run was starting its next pass as this call arrived, so the call did not run — make it again',
      ),
      sessionId: null,
    };

    /**
     * The ending a HELD call writes when it is let go without another turn —
     * nothing left to integrate, or stopped while it waited: the member's
     * status and its row, which the turn that held the call did not write,
     * then the settle the broker wakes the caller on.
     */
    const settleHeldCall = (
      callee: TeamMember,
      callId: string,
      outcome: CalleeTurnOutcome,
      /** User messages accepted for the turn that will now never run. */
      undelivered: readonly string[] = [],
    ): Promise<CalleeTurnOutcome> =>
      new Promise((resolve) => {
        enqueue(async () => {
          try {
            // Shown as sent when they were accepted; said here that no turn
            // read them, as the broker says of a caller's queued messages.
            for (const message of undelivered) {
              await persistItem(callee.id, 'system', null, {
                callId,
                severity: 'info',
                message: `Not delivered — ${callee.name ?? callee.id}'s call was stopped before the turn that would have read it: ${message}`,
              });
            }
            if (outcome.status !== 'completed' && leftForBoot()) {
              return;
            }
            await this.nodeStateDao.setStatus(
              runId,
              callee.id,
              {
                status: outcome.status,
                endedAt: Date.now(),
                error:
                  outcome.status === 'failed' ? 'member turn failed' : null,
              },
              em,
            );
            await endStretchInCall(callee.id, callId);
            await persistItem(callee.id, 'status', null, {
              nodeId: callee.id,
              status: outcome.status,
              callId,
            });
          } catch (err) {
            this.logger.warn(
              `team run ${runId} held call ${callId} bookkeeping failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          } finally {
            this.callBroker.noteCalleeSettling(runId, callId, outcome);
            resolve(outcome);
          }
        });
      });

    /** `outcome` answering with what the callee reported by itself after its turn, when it did. */
    const withStretchReport = (
      callId: string,
      outcome: CalleeTurnOutcome,
    ): CalleeTurnOutcome => {
      const report = this.callBroker.stretchReportOf(runId, callId);
      return report === null || outcome.status !== 'completed'
        ? outcome
        : {
            ...outcome,
            finalText: report,
            ...(outcome.finalText ? { earlierText: outcome.finalText } : {}),
          };
    };

    /**
     * One fresh callee turn per CallBroker call. Items stream under the
     * CALLEE's nodeId and the node_state row is upserted per call (the latest
     * call wins). Resolves only after the turn's bookkeeping drained through
     * the write chain — a sync caller's envelope must not outrun the items it
     * summarizes.
     *
     * Every turn, at any depth, is counted against the run's active-turn cap
     * (`activeTurns`) while it works. A fresh one waits for room; a `wake`
     * starts at once, as does a held call's wake below.
     */
    const launchCalleeTurn = async (
      callee: TeamMember,
      brief: string,
      callId: string,
      resumeSessionId: string | null,
      conversationId: string,
      {
        pool,
        wake,
        folder,
        trustedFolder,
        results,
      }: {
        pool?: CalleePoolPlan;
        wake: boolean;
        folder?: string;
        trustedFolder?: string;
        results?: WakeResults;
      },
    ): Promise<CalleeTurnOutcome> => {
      /** Whether the run, or the call's own caller, has stopped this call. */
      const callStopped = (): boolean =>
        cancelRequested || cancelledCalls.has(callId);
      /** How a stopped call ends, keeping the session it can be continued from. */
      const stoppedOutcome = (sessionId: string | null): CalleeTurnOutcome => ({
        ...(cancelRequested ? cancelledOutcome : callerCancelledOutcome),
        sessionId,
      });
      /** The account the call's newest attempt ran on, or null when it started no process. */
      let attemptRanOn: TurnAccount | null = null;
      /**
       * ONE attempt at the call, as one member of the callee's pool. `handsOn`
       * decides — once, inside the attempt's own settle — whether the call
       * moves on to the next member; such an attempt does not report the call
       * as settling, since the call has no result yet.
       */
      const runAttempt = async (
        callee: TeamMember,
        member: number | undefined,
        prompt: string,
        resumeSessionId: string | null,
        /** Null for the last attempt, which nothing can hand on. */
        handsOn:
          | ((outcome: CalleeTurnOutcome, madeToolCalls: boolean) => boolean)
          | null,
        /**
         * Whether a completed turn may HOLD the call for the calls it made
         * (`CallBroker.holdCall`) — false once the call has used its wakes.
         */
        mayHold: boolean,
        /** What the call's own opening attempts carry; null for a wake. */
        opening: CallOpeningContext | null = null,
        /** The folder the user trusted for the call's opening turn; a wake's is already trusted. */
        trusted?: string,
        /** Said after the brief of an opening attempt; null for a wake. */
        sharedFolder: string | null = null,
      ): Promise<{
        outcome: CalleeTurnOutcome;
        handedOn: boolean;
        /** Set when the call is held: what to do once the hold lets go. */
        hold: Promise<CallHoldRelease> | null;
      }> => {
        calleeTurnCounts.set(
          callee.id,
          (calleeTurnCounts.get(callee.id) ?? 0) + 1,
        );
        retainNodeTurn(callee.id);
        // The conversation this call speaks in — what its own calls are
        // owned by (`utils/caller-key.ts`).
        const calleeCaller = callerKey(callee.id, conversationId);
        retainConversation(calleeCaller);
        // A synchronous throw out of beginAgentTurn (e.g. prepareTurn's
        // config-file write hits ENOSPC) must settle the turn as failed and
        // release the retained member turn — never leak the count (which would
        // suppress this member's approval sweep for the rest of the run) nor
        // reject into the broker with an unbalanced ledger.
        let handle: AgentTurnHandle;
        let finish: () => NodeTurnResult;
        let endedAs: () => NodeOutcome;
        let retireCards: () => () => Promise<void>;
        // The silence window measures the CALLEE, so it starts when the
        // callee does — not when `call_agent` returned. A call can queue under
        // the run's active-turn cap for minutes before anything of its own
        // could have been produced, and a window armed at the call would
        // report a callee that had not begun.
        this.callBroker.noteCalleeTurnStarted(runId, callId);
        attemptRanOn = null;
        try {
          const teamMember = nodesById.get(callee.id);
          persistTurnStart(
            callee,
            callSessionKey(runId, conversationId),
            callId,
            member !== undefined && teamMember !== undefined
              ? {
                  stamp: onDemand.has(callee.id)
                    ? teamMember
                    : poolMemberNode(
                        teamMember,
                        nodePoolMembers.get(callee.id) ?? 1,
                      )!,
                  announce: true,
                }
              : undefined,
          );
          startingCalls.set(callId, new AbortController());
          ({ handle, finish, endedAs, retireCards } = await beginAgentTurn(
            callee,
            prompt,
            {
              callId,
              resumeSessionId,
              conversationId,
              ...(member !== undefined ? { poolMember: member } : {}),
              ...(folder !== undefined ? { folder } : {}),
              ...(opening !== null ? { opening } : {}),
              ...(sharedFolder !== null ? { sharedFolder } : {}),
              ...(trusted !== undefined ? { trustedFolder: trusted } : {}),
              mayHold,
            },
          ));
        } catch (err) {
          const recordSwept = releaseNodeTurn(callee.id)
            ? sweepApprovals(callee.id)
            : null;
          endConversationTurn(calleeCaller);
          const stopped = callStopped();
          const outcome: CalleeTurnOutcome = stopped
            ? stoppedOutcome(null)
            : {
                status: 'failed',
                finalText: null,
                // geniro's own side: nothing about the work was wrong, so the
                // caller's right move is one retry.
                ...geniroSideFailure(
                  `turn start failed: ${err instanceof Error ? err.message : String(err)}`,
                ),
                sessionId: null,
              };
          const handedOn =
            stopped || leftForBoot()
              ? false
              : (handsOn?.(outcome, false) ?? false);
          if (!handedOn) {
            this.callBroker.noteCalleeTurnEnded(runId, callId);
          }
          enqueue(async () => {
            await recordSwept?.();
            // An attempt the pool hands on writes no ending: the call has
            // none yet, and a terminal row is what the transcript reads as
            // the call's own.
            if (handedOn || leftForBoot()) {
              return;
            }
            await this.nodeStateDao
              .setStatus(
                runId,
                callee.id,
                {
                  status: outcome.status,
                  endedAt: Date.now(),
                  error: stopped ? null : 'turn start failed',
                },
                em,
              )
              .catch(() => {});
            // Mirror the pass-launch catch: persistTurnStart already emitted
            // the 'running' status item, and the renderer only balances it
            // against a terminal one — without this the agents panel counts
            // the callee as live for the rest of the run.
            await endStretchInCall(callee.id, callId).catch(() => {});
            await persistItem(callee.id, 'status', null, {
              nodeId: callee.id,
              status: outcome.status,
              ...(callId ? { callId } : {}),
            }).catch(() => {});
          });
          return { outcome, handedOn, hold: null };
        } finally {
          startingCalls.delete(callId);
        }
        subTurns.set(callId, { handle, callee, conversationId });
        giveHeldMessages(callId, callee, handle);
        conversationNodes.set(calleeCaller, callee);
        await handle.done;
        // The result EXISTS from here on, while everything below — draining,
        // closing what the turn left out, possibly a whole compaction turn —
        // still holds the call open. A `cancel_agent` landing in that window
        // must not stamp its reason over finished work.
        //
        // Not yet for a FAILED attempt the pool may still hand on: until that
        // is decided the call has no result, and a cancel arriving meanwhile
        // must stop the hand-on rather than be told the work already finished.
        if (handsOn === null || endedAs() !== 'failed') {
          this.callBroker.noteCalleeTurnEnded(runId, callId);
        }
        // Compacted BEFORE the result is handed back: the call is still
        // active, so no continuation can open a turn on this conversation
        // while it runs — see `compactIfDue`.
        await drained();
        // The callee's own half of the same close — scoped to this CALL, so
        // a conversation's other calls keep whatever they still have out.
        const settledCall = finish();
        attemptRanOn = settledCall.ranOn;
        // Counted BEFORE that close, which states an ending for exactly the
        // delegates this is about: once it lands, the transcript says none
        // are out, while the work goes on inside the kept process.
        const delegatesStillOut =
          settledCall.outcome === 'completed'
            ? await delegatesOutOfCall(callId)
            : 0;
        const shellsStillOut =
          settledCall.outcome === 'completed'
            ? await shellsOutOfConversation(callee.id, callId, conversationId)
            : [];
        // As the member that filled the window: the compaction is that
        // member's turn, not member 1's, and must leave member 1's row alone.
        const compaction = { started: false };
        await compactIfDue(
          callee,
          settledCall,
          {
            callId,
            conversationId,
            ...(member !== undefined ? { poolMember: member } : {}),
            ...(folder !== undefined ? { folder } : {}),
          },
          () => {
            compaction.started = true;
          },
        );
        return await new Promise<{
          outcome: CalleeTurnOutcome;
          handedOn: boolean;
          hold: Promise<CallHoldRelease> | null;
        }>((resolve) => {
          enqueue(async () => {
            // Resolve in finally: a bookkeeping write failure must never
            // leave the broker's envelope pending (a sync caller would
            // hang and the run could never finish).
            let result: CalleeTurnOutcome = {
              status: 'failed',
              finalText: null,
              // geniro's own bookkeeping, not the callee: one retry is right.
              ...geniroSideFailure('callee bookkeeping failed'),
              sessionId: null,
            };
            let handedOn = false;
            let hold: Promise<CallHoldRelease> | null = null;
            try {
              // Another call (or the member's own turn) may still be live, and
              // then the member-wide sweep waits for it — this turn's cards do
              // not.
              const recordSwept = releaseNodeTurn(callee.id)
                ? sweepApprovals(callee.id)
                : retireCards();
              // A callee can itself be a caller: what ITS callees left this
              // conversation is drained to it — once its call has settled,
              // by continuing the conversation (`CallBroker.drainCaller`).
              endConversationTurn(calleeCaller);
              await recordSwept();
              subTurns.delete(callId);
              const {
                outcome,
                finalText,
                sessionId,
                error,
                untrustedFolder,
                startRefused,
                reading,
              } = finish();
              const status =
                outcome === 'completed'
                  ? 'completed'
                  : outcome === 'cancelled'
                    ? 'cancelled'
                    : 'failed';
              result = {
                status,
                finalText,
                // The CLI's OWN sentence, classified by the CALLEE's adapter
                // — never a constant. This line read
                // `status === 'failed' ? 'callee turn failed' : null` for two
                // milestones, which is the whole subject of
                // `utils/callee-failure.ts`.
                ...(status === 'failed'
                  ? readCalleeFailure(error, (message) =>
                      this.adapterFor(callee.agent).failureFrom(message),
                    )
                  : { error: null, failureClass: null, resetsAt: null }),
                ...(status === 'failed' && untrustedFolder !== null
                  ? { untrustedFolder }
                  : {}),
                ...(status === 'failed' && startRefused
                  ? { startRefused: true }
                  : {}),
                sessionId,
                ...(delegatesStillOut > 0 ? { delegatesStillOut } : {}),
                ...(shellsStillOut.length > 0 ? { shellsStillOut } : {}),
                // A compaction that ran after the turn left a conversation
                // nothing has measured yet, so its old size says nothing.
                promptCacheTtlMs: settledCall.promptCacheTtlMs,
                contextTokens: compaction.started ? null : reading.tokens,
                contextWindowTokens: reading.window,
              };
              handedOn =
                (status !== 'completed' && leftForBoot()) ||
                callResumes.has(callId)
                  ? false
                  : (handsOn?.(result, settledCall.madeToolCalls) ?? false);
              // Decided before the ending is written, for the turn-start
              // catch's reason: a handed-on attempt's call has no ending yet.
              if (handedOn) {
                return;
              }
              const resumed = callResumes.get(callId);
              callResumes.delete(callId);
              if (
                resumed !== undefined &&
                status !== 'completed' &&
                !callStopped()
              ) {
                // The silent process must not serve the turn that goes on.
                this.sessions.retire(
                  callSessionKey(runId, conversationId),
                  'its stalled call was resumed',
                );
                this.callBroker.noteCalleeHandedOn(runId, callId);
                hold = Promise.resolve({
                  kind: 'wake',
                  ...resumed,
                  // With no session to resume, the brief goes with the note.
                  prompt:
                    (sessionId ?? resumeSessionId) === null
                      ? `${prompt}\n\n${resumed.prompt}`
                      : resumed.prompt,
                });
                return;
              }
              if (handsOn !== null) {
                this.callBroker.noteCalleeTurnEnded(runId, callId);
              }
              // A callee that ended its turn with calls of its own still
              // running has not finished: the call waits for them, writing no
              // ending of its own, and the callee is continued inside it. Only
              // a turn with a session to continue, and only while the call has
              // wakes left — past that it settles saying what is still out.
              const stopped = callStopped();
              // A resumed turn that reported no session of its own is still
              // in the one it resumed.
              if (
                status === 'completed' &&
                mayHold &&
                !stopped &&
                (sessionId ?? resumeSessionId) !== null
              ) {
                hold = this.callBroker.holdCall(runId, callId);
                if (hold !== null) {
                  return;
                }
              }
              result = withStretchReport(callId, result);
              // Not held: the call settles now, and a monitor its callee
              // started has nobody left to wake.
              this.monitors?.stopConversation(runId, calleeCaller, 'teardown');
              // Stopped while its turn was ending with work of its own still
              // out: that work is being cancelled with it, so the call ends
              // cancelled rather than handing over an answer it never finished.
              let ending = outcome;
              if (
                status === 'completed' &&
                stopped &&
                this.callBroker.owesWork(runId, callId)
              ) {
                result = stoppedOutcome(sessionId);
                ending = 'cancelled';
              }
              const unanswered =
                ending === 'completed'
                  ? this.callBroker.unansweredQuestionOf(runId, callId)
                  : null;
              if (unanswered !== null) {
                result = {
                  ...result,
                  status: 'failed',
                  error: null,
                  failureClass: null,
                  resetsAt: null,
                  unansweredQuestion: unanswered,
                };
              }
              if (ending === 'completed') {
                const callsStillOut = this.callBroker.openSubCallCount(
                  runId,
                  callId,
                );
                if (callsStillOut > 0) {
                  result = { ...result, callsStillOut };
                }
              }
              if (ending !== 'completed' && leftForBoot()) {
                return;
              }
              await this.nodeStateDao.setStatus(
                runId,
                callee.id,
                {
                  status: ending,
                  endedAt: Date.now(),
                  error: ending === 'failed' ? 'member turn failed' : null,
                },
                em,
              );
              await endStretchInCall(callee.id, callId);
              await persistItem(callee.id, 'status', null, {
                nodeId: callee.id,
                status: ending,
                callId,
              });
            } finally {
              // BEFORE this turn stops holding the run open: a result owed
              // to a caller that has ended wakes it, and that wake has to be
              // counted before the run can decide it is finished. Not for an
              // attempt the pool hands on — the call has no result yet — nor
              // for a HELD call, whose result is not this turn's.
              if (!handedOn && hold === null) {
                this.callBroker.noteCalleeSettling(runId, callId, result);
              }
              resolve({ outcome: result, handedOn, hold });
            }
          });
        });
      };

      const sessionKey = callSessionKey(runId, conversationId);
      const saidBefore = this.callMessagesAgain.get(sessionKey) ?? [];
      if (this.callMessagesAgain.delete(sessionKey)) {
        heldCalls.set(callId, {
          calleeId: callee.id,
          sessionKey,
          inPrompt: [],
          messages: saidBefore.map(({ id, seq, deliveryId, text, images }) => ({
            text,
            storedText: text,
            images: this.storeImages(runId, images).turnImages,
            deliveryId: deliveryId ?? id,
            row: Promise.resolve({ id, deliveryId }),
            seq,
          })),
        });
      }
      liveSubTurns += 1;
      try {
        const message =
          results === undefined ? brief : await withWakeResults(brief, results);
        if (cancelRequested) {
          return cancelledOutcome;
        }
        // A call arriving after the walk is over — the caller's POST still in
        // flight through the finalization window, or its KEPT process waking on
        // a timer hours later — must not spawn a child nothing can reach: the
        // run's aggregate handle has settled, so neither Stop nor shutdown
        // would find it. This used to be answered by refusing the call
        // (`RUN_NOT_ACTIVE`); it is answered by WAKING the run instead, which
        // registers a handle again. A run that must not wake still refuses.
        if (runFinished) {
          const woke = await reopenRun();
          if (woke === 'superseded') {
            return supersededOutcome;
          }
          if (woke === 'stopped') {
            return cancelledOutcome;
          }
        }
        if (cancelledCalls.has(callId)) {
          return callerCancelledOutcome;
        }
        const conversation = callerKey(callee.id, conversationId);
        // Given back while the call is HELD and taken again for its wake — a
        // held call runs nothing, and its own calls may need the slot.
        let slot: TurnSlot | null = wake
          ? activeTurns.admit()
          : activeTurns.tryAcquire();
        if (slot === null) {
          const queued = new AbortController();
          queuedStarts.set(callId, queued);
          const working = activeTurns.active();
          const cap = this.turnCap();
          enqueue(async () => {
            // TWIN PARSER: `apps/ui/src/renderer/chats/transcript-groups.ts`
            // reads `queuedCall` onto the call block, which then draws a call
            // that has not started as queued rather than running; the
            // run-state route reads it too (`ItemDao.callQueueRows` →
            // `foldRunCalls`, `RunCallState.queued`).
            await persistItem(callee.id, 'system', null, {
              callId,
              severity: 'info',
              queuedCall: { cap },
              message: `Queued — ${working} agent turn(s) of this run are already working, at its cap of ${cap}. ${callee.name ?? callee.id} starts as soon as one of them finishes or waits.`,
            }).catch(() => {});
          });
          this.callBroker.noteCalleeQueued(runId, callId, true);
          slot = await activeTurns.acquire(queued.signal);
          queuedStarts.delete(callId);
          if (slot === null) {
            return cancelRequested ? cancelledOutcome : callerCancelledOutcome;
          }
          this.callBroker.noteCalleeQueued(runId, callId, false);
        }
        holdTurnSlot(conversation, slot);
        let callWakes = 0;
        let monitorWakes = 0;
        let currentMessage = message;
        let currentResults = results;
        /**
         * The HELD loop: the call waits for the calls its callee made, and is
         * continued inside itself until a turn ends with none of them
         * running. Its result is that LAST turn's answer.
         */
        const followHold = async (
          node: TeamMember,
          member: number | undefined,
          first: CalleeTurnOutcome,
          firstHold: Promise<CallHoldRelease> | null,
          asReported: (outcome: CalleeTurnOutcome) => CalleeTurnOutcome,
          handsOn: Parameters<typeof runAttempt>[4],
        ): Promise<{ outcome: CalleeTurnOutcome; handedOn: boolean }> => {
          let reported = first;
          let pending = firstHold;
          while (pending !== null) {
            const waiting = {
              node,
              messages: [] as string[],
              rows: [] as Promise<UserRow>[],
            };
            waitingCalls.set(callId, waiting);
            if (slot !== null) {
              dropTurnSlot(conversation, slot);
              slot = null;
            }
            const release = await pending;
            // A wake serves calls already running, so it never queues: its
            // own calls' answers may be what every slot is waiting on.
            if (release.kind === 'wake' && !callStopped()) {
              slot = activeTurns.admit();
              holdTurnSlot(conversation, slot);
            }
            waitingCalls.delete(callId);
            if (release.kind === 'settle' && !callStopped()) {
              // Read again: a command can end while the call is held, and
              // the caller is told what is running when it actually settles.
              return {
                outcome: await settleHeldCall(
                  node,
                  callId,
                  reported.status === 'completed'
                    ? {
                        ...withStretchReport(callId, reported),
                        shellsStillOut: await shellsOutOfConversation(
                          node.id,
                          callId,
                          conversationId,
                        ),
                      }
                    : reported,
                  waiting.messages,
                ),
                handedOn: false,
              };
            }
            if (release.kind !== 'wake' || callStopped()) {
              return {
                outcome: await settleHeldCall(
                  node,
                  callId,
                  stoppedOutcome(reported.sessionId),
                  waiting.messages,
                ),
                handedOn: false,
              };
            }
            if (release.monitor === true) {
              monitorWakes += 1;
              if (monitorWakes >= MAX_MONITOR_WAKES) {
                // The last wake it is given: the turn it starts settles the
                // call, so nothing may be left running to wake it again.
                this.monitors?.stopConversation(
                  runId,
                  callerKey(node.id, conversationId),
                  'teardown',
                );
              }
            } else {
              callWakes += 1;
            }
            currentResults = release.results;
            const wakePrompt = await withWakeResults(
              release.prompt,
              currentResults,
            );
            currentMessage = [
              wakePrompt,
              ...this.callBroker.takeQueuedMessages(runId, callId),
              ...waiting.messages,
              release.note,
            ].join('\n\n');
            if (waiting.rows.length > 0) {
              heldCalls.set(callId, {
                calleeId: node.id,
                sessionKey,
                messages: [],
                inPrompt: waiting.rows,
              });
            }
            const woken = await runAttempt(
              node,
              member,
              // What was sent between the wake and its turn's start — the
              // caller's queued messages first, as a held wake orders them —
              // and the note that the reply is the result, said last.
              currentMessage,
              reported.sessionId,
              handsOn,
              callWakes < MAX_CALL_WAKES && monitorWakes < MAX_MONITOR_WAKES,
            );
            if (woken.handedOn) {
              return { outcome: woken.outcome, handedOn: true };
            }
            reported = asReported({
              ...woken.outcome,
              sessionId: woken.outcome.sessionId ?? reported.sessionId,
            });
            pending = woken.hold;
          }
          return { outcome: reported, handedOn: false };
        };
        try {
          if (cancelRequested || (runFinished && !reopened)) {
            return cancelledOutcome;
          }
          // Checked AGAIN after the slot: the whole point of the mark is the
          // cancel that lands after the slot was granted, which the queue's own
          // abort no longer reaches.
          if (cancelledCalls.has(callId)) {
            return callerCancelledOutcome;
          }
          // Before any await, so a call starting next already counts this one.
          const startNote = this.callBroker.noteCalleeStarting(
            runId,
            callId,
            cwd,
          );
          const sharedFolder = wake ? null : startNote;
          // The pool plan: the member `callee` already is, then the members a
          // failure another account could get past hands the call to.
          const attempts = [
            { member: pool?.member ?? 1, node: callee },
            ...(pool?.fallbacks ?? []),
          ];
          const skipped: PoolSkip[] = [];
          const recordAttempt = (
            member: TeamMember,
            outcome: CalleeTurnOutcome,
            handedPast: boolean,
          ): void => {
            if (pool !== undefined) {
              this.callBroker.poolCooldowns.record(
                member,
                { cwd, runId, memberId: callee.id },
                outcome,
                handedPast,
              );
            }
          };
          /** The member whose CLI session `resumeSessionId` is. */
          const sessionMember =
            pool === undefined ? attempts[0]!.member : pool.sessionMember;
          /** Whether an attempt of this call handed on had made a tool call. */
          let callDidWork = false;
          /**
           * The task a member that holds none of this conversation is opened
           * with: the call's message, what was said into it since, and the
           * conversation's recent history.
           */
          const transcriptPrompt = async (): Promise<string> => {
            await drained();
            const calls = [
              callId,
              ...this.callBroker.recordedCallsOf(runId, conversationId),
            ];
            const [recent, briefs] = await Promise.all([
              this.itemDao.getByRun(
                runId,
                -1,
                em,
                { limit: 200, take: 'newest' },
                calls,
              ),
              // With the results of the calls it made: a wake hands those over
              // in its message, which no row of this conversation holds.
              this.itemDao.callRowsOf(
                runId,
                [
                  ...calls,
                  ...this.callBroker
                    .toldCallsOf(runId, callerKey(callee.id, conversationId))
                    .filter((id) => !currentResults?.carried.has(id)),
                ],
                em,
              ),
            ]);
            return callPoolHandOffPrompt(
              poolHandOffPrompt(currentMessage, callMessages.get(callId) ?? []),
              [
                ...new Map(
                  [...briefs, ...recent].map((row) => [row.id, row]),
                ).values(),
              ].sort((a, b) => a.seq - b.seq),
            );
          };
          /** The member's own process must not serve another member's turn. */
          const retireConversationProcess = (reason: string): void => {
            this.sessions.retire(callSessionKey(runId, conversationId), reason);
          };
          const noteMember = (
            to: number,
            text: string,
            ranOn: TurnAccount | null,
          ): void => {
            enqueue(async () => {
              await persistItem(callee.id, 'system', null, {
                callId,
                severity: 'info',
                // The member now running the call, for the reader to name it
                // before the call settles — `call_started` names the first
                // member and only the settle names the one that answered.
                member: to,
                message: text,
                [TURN_ACCOUNT_KEY]: ranOn,
              }).catch(() => {});
            });
          };
          let attemptPrompt = message;
          let attemptSession =
            sessionMember === attempts[0]!.member ? resumeSessionId : null;
          if (
            sessionMember !== null &&
            resumeSessionId !== null &&
            sessionMember !== attempts[0]!.member
          ) {
            retireConversationProcess(
              'its conversation moved to another pool member',
            );
            noteMember(
              attempts[0]!.member,
              poolMoveNotice(
                callee.name ?? callee.id,
                sessionMember,
                attempts[0]!,
                pool?.preferred ?? null,
              ),
              null,
            );
            attemptPrompt = await transcriptPrompt();
          }
          // Read once for the call, so an attempt handed on carries the same
          // notes the one before it may already have counted as read.
          const opening = wake
            ? null
            : await this.callOpeningContext(
                runId,
                callee.id,
                callerKey(callee.id, conversationId),
                message,
                attemptSession === null,
              );
          for (let index = 0; ; index += 1) {
            const attempt = attempts[index]!;
            const isLast = index === attempts.length - 1;
            const member = pool === undefined ? undefined : attempt.member;
            const asReported = (
              outcome: CalleeTurnOutcome,
            ): CalleeTurnOutcome =>
              pool === undefined
                ? outcome
                : {
                    ...outcome,
                    member: attempt.member,
                    ...(skipped.length > 0 ? { poolSkipped: skipped } : {}),
                  };
            const handsOn: Parameters<typeof runAttempt>[4] = isLast
              ? null
              : (result, madeToolCalls) => {
                  const handing =
                    !callStopped() &&
                    fallsThroughPool(
                      result,
                      madeToolCalls,
                      isFolderGone(callFolderPath(cwd, folder ?? null)),
                    );
                  callDidWork ||= handing && madeToolCalls;
                  return handing;
                };
            const attempted = await runAttempt(
              attempt.node,
              member,
              attemptPrompt,
              attemptSession,
              handsOn,
              callWakes < MAX_CALL_WAKES,
              opening,
              trustedFolder,
              sharedFolder,
            );
            let { outcome } = attempted;
            const { handedOn, hold } = attempted;
            if (!handedOn) {
              const followed = await followHold(
                attempt.node,
                member,
                // Held on the session this turn RESUMED when it reported none
                // of its own — the wake must continue that conversation.
                asReported(
                  hold === null
                    ? outcome
                    : {
                        ...outcome,
                        sessionId: outcome.sessionId ?? attemptSession,
                      },
                ),
                hold,
                asReported,
                handsOn,
              );
              if (!followed.handedOn) {
                recordAttempt(attempt.node, followed.outcome, false);
                callMessages.delete(callId);
                forgetCallDeliveries(callId);
                return followed.outcome;
              }
              outcome = followed.outcome;
            }
            // Recorded as it is handed on, not when the call settles: until
            // then every other run would still start new work on it.
            recordAttempt(attempt.node, outcome, true);
            const moving = new AbortController();
            startingCalls.set(callId, moving);
            const keychainRefused = await this.keychainRefusedFor(
              attempt.node,
              outcome,
              AbortSignal.any([stopSignal.signal, moving.signal]),
            ).finally(() => startingCalls.delete(callId));
            const next = attempts[index + 1]!;
            skipped.push({
              member: attempt.member,
              failureClass: outcome.failureClass,
              error: outcome.error,
              resetsAt: outcome.resetsAt,
            });
            this.callBroker.noteCalleeHandedOn(runId, callId);
            // The next member runs under the same conversation key, and the
            // process this member left there must not serve it: a session
            // judges whether it fits a turn by its OWN CLI's key, which another
            // CLI's turn can match field for field.
            retireConversationProcess(
              'its call was handed to another pool member',
            );
            noteMember(
              next.member,
              poolHandOffNotice(
                callee.name ?? callee.id,
                attempt.member,
                next,
                outcome,
                'call',
                pool?.preferred ?? null,
                keychainRefused,
              ),
              attemptRanOn,
            );
            // Back on the member holding the conversation's session: it
            // resumes rather than starts over from a transcript excerpt —
            // unless an attempt of this call already did work it never saw.
            if (
              next.member === sessionMember &&
              resumeSessionId !== null &&
              !callDidWork
            ) {
              attemptSession = resumeSessionId;
              attemptPrompt = poolHandOffPrompt(
                currentMessage,
                callMessages.get(callId) ?? [],
              );
              continue;
            }
            attemptSession = null;
            attemptPrompt = await transcriptPrompt();
          }
        } finally {
          if (slot !== null) {
            dropTurnSlot(conversation, slot);
          }
        }
      } finally {
        this.terminals?.ended(runId, sessionKey);
        dropHeldMessages(callId);
        liveSubTurns -= 1;
        enqueue(() => finishRunIfSettled());
      }
    };

    /**
     * Another turn for an agent whose own turn has already ended, while the run
     * is still live — how a follow-up reaches an agent the trigger feeds without
     * starting another pass.
     *
     * It rides the member's OWN session key, so the process that agent's turn
     * kept takes it and the answer comes from inside the conversation it is
     * already in; a process the registry has since reaped is spawned again on
     * the session id this member reported. It is counted like a callee sub-turn —
     * outside the walk's denominator, holding the run open while it lasts —
     * because it is not a step of the walk: the member already has its outcome.
     */
    const continueNode = async (
      node: TeamMember,
      prompt: string,
      images: TurnImage[],
      monitorProgress = false,
      results?: WakeResults,
      opening?: TurnOpening,
      said?: readonly UserOpening[],
    ): Promise<void> => {
      if (!monitorProgress) {
        wokenOnlyByMonitors = false;
      }
      reserveStart(node.id);
      if (leadIds.has(node.id)) {
        markRootWorking(node.id, true);
      }
      liveSubTurns += 1;
      retainNodeTurn(node.id);
      retainConversation(node.id);
      let handle: AgentTurnHandle;
      let finish: () => NodeTurnResult;
      let retireCards: () => () => Promise<void>;
      try {
        ({ handle, finish, retireCards } = await beginNodeTurn(node, prompt, {
          images,
          resumeSessionId:
            nodeSessionIds.get(node.id) ?? resumeSessions.get(node.id) ?? null,
          said,
          ...(results !== undefined
            ? { onPromptTaken: results.taken, carried: results.carried }
            : {
                onPromptTaken: opening?.onStarted,
                onPromptSent: opening?.onStarted,
              }),
        }));
      } catch (err) {
        dropWaitedOpening(node.id);
        endStart(node.id);
        markRootWorking(node.id, false, monitorProgress);
        const lastTurn = releaseNodeTurn(node.id);
        const recordSwept = lastTurn ? sweepApprovals(node.id) : null;
        results?.returned();
        opening?.onNotStarted(startFailure(err));
        endConversationTurn(node.id);
        const outcome = cancelRequested ? 'cancelled' : 'failed';
        if (outcome === 'failed') {
          failedMembers.add(node.id);
        }
        enqueue(async () => {
          await recordSwept?.();
          if (!leftForBoot()) {
            await this.nodeStateDao
              .setStatus(
                runId,
                node.id,
                {
                  status: outcome,
                  endedAt: Date.now(),
                  error:
                    outcome === 'failed'
                      ? `turn start failed: ${err instanceof Error ? err.message : String(err)}`
                      : null,
                },
                em,
              )
              .catch(() => {});
            await persistItem(node.id, 'status', null, {
              nodeId: node.id,
              status: outcome,
            }).catch(() => {});
          }
          liveSubTurns -= 1;
          await finishRunIfSettled();
        });
        return;
      }
      waitedOpenings.delete(node.id);
      continuationHandles.set(node.id, handle);
      endStart(node.id);
      void handle.done.then(async () => {
        await drained();
        const settledTurn = finish();
        await compactIfDue(
          conversationNodes.get(node.id) ?? node,
          settledTurn,
          undefined,
          () => {
            compactingNodes.add(node.id);
          },
        );
        enqueue(async () => {
          const recordSwept = releaseNodeTurn(node.id)
            ? sweepApprovals(node.id)
            : retireCards();
          results?.returned();
          opening?.onNotStarted(endingFailure(settledTurn));
          promiseResetAfterLimit(node, settledTurn);
          endConversationTurn(node.id);
          await recordSwept();
          continuationHandles.delete(node.id);
          const { outcome } = finish();
          if (outcome === 'failed') {
            failedMembers.add(node.id);
          } else if (outcome === 'completed') {
            failedMembers.delete(node.id);
          }
          try {
            await this.nodeStateDao.setStatus(
              runId,
              node.id,
              {
                status: outcome,
                endedAt: Date.now(),
                error: outcome === 'failed' ? 'member turn failed' : null,
              },
              em,
            );
            await persistItem(node.id, 'status', null, {
              nodeId: node.id,
              status: outcome,
            });
          } catch (err) {
            persistenceFailed = true;
            this.writeFailures?.note(runId, err);
            this.logger.error(
              `team run ${runId} member ${node.id} follow-up bookkeeping failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          } finally {
            compactingNodes.delete(node.id);
            const quiet =
              outcome === 'completed' &&
              leadIds.has(node.id) &&
              (compactedLeads.has(node.id) ||
                (await this.threadAnswers?.endingOf(runId))?.quiet === true);
            const ending = leadIds.has(node.id)
              ? await this.endingWords(runId, outcome, quiet)
              : {};
            liveSubTurns -= 1;
            try {
              await finishRunIfSettled(monitorProgress, quiet);
            } finally {
              // A settled run's ending has said the words already.
              const saidBySettle = runFinished && liveSubTurns === 0;
              markRootWorking(
                node.id,
                false,
                monitorProgress,
                saidBySettle ? quietly(quiet) : ending,
              );
            }
          }
        });
      });
    };

    /** Write a user message row on the serialized chain and hand it back. */
    const persistUserMessage = (
      memberId: string | null,
      payload: unknown,
    ): Promise<ItemWire> =>
      new Promise<ItemWire>((resolve, reject) => {
        enqueue(async () => {
          try {
            resolve(await persistItem(memberId, 'message', 'user', payload));
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
      });

    /**
     * A follow-up for this LIVE run: the agents the trigger feeds get it, as
     * though the trigger had fired again — `TeamExecutorService.sendMessage`
     * holds the settled half.
     *
     * An agent mid-turn is told through its CLI's own mid-turn channel, the one
     * a chat's follow-up rides; an idle one is given another turn on its kept
     * process. Null once the run has finished, which hands the message back to
     * be walked from the trigger instead.
     */
    const releaseWaitsFor = (
      node: TeamMember,
      /** The conversation the message went into — its own, unless named. */
      conversationId: string | null = null,
    ): void => {
      // A message delivered into a turn that is blocked in `await_agent` (or a
      // sync `call_agent`) is read by the CLI only once that tool call returns,
      // so the wait is released and the caller answers the user now. Not on a
      // CLI whose follow-up INTERRUPTS: its new prompt already replaces the
      // one waiting, and no consumption report would ever clear the mark left
      // for a wait that has not started.
      if (!this.adapterFor(node.agent).getConfig().followUp.interrupts) {
        this.callBroker.interruptWaits(
          runId,
          callerKey(node.id, conversationId),
        );
      }
    };

    /**
     * The handle of the turn `caller` is speaking in right now — the member's own
     * turn or follow-up for its own conversation, or the callee sub-turn
     * of the call its conversation is answering — or null when it has none.
     */
    const conversationHandle = (caller: string): AgentTurnHandle | null => {
      const memberId = callerNodeOf(caller);
      const conversationId = callerConversationOf(caller);
      if (conversationId === null) {
        return (
          continuationHandles.get(memberId) ??
          runningHandles.get(memberId) ??
          null
        );
      }
      for (const turn of subTurns.values()) {
        if (
          turn.callee.id === memberId &&
          turn.conversationId === conversationId
        ) {
          return turn.handle;
        }
      }
      return null;
    };

    const startingRoot = (
      roots: readonly TeamMember[],
    ): Pick<ReturnType<typeof reserveStart>, 'ready' | 'held'> | undefined => {
      for (const root of roots) {
        const starting = startingTurns.get(root.id);
        if (starting !== undefined) {
          return starting;
        }
      }
      return undefined;
    };

    /** Why nothing can be handed to the run's roots right now, or null. */
    const whyRootsNotReady = (roots: readonly TeamMember[]): string | null => {
      if (startingRoot(roots) !== undefined) {
        return 'the team is still starting';
      }
      // The lead's turn has ended and its settle is still being written.
      if (
        roots.some(
          (root) =>
            passMemberIds.has(root.id) &&
            !settled.has(root.id) &&
            !runningHandles.has(root.id),
        )
      ) {
        return 'the lead is finishing its turn';
      }
      // Never delivered into a compaction: on a CLI whose compaction replaces
      // the session, a message landing in it would be summarised away.
      const compactingRoot = roots.find((root) => compactingNodes.has(root.id));
      if (compactingRoot) {
        return `${compactingRoot.name ?? compactingRoot.id} is compacting its conversation`;
      }
      return null;
    };

    /**
     * A message from another thread, into the lead's running turn: the user's
     * follow-up without the user. It stays out of the shared delivery, because
     * no user row stands behind it, and leaves `wokenOnlyByMonitors` alone,
     * because the user is not driving this stretch.
     */
    const joinThreadMessage = async (
      join: ThreadMessageJoin,
    ): Promise<ThreadMessageJoinAnswer> => {
      if (runFinished && !reopened) {
        return 'idle';
      }
      const roots = nodes.filter((node) => leadIds.has(node.id));
      if (cancelRequested || whyRootsNotReady(roots) !== null) {
        return 'busy';
      }
      const lead = roots.find(
        (root) =>
          runningHandles.has(root.id) || continuationHandles.has(root.id),
      );
      if (lead === undefined) {
        return 'idle';
      }
      if (
        this.approvals
          .listByRun(runId)
          .some((card) => card.question && card.memberId === lead.id)
      ) {
        return 'question';
      }
      const running = conversationNodes.get(lead.id) ?? lead;
      if (this.adapterFor(running.agent).getConfig().followUp.interrupts) {
        return 'busy';
      }
      if (join.overBudget) {
        return 'over_budget';
      }
      const told = (
        runningHandles.get(lead.id) ?? continuationHandles.get(lead.id)
      )?.sendUserMessage({
        text: join.prompt,
        images: [],
        deliveryId: join.deliveryId,
      });
      if (told !== true) {
        return 'busy';
      }
      promptDeliveries.set(join.deliveryId, {
        caller: callerKey(lead.id, null),
        redeliver: join.onDropped,
      });
      enqueue(async () => {
        await persistItem(null, 'system', null, join.row);
      });
      releaseWaitsFor(running);
      return 'joined';
    };

    const deliverFollowUp = async (
      text: string,
      images: SendMessageImage[],
      backgroundWork?: FollowUpBackgroundWork,
      storedText?: string,
      review?: ReviewDelivery,
      extras?: SendExtras,
    ): Promise<ItemWire | null> => {
      // A pass that is over hands the message back to be walked from the
      // trigger — unless the run is AWAKE for work its own agents started
      // (`reopenRun`), which holds the run's claim a new walk would need. Then
      // the message is delivered here, exactly as into a live pass.
      // Nothing is awaited between the last read below and the delivery.
      let roots: TeamMember[];
      for (let waited = false; ; waited = true) {
        // After a wait, a Stop outranks a pass that finished meanwhile.
        if (cancelRequested && (waited || !(runFinished && !reopened))) {
          throw runBusy('this run is stopping');
        }
        if (runFinished && !reopened) {
          return null;
        }
        roots = nodes.filter((node) => leadIds.has(node.id));
        if (
          roots.some((root) =>
            this.terminals?.waits(nodeSessionKey(runId, root.id)),
          )
        ) {
          throw waitsForTerminal();
        }
        const starting = startingRoot(roots);
        if (starting === undefined) {
          break;
        }
        await Promise.race([starting.ready, starting.held()]);
      }
      const notReady = whyRootsNotReady(roots);
      if (notReady !== null) {
        throw runBusy(notReady);
      }
      const working = roots.find(
        (root) =>
          runningHandles.has(root.id) || continuationHandles.has(root.id),
      );
      if (working !== undefined) {
        // Never handed to a running turn: it would read as prose there.
        const command = this.adapterFor(
          (conversationNodes.get(working.id) ?? working).agent,
        ).geniroCommandFor(text);
        if (command !== null) {
          throw commandNeedsIdle(command.name);
        }
        if (review?.ownTurn) {
          throw runBusy(`${working.name ?? working.id} is in a turn`);
        }
      }
      if (backgroundWork === 'ask') {
        const cancels = roots.reduce(
          (sum, root) =>
            sum +
            ((
              runningHandles.get(root.id) ?? continuationHandles.get(root.id)
            )?.subagentsAFollowUpCancels?.() ?? 0),
          0,
        );
        if (cancels > 0) {
          throw subagentsWouldBeCancelled(cancels);
        }
      }
      const { stored, turnImages } = this.storeImages(runId, images);
      extras?.beforeHandOff?.();
      // TWIN PARSER: the renderer reads the row's `deliveryId` back
      // (`chats/not-sent-messages.ts`). Each root is told under its own id.
      const deliveryId = randomUUID();
      const shared: SharedDelivery = {
        rowDeliveryId: deliveryId,
        roots: roots.length,
        took: 0,
        dropped: [],
      };
      // The user drives this stretch now: its settle is theirs to hear about.
      wokenOnlyByMonitors = false;
      const told: string[] = [];
      for (const root of roots) {
        const running =
          runningHandles.get(root.id) ?? continuationHandles.get(root.id);
        if (!running) {
          // Started fresh with the message below: it cannot be dropped.
          shared.took += 1;
          continue;
        }
        const rootDeliveryId = randomUUID();
        // Told FIRST, recorded after: only a delivery the CLI confirmed may be
        // written to the transcript — the reverse leaves a message on screen
        // that no agent received.
        if (
          !running.sendUserMessage({
            text,
            images: turnImages,
            deliveryId: rootDeliveryId,
            fromUser: true,
            ...(backgroundWork === 'cancel'
              ? { cancelBackgroundWork: true }
              : {}),
          })
        ) {
          for (const id of told) {
            rootDeliveries.delete(id);
          }
          throw runBusy(`${root.name ?? root.id} is finishing a turn`);
        }
        this.userQuestions?.forgetAnswers(runId, callerKey(root.id, null));
        told.push(rootDeliveryId);
        rootDeliveries.set(rootDeliveryId, {
          delivery: shared,
          memberId: root.id,
          name: root.name ?? root.id,
        });
      }
      // The roots this message will START a turn for are counted live from
      // NOW, across the write below: on an awake run the woken work can drain
      // during it, and the wake would then settle — status written back, claim
      // released — under a turn that is about to begin.
      const starting = roots
        .filter(
          (root) =>
            !runningHandles.has(root.id) && !continuationHandles.has(root.id),
        )
        .map((root) => ({ root, reservation: reserveStart(root.id) }));
      liveSubTurns += starting.length;
      let item: ItemWire;
      let persisted = false;
      try {
        item = await persistUserMessage(null, {
          ...messagePayload(
            { text, storedText },
            stored,
            review?.payload,
            extras?.resends,
            extras?.typedAt,
          ),
          deliveryId,
          // A lead started with it below has no read to report.
          ...(told.length === 0 ? {} : { readReported: true }),
        });
        persisted = true;
      } finally {
        liveSubTurns -= starting.length;
        if (!persisted) {
          for (const id of told) {
            rootDeliveries.delete(id);
          }
          for (const { root } of starting) {
            endStart(root.id);
          }
        }
      }
      for (const root of roots) {
        if (!runningHandles.has(root.id) && !continuationHandles.has(root.id)) {
          void continueNode(
            root,
            text,
            turnImages,
            false,
            undefined,
            undefined,
            [{ id: item.id, seq: item.seq, deliveryId }],
          );
        } else {
          releaseWaitsFor(conversationNodes.get(root.id) ?? root);
        }
      }
      // A turn that could not be started leaves nothing live to settle the
      // wake, so the check the reservation above deferred is made here.
      await finishRunIfSettled();
      return item;
    };

    /**
     * A message from the user to the callee of ONE running call — the direct
     * line past the caller. It goes through the CLI's mid-turn channel, so the
     * callee answers inside the work it was briefed for and its result still
     * goes back to the caller.
     *
     * Refused rather than re-routed once the call is not running: a settled
     * callee has no turn to join and nobody waiting on its answer, and text
     * meant for one agent must not reach another. The row carries the callee's
     * member id and the call id, which files it inside that call's block.
     *
     * The addressed member must match the call's callee: call ids are numbered
     * per PASS of a run, so a block left reading "running" by an earlier pass
     * can name an id a later pass gave to a different agent.
     */
    const deliverToCall = async (
      memberId: string,
      callId: string,
      text: string,
      images: SendMessageImage[],
      storedText?: string,
      resends?: readonly string[],
    ): Promise<ItemWire> => {
      const subTurn = subTurns.get(callId);
      const waiting = waitingCalls.get(callId);
      // A call between two turns of its hold: the message opens the turn
      // that continues it, inside the call, rather than waiting for the calls
      // its callee made — or, once that turn is already due and has not
      // started, joins its prompt.
      if (
        subTurn === undefined &&
        waiting !== undefined &&
        waiting.node.id === memberId &&
        !cancelRequested
      ) {
        const { node } = waiting;
        if (images.length > 0) {
          throw new ConflictException(
            'CALL_MESSAGE_REFUSED',
            `${node.name ?? node.id} is between turns of its call — a message to it now can carry text only`,
          );
        }
        if (!this.callBroker.messageHeldCall(runId, callId, text)) {
          waiting.messages.push(text);
        }
        noteCallMessage(callId, storedText ?? text);
        const row = persistUserMessage(node.id, {
          ...messagePayload({ text, storedText }, [], undefined, resends),
          nodeId: node.id,
          callId,
        });
        waiting.rows.push(row.then(({ id }) => ({ id, deliveryId: null })));
        return row;
      }
      // A call whose turn has not started, as one that waits for a terminal.
      const held = heldCalls.get(callId);
      if (
        subTurn === undefined &&
        held?.calleeId === memberId &&
        !cancelRequested &&
        !cancelledCalls.has(callId)
      ) {
        const { stored, turnImages } = this.storeImages(runId, images);
        const deliveryId = randomUUID();
        const written = persistUserMessage(memberId, {
          ...messagePayload({ text, storedText }, stored, undefined, resends),
          nodeId: memberId,
          callId,
          deliveryId,
        });
        const message: HeldCallMessage = {
          text,
          storedText: storedText ?? text,
          images: turnImages,
          deliveryId,
          row: written.then(({ id }) => ({ id, deliveryId })),
          seq: null,
        };
        message.row.catch(() => undefined);
        held.messages.push(message);
        const row = await written;
        message.seq = row.seq;
        if (heldCalls.get(callId) === held) {
          await this.terminals?.alsoGives(runId, held.sessionKey, row.seq);
        }
        return row;
      }
      if (
        subTurn === undefined ||
        subTurn.callee.id !== memberId ||
        cancelRequested
      ) {
        throw callNotRunning();
      }
      const { handle, callee, conversationId } = subTurn;
      const { stored, turnImages } = this.storeImages(runId, images);
      // TWIN PARSER: the renderer reads it back off the row
      // (`chats/not-sent-messages.ts`).
      const deliveryId = randomUUID();
      wokenOnlyByMonitors = false;
      // Told FIRST, recorded after, for `deliverFollowUp`'s reason.
      if (
        !handle.sendUserMessage({
          text,
          images: turnImages,
          deliveryId,
          fromUser: true,
        })
      ) {
        throw new ConflictException(
          'CALL_MESSAGE_REFUSED',
          `${callee.name ?? callee.id} can't take a message while it works — its CLI accepts none mid-turn, or the turn is ending`,
        );
      }
      this.userQuestions?.forgetAnswers(
        runId,
        callerKey(callee.id, conversationId),
      );
      noteCallMessage(callId, storedText ?? text);
      // A callee that is itself a caller may be waiting on ITS callees — in
      // the conversation this call speaks in.
      releaseWaitsFor(callee, conversationId);
      return persistUserMessage(callee.id, {
        ...messagePayload({ text, storedText }, stored, undefined, resends),
        nodeId: callee.id,
        callId,
        deliveryId,
        readReported: true,
      });
    };

    /**
     * Start the member the pass runs, unless it settled, runs or is starting;
     * a cancelled pass settles it `cancelled` instead.
     */
    const schedule = (): void => {
      for (const node of passMembers) {
        if (
          settled.has(node.id) ||
          runningHandles.has(node.id) ||
          startingPassMembers.has(node.id)
        ) {
          continue;
        }
        if (cancelRequested) {
          settled.set(node.id, 'cancelled');
          endStart(node.id);
          enqueue(async () => {
            await this.nodeStateDao.setStatus(
              runId,
              node.id,
              { status: 'cancelled', endedAt: Date.now() },
              em,
            );
            await persistItem(node.id, 'status', null, {
              nodeId: node.id,
              status: 'cancelled',
            });
          });
          continue;
        }
        if (
          runningHandles.size + startingPassMembers.size >=
          this.parallelism
        ) {
          continue;
        }
        void launchNode(node);
      }
      enqueue(() => finishRunIfSettled());
    };

    // Every call-capable agent needs a token whether or not it calls anyone —
    // the board and render tools ride the same endpoint.
    //
    // ONCE per run, not per pass, for the reason the callers' loop below
    // states — and this loop is where that rule was broken. It re-minted on
    // every pass, and because it runs FIRST, its fresh token is the one the
    // callers' loop then found already present and left alone: so on a task
    // run, which is every run started from the board, a Manager's kept process
    // was locked out of its own endpoint by the second message the user sent.
    // REPORTED as `call_agent` and `get_task` both answering 403 FORBIDDEN in a
    // thread that had been calling its team all morning; reconstructed from the
    // daemon log, where four passes 20 seconds apart re-minted four times and
    // every tool call after the first of them was refused by the guard.
    //
    // Every call-capable agent, not only a board task's — see `holdsEndpoint`.
    const registerMemberTools = (): void => {
      for (const node of nodes) {
        if (callCapable(node)) {
          this.callTokens.ensure(runId, node.id);
        }
      }
      const hostToolNodes = nodes.filter((node) => callCapable(node));
      this.registerArtifactPublishers(
        runId,
        hostToolNodes.map((node) => node.id),
        persistItem,
      );
      this.registerActionPublishers(runId, hostToolNodes, leadIds);
      this.registerSurfacePublishers(
        runId,
        hostToolNodes,
        leadIds,
        persistItem,
      );
      this.registerMonitorSinks(
        runId,
        hostToolNodes,
        () => cwd,
        (node) => resolveApproval(node).mode,
      );
      this.registerTeamNoteSinks(runId, hostToolNodes, nodes, persistItem);
      this.registerRunOutcomeSinks(runId, hostToolNodes, persistItem);
      this.registerCodeModeSinks(
        runId,
        hostToolNodes,
        () => cwd,
        (node) => resolveApproval(node).mode,
        (caller) => liveConversations.has(caller),
        (caller) => conversationTurns.get(caller) ?? null,
        persistItem,
      );
      this.registerFlagSinks(runId, hostToolNodes);
      this.registerBrowserSinks(
        runId,
        hostToolNodes,
        (node) => resolveApproval(node).mode,
        persistItem,
      );
      this.registerLeadCardSinks(
        runId,
        team,
        hostToolNodes,
        (memberId) => liveConversations.has(memberId),
        persistItem,
      );
    };
    registerMemberTools();
    /**
     * Open a turn of a member's OWN conversation on the write chain — what a
     * wake (`wakeNode`) and a monitor's output share: counted live from now
     * rather than from when the turn begins (the turn starts on the write
     * chain, and a finalizer queued ahead of it would otherwise see nothing
     * live and close the run under it), after any continuation still being
     * reserved, waking a finished run first. `onStopped` runs when the run was
     * cancelled meanwhile or refuses to wake — `stopped` (stopped, archived,
     * being deleted) or `superseded` (a user's message claimed the run for its
     * next pass meanwhile); `onBusy` when the conversation is working again,
     * handed what opens this turn once more; `start` opens it, once `ready`
     * is done: what that waits for must stay off the write chain.
     */
    let wakesOpening = 0;
    const scheduleOwnTurn = (
      memberId: string,
      caller: string,
      monitorProgress: boolean,
      steps: {
        onStopped: (why: 'stopped' | 'superseded') => void;
        onBusy: (rewake: () => void) => void;
        start: () => Promise<void> | void;
        ready?: Promise<unknown>;
      },
    ): void => {
      liveSubTurns += 1;
      wakesOpening += 1;
      const deliver = async (): Promise<void> => {
        const starting = startingTurns.get(memberId);
        if (starting) {
          // The reservation may depend on a later write in this chain.
          void starting.ready.then(() => enqueue(deliver));
          return;
        }
        liveSubTurns -= 1;
        try {
          const woke = cancelRequested
            ? 'stopped'
            : runFinished
              ? await reopenRun(monitorProgress).catch((err: unknown) => {
                  steps.onStopped('stopped');
                  throw err;
                })
              : 'awake';
          if (woke !== 'awake') {
            steps.onStopped(woke);
            await finishRunIfSettled();
            return;
          }
          if (liveConversations.has(caller)) {
            steps.onBusy(() => {
              liveSubTurns += 1;
              wakesOpening += 1;
              enqueue(deliver);
            });
            // This path opens NO turn, so nothing else would put a run that
            // woke for it back to sleep.
            await finishRunIfSettled();
            return;
          }
          await steps.start();
        } finally {
          wakesOpening -= 1;
        }
      };
      if (steps.ready === undefined) {
        enqueue(deliver);
        return;
      }
      void steps.ready.then(() => enqueue(deliver));
    };
    // A monitor's output reaches a member's OWN conversation as a turn of its
    // own once the one it is in has ended — `wakeNode`'s path, which exists
    // only where the team can call — and a callee conversation inside the
    // call it holds open.
    this.wakerStopped.set(runId, () => cancelRequested);
    this.wakesOpening.set(runId, () => wakesOpening > 0);
    this.monitorWakers.set(
      runId,
      (caller, prompt, row, onDropped, opener, onStarted, onNotStarted) => {
        if (cancelRequested) {
          return 'refused';
        }
        if (liveConversations.has(caller)) {
          return 'busy';
        }
        if (callerConversationOf(caller) !== null) {
          // Only a monitor's output reopens a call it holds; anything else
          // geniro owes a callee waits for its next turn as a note.
          if (opener !== 'monitor') {
            return 'refused';
          }
          const woke = this.callBroker.wakeHeldCallee(
            runId,
            caller,
            prompt,
            row,
          );
          return woke === 'pending' ? 'busy' : woke;
        }
        const memberId = callerNodeOf(caller);
        const node = nodesById.get(memberId);
        if (node === undefined) {
          return 'refused';
        }
        const monitorProgress =
          opener === 'monitor' && wakesOnMonitorProgress(row);
        scheduleOwnTurn(memberId, caller, monitorProgress, {
          // Its delivery already let the output go: handed back, it holds it
          // for the next pass's turn of this conversation, or records what
          // ended when the run is stopped.
          onStopped: (why) => onDropped(why === 'superseded'),
          // A follow-up took the conversation meanwhile: never into its turn.
          onBusy: (rewake) => redeliverWhenEnded(caller, rewake),
          start: async () => {
            reserveStart(memberId);
            if (onNotStarted === undefined) {
              onStarted();
            } else {
              try {
                cwd = await this.turnFolderOf(runId, cwd);
              } catch (err) {
                endStart(memberId);
                onNotStarted(startFailure(err));
                await finishRunIfSettled();
                return;
              }
            }
            try {
              await persistItem(memberId, 'system', null, row);
            } catch (err) {
              endStart(memberId);
              throw err;
            }
            void continueNode(
              node,
              this.callBroker.withOpenQuestions(runId, caller, prompt),
              [],
              monitorProgress,
              undefined,
              onNotStarted && toldOnce({ onStarted, onNotStarted }),
            );
          },
        });
        return 'woken';
      },
    );
    /** The member a caller conversation runs as — its pool member, once known. */
    const agentNodeOfConversation = (caller: string): TeamMember | null => {
      const ran = conversationNodes.get(caller);
      if (ran !== undefined) {
        return ran;
      }
      return nodesById.get(callerNodeOf(caller)) ?? null;
    };
    /**
     * Into the turn `caller`'s conversation is speaking in right now — for a
     * callee, the sub-turn of the call it is answering — on a CLI whose
     * follow-up does not interrupt; `redeliver` runs if that turn drops it.
     */
    const tellConversation = (
      caller: string,
      prompt: string,
      redeliver: () => void,
    ): boolean => {
      const node = agentNodeOfConversation(caller);
      if (
        node === null ||
        cancelRequested ||
        (runFinished && !reopened) ||
        !liveConversations.has(caller) ||
        // Never into a compaction: its summary would swallow the news.
        (callerConversationOf(caller) === null &&
          compactingNodes.has(callerNodeOf(caller))) ||
        !joinsRunningTurn(this.adapterFor(node.agent).getConfig().followUp)
      ) {
        return false;
      }
      const deliveryId = randomUUID();
      const told =
        conversationHandle(caller)?.sendUserMessage({
          text: prompt,
          images: [],
          deliveryId,
        }) ?? false;
      if (told) {
        promptDeliveries.set(deliveryId, { caller, redeliver });
      }
      return told;
    };
    // The broker gets a capability only when the team can call at all —
    // the MCP endpoint answers RUN_NOT_ACTIVE for call-free runs.
    let callsRegistered = false;
    const registerCalls = (): void => {
      callsRegistered = true;
      // Mint one call token per call-capable caller member up front — the token
      // must exist before the caller turn spawns and reads its config (the
      // claude mcp-config file / the merged .cursor/mcp.json entry). A
      // probe-failed cursor caller gets no token: every admission surface
      // keys on the same callCapable predicate.
      for (const callerId of calleesOf.keys()) {
        const caller = nodesById.get(callerId);
        // ONCE per run, not per pass: a caller's process is kept between passes
        // and presents the token it spawned with, so a fresh one here would
        // lock a reused Manager out of its own team. Revoked by the teardown.
        // The idempotence lives in the registry (`ensure`) rather than in a
        // `get(...) === null` guard here, because the guard beside it is what
        // one of the two loops forgot.
        if (caller !== undefined && callCapable(caller)) {
          this.callTokens.ensure(runId, callerId);
        }
      }
      this.callBroker.registerRun(
        runId,
        {
          calleesOf,
          members: nodes,
          get cwd() {
            return cwd;
          },
          messageTargets: leadIds,
          launchCalleeTurn,
          persistItem: (memberId, kind, role, payload) => {
            enqueue(async () => {
              await persistItem(memberId, kind, role, payload);
            });
          },
          isCancelled: () => cancelRequested,
          leftForBoot,
          isSuperseded: supersededByNextPass,
          conversationHoldsWork: (conversationId) =>
            this.sessions.holdsWorkFor(callSessionKey(runId, conversationId)),
          conversationWorksOffTurn: (conversationId) =>
            this.offTurnNodes.has(callSessionKey(runId, conversationId)),
          callWaitsForStretch: (conversationId) => {
            const key = callSessionKey(runId, conversationId);
            const stretch = this.offTurnNodes.get(key);
            const node =
              stretch === undefined
                ? null
                : agentNodeOfConversation(
                    callerKey(stretch.memberId, conversationId),
                  );
            return (
              node !== null &&
              this.sessions.peek(key)?.parked !== true &&
              this.adapterFor(node.agent).getConfig().backgroundWork
                .stretchEndUnreportedReason === null
            );
          },
          monitorsOwed: (caller) =>
            this.monitors?.isRunningFor(runId, caller) === true ||
            this.monitorOutputHeld(runId, caller),
          stopMonitors: (caller) =>
            this.monitors?.stopConversation(runId, caller, 'thread-stop'),
          callHeld: (caller) => this.notifyConversationTurnEnded(runId, caller),
          currentStage: () => {
            const loaded = this.stages?.cached(runId) ?? null;
            return loaded === null
              ? null
              : stageLabel(loaded.stages, loaded.progress);
          },
          unreadTeamNotes: (caller) =>
            this.teamNotes?.unreadCount(runId, {
              memberId: callerNodeOf(caller),
              conversationId: callerConversationOf(caller),
            }) ?? 0,
          taskListReminder: (caller) => {
            const node = agentNodeOfConversation(caller);
            if (
              node === null ||
              (callerConversationOf(caller) === null &&
                this.taskLists?.hasOpenTasks(runId, node.id, null) === true)
            ) {
              return null;
            }
            return {
              tools: this.adapterFor(node.agent).getConfig().taskListTools,
            };
          },
          toolCallDeadlineMs: (caller) => {
            const node = agentNodeOfConversation(caller);
            return node !== null
              ? this.adapterFor(node.agent).getConfig().mcp.toolCallDeadlineMs
              : null;
          },
          turnBlocked: noteTurnBlocked,
          cancelCalleeTurn: (callId) => {
            cancelledCalls.add(callId);
            queuedStarts.get(callId)?.abort();
            startingCalls.get(callId)?.abort();
            const subTurn = subTurns.get(callId);
            subTurn?.handle.cancel();
            closeCallStretch(callId, 'its call was stopped', 'user-stop');
            return subTurn !== undefined;
          },
          leadsInTurn: () => this.workingRoots.get(runId) ?? [],
          monitorsOf: (caller) =>
            this.monitors?.stillRunning(runId, caller) ?? [],
          resumeCallee: (callId, release) => {
            if (cancelRequested || cancelledCalls.has(callId)) {
              return false;
            }
            const subTurn = subTurns.get(callId);
            if (subTurn === undefined) {
              return closeCallStretch(callId, 'its stalled call was resumed');
            }
            callResumes.set(callId, release);
            subTurn.handle.cancel();
            return true;
          },
          messageCallee: (callId, text) => {
            const subTurn = subTurns.get(callId);
            if (
              subTurn === undefined ||
              cancelRequested ||
              cancelledCalls.has(callId)
            ) {
              return { delivered: false, reason: 'not_started' };
            }
            const { handle, callee, conversationId } = subTurn;
            const deliveryId = randomUUID();
            if (!handle.sendUserMessage({ text, images: [], deliveryId })) {
              return { delivered: false, reason: 'refused' };
            }
            brokerDeliveries.set(deliveryId, { callId, text });
            noteCallMessage(callId, text);
            // `deliverToCall`'s reason: a callee that is itself a caller may be
            // blocked waiting on ITS callees, and would read this only then.
            releaseWaitsFor(callee, conversationId);
            return {
              delivered: true,
              interrupts: this.adapterFor(callee.agent).getConfig().followUp
                .interrupts,
              deliveryId,
            };
          },
          oweNote: (conversationId, text) => {
            this.sessions.oweKeyNote(
              callSessionKey(runId, conversationId),
              text,
            );
          },
          // Per CONVERSATION: a member's callee turns say nothing about whether
          // its own conversation — or another call's — has a turn to answer in.
          isNodeLive: (caller) => liveConversations.has(caller),
          standsOnUserCard: (caller) =>
            callerConversationOf(caller) === null &&
            (cardsBeingKept.has(caller) ||
              this.approvals
                .listByRun(runId)
                .some(
                  (entry) =>
                    entry.memberId === caller &&
                    entry.deferred === true &&
                    entry.toolName === HOST_QUESTION_TOOL,
                )),
          tellLiveNode: tellConversation,
          wakeNode: (caller, news, results) => {
            const memberId = callerNodeOf(caller);
            const node = nodesById.get(memberId);
            // A member's OWN conversation only: a callee conversation has no turn
            // outside the calls it answers, and the broker continues it as a
            // call instead (`CallBroker.startOwnerTurn`). Waking the MEMBER for it
            // would open the wrong conversation, in a process with none of the
            // call's context.
            if (callerConversationOf(caller) !== null) {
              return false;
            }
            // `runFinished` is NOT a refusal any more, and this is the other
            // half of `reopenRun`: callers are steered to call ASYNC, end the
            // turn and expect to be started again, so a Manager that dispatched
            // after waking would otherwise never be told its Engineer had
            // finished. The wake itself is decided below, where it can await.
            if (node === undefined || cancelRequested) {
              return false;
            }
            // Cancelled meanwhile — every callee dies with the run, so there
            // is nothing left for this turn to answer or collect — or a run
            // that refuses to wake: nothing to do.
            let prompt = news;
            scheduleOwnTurn(memberId, caller, false, {
              ...(results === undefined
                ? {}
                : {
                    ready: withWakeResults(news, results).then((whole) => {
                      prompt = whole;
                    }),
                  }),
              onStopped: () => results?.returned(),
              // A follow-up raced the wake and the conversation is working
              // again: hand it the message inside that turn rather than
              // opening a second one on it. Asked of the CONVERSATION: a member
              // "live" only through a callee turn has no handle here, and the
              // prompt its wake was already counted as told went nowhere.
              // A turn that drops it — or is already ending and refuses it —
              // has it woken for again once that turn has ended.
              onBusy: (rewake) => {
                if (results !== undefined) {
                  results.busy();
                  return;
                }
                // Never into a turn it would interrupt: two turns in a row.
                if (!tellConversation(caller, prompt, rewake)) {
                  redeliverWhenEnded(caller, rewake);
                }
              },
              start: () => {
                void continueNode(node, prompt, [], false, results);
              },
            });
            return true;
          },
        },
        // What an earlier pass of this run left in the transcript — null on the
        // first pass. Read at follow-up time, where the transcript is read for
        // the member sessions too.
        run.callSeed,
      );
      // Daemon-side self-check: a dead endpoint degrades SILENTLY child-side
      // (claude exits 0 with an unreachable server), so probe our own route
      // once at run start and leave a system item when it fails. Advisory —
      // callers still launch; they just run without working call tools.
      this.selfCheckCallEndpoint(
        [...calleesOf.keys()]
          .map((id) => nodesById.get(id))
          .find((n): n is TeamMember => n !== undefined && callCapable(n)) ??
          null,
        mcpEndpointFor,
        (message) => {
          enqueue(async () => {
            await persistItem(null, 'system', null, { message });
          });
        },
      );
    };
    if (calleesOf.size > 0) {
      registerCalls();
    }
    // A change to this run's team (`changeRunTeam`), made while this pass runs
    // or after it ended and before the next one: a wake continues the lead in
    // this pass, so its members, callees, blocks and tools move together, and a
    // pass that started with nobody to call registers its calls now.
    this.liveRosters.set(runId, (next, left, moves, windowMoved) => {
      for (const id of windowMoved) {
        nodeWindows.delete(id);
        windowGenerations.set(id, (windowGenerations.get(id) ?? 0) + 1);
      }
      for (const [id, from] of moves) {
        if (!sessionMoves.has(id)) {
          sessionMoves.set(id, from);
        }
      }
      for (const member of next.members) {
        const at = nodes.findIndex((node) => node.id === member.id);
        if (at === -1) {
          nodes.push(member);
        } else {
          nodes[at] = member;
        }
        nodesById.set(member.id, member);
      }
      departed.clear();
      for (const id of left) {
        departed.add(id);
      }
      calleesOf.clear();
      for (const [caller, callees] of callMapOf(
        nodes,
        departed,
        this.scopeOf(runId, run.lead),
      )) {
        calleesOf.set(caller, callees);
      }
      onDemand.clear();
      for (const id of onDemandMemberIds(next)) {
        onDemand.add(id);
      }
      blocksOf.clear();
      for (const [memberId, blocks] of instructionBlocksByMember(next)) {
        blocksOf.set(memberId, blocks);
      }
      registerMemberTools();
      if (!callsRegistered && calleesOf.size > 0) {
        registerCalls();
      }
      return 'now';
    });

    // Ahead of the seed, because these are facts about the run's CONFIGURATION
    // rather than about anything an agent did: a member named a setting its CLI
    // cannot honour. The value is dropped either way (see
    // `withResolvedNodeSettings`) — this is what stops the drop being silent
    // for a team that arrived as YAML, where the team editor never had the
    // chance to refuse the field.
    for (const setting of dropped) {
      enqueue(async () => {
        await persistItem(null, 'system', null, {
          message:
            `'${setting.name}' names ${setting.setting} (${setting.value}) ` +
            `that will be ignored: ${setting.reason}`,
        });
      });
    }
    // Seed message first, then the trigger member starts — unless this pass carries a
    // follow-up, whose row the route has already written.
    if (!run.seedPersisted) {
      enqueue(async () => {
        await persistItem(
          null,
          'message',
          'user',
          messagePayload(
            { text: seedPrompt, storedText: run.storedSeed },
            run.seedAttachments,
            undefined,
            undefined,
            run.seedTypedAt,
          ),
          run.seedMessageId,
        );
      });
    }
    liveControl = {
      resizeTurnCap: () => activeTurns.resize(this.turnCap()),
      deliver: deliverFollowUp,
      deliverToCall,
      joinThreadMessage,
      joinConversation: (caller, join) => {
        if (!tellConversation(caller, join.prompt, join.onDropped)) {
          return false;
        }
        enqueue(async () => {
          await persistItem(callerNodeOf(caller), 'system', null, join.row);
        });
        return true;
      },
      pinPoolMember: (memberId, member, row) =>
        new Promise((resolve, reject) => {
          enqueue(async () => {
            try {
              if (liveConversations.has(memberId)) {
                resolve('busy');
                return;
              }
              const from = nodePoolMembers.get(memberId) ?? 1;
              const moved = member !== from;
              if (!moved && nodePoolPins.has(memberId)) {
                resolve('unchanged');
                return;
              }
              const previousSessionId = moved
                ? (nodeSessionIds.get(memberId) ??
                  resumeSessions.get(memberId) ??
                  null)
                : null;
              if (moved) {
                const sessionKey = nodeSessionKey(runId, memberId);
                this.sessions.retire(
                  sessionKey,
                  'the user moved its conversation to another pool member',
                );
                this.compactionBaselines.delete(sessionKey);
                nodeSessionIds.delete(memberId);
                resumeSessions.delete(memberId);
                nodeWindows.delete(memberId);
                nodePoolMembers.set(memberId, member);
                nodePoolExcerpts.add(memberId);
                await this.nodeStateDao.clearConversation(runId, memberId, em);
              }
              nodePoolPins.add(memberId);
              await persistItem(
                memberId,
                'system',
                null,
                row(from, previousSessionId, moved),
              );
              resolve('now');
            } catch (err) {
              reject(err);
            }
          });
        }),
    };
    this.liveRuns.set(runId, liveControl);
    run.restart?.afterRegister?.(run.seedImages);
    schedule();
  }

  /**
   * Probe the run's own MCP route with a JSON-RPC initialize and report a
   * failure through `onFailure` (`probeCallEndpoint` says what counts as one).
   * Fire-and-forget: the pass never waits on it. No call-capable caller →
   * nothing to check.
   */
  private selfCheckCallEndpoint(
    caller: TeamMember | null,
    mcpEndpointFor: (node: TeamMember) => { url: string; token: string } | null,
    onFailure: (message: string) => void,
  ): void {
    if (!caller) {
      return;
    }
    const endpoint = mcpEndpointFor(caller);
    if (!endpoint) {
      onFailure(
        'agent-call endpoint unavailable (no bound port or call token) — callers run without call tools',
      );
      return;
    }
    void probeCallEndpoint(endpoint).then((failure) => {
      if (failure !== null) {
        onFailure(
          `agent-call endpoint self-check failed (${failure}) — callers may run without call tools`,
        );
      }
    });
  }

  private async persist(
    em: EntityManager,
    runId: string,
    memberId: string | null,
    seq: number,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
    createdAt?: Date,
    id?: string,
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
        payload: this.writesCompaction(runId, payload)
          ? withCompactionTurnMark(kind, role, payload)
          : this.approvals.verdictRow(runId, kind, payload),
        createdAt,
        ...(id === undefined ? {} : { id }),
      },
    );
  }

  private writesCompaction(runId: string, payload: unknown): boolean {
    const key = this.compactingRowsKey(payload);
    return (
      key !== null && this.compactingRowOwners.get(runId)?.has(key) === true
    );
  }
}

function isCallMode(value: string): value is CallMode {
  return (CALL_MODES as readonly string[]).includes(value);
}
