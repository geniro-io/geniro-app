import { Inject, Logger, type OnModuleDestroy, Optional } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  type WsResponse,
} from '@nestjs/websockets';
import { BaseException } from '@packages/common';
import type { Subscription } from 'rxjs';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';

import { cameViaRemote } from '../../../auth/remote-marker';
import { RUNTIME_TOKEN, type RuntimeInfo } from '../../../auth/runtime';
import { enforceWsHandshakeAuth } from '../../../auth/ws-auth';
import { AgentLibraryEventBus } from '../../agent-library/services/agent-library-events.bus';
import {
  HOME_CARD_TOOLS,
  MAX_ANSWER_LENGTH,
  MAX_OPTION_ID_LENGTH,
} from '../../agents/chat.types';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import {
  CARD_REPORT_WAIT_MS,
  CardReportsService,
} from '../../agents/services/card-reports.service';
import { PartialStreamService } from '../../agents/services/partial-stream.service';
import { PullRequestStandings } from '../../agents/services/pull-request-standings';
import { ResourceAlertEventBus } from '../../agents/services/resource-alert-events.bus';
import { SubagentRecoveryService } from '../../agents/services/subagent-recovery.service';
import {
  extractBooleanField,
  extractStringField,
} from '../../agents/utils/ws-payload';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { BackgroundJobsRegistry } from '../../background-jobs/services/background-jobs.registry';
import { BROWSER_REPLY_MAX_BYTES } from '../../browser/browser.types';
import { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import { CommandCenterEventBus } from '../../command-center/services/command-center-events.bus';
import { DebugLogService } from '../../diagnostics/services/debug-log.service';
import { EmbeddingIndexService } from '../../embeddings/services/embedding-index.service';
import { KnowledgeEventBus } from '../../knowledge/services/knowledge-events.bus';
import { LessonsEventBus } from '../../lessons/services/lessons-events.bus';
import { MachineForwardService } from '../../machine-chats/services/machine-forward.service';
import { MachineSocketsService } from '../../machine-chats/services/machine-sockets.service';
import { MachineSetup } from '../../machine-setup/services/machine-setup.service';
import { HomeStores } from '../../machine-sync/services/home-stores.service';
import {
  HOME_ANSWER_MS,
  HomeAsks,
} from '../../machines/services/home-asks.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { McpRegistryEventBus } from '../../mcp-registry/services/mcp-registry-events.bus';
import { MemoryEventBus } from '../../memory/services/memory-events.bus';
import { PluginEventBus } from '../../plugins/services/plugin-events.bus';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { ScheduleEventBus } from '../../schedules/services/schedule-events.bus';
import { ShareEventBus } from '../../shares/services/share-events.bus';
import { TeamAnalysisEventBus } from '../../stats/services/team-analysis-events.bus';
import { UsageEventBus } from '../../stats/services/usage-events.bus';
import { SuggestedReplyWriterService } from '../../suggested-replies/services/suggested-reply-writer.service';
import { SystemAnalysisEventBus } from '../../system-analysis/services/system-analysis-events.bus';
import { TaskEventBus } from '../../tasks/services/task-events.bus';
import { TeamLibraryEventBus } from '../../teams/services/team-library-events.bus';
import { TriggerEventBus } from '../../triggers/services/trigger-events.bus';
import { WsPresenceService } from '../services/ws-presence.service';

interface VerdictAck {
  runId: string | null;
  requestId: string | null;
  status: 'applied' | 'expired' | 'invalid';
}

interface ExtractedVerdict {
  runId: string;
  requestId: string;
  allow: boolean;
  answer?: string;
  optionId?: string;
}

/**
 * Defensively read a `verdict` payload: `{runId, requestId, allow, answer?}`.
 * `answer` is the user's picked option / typed text for a question card
 * (AskUserQuestion, M4) — optional and only honored as a non-empty string, so
 * the plain approve/deny wire stays byte-compatible.
 *
 * TWIN PARSER: the renderer produces this envelope in
 * `DaemonClient.sendVerdict` (apps/ui/src/renderer/daemon-client.ts) — no
 * daemon↔renderer shared package exists, so a shape change here must be
 * mirrored there, and vice versa.
 */
function extractVerdict(data: unknown): ExtractedVerdict | null {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const { runId, requestId, allow, answer, optionId } = data as {
    runId?: unknown;
    requestId?: unknown;
    allow?: unknown;
    answer?: unknown;
    optionId?: unknown;
  };
  if (
    typeof runId !== 'string' ||
    runId.length === 0 ||
    typeof requestId !== 'string' ||
    requestId.length === 0 ||
    typeof allow !== 'boolean' ||
    (answer !== undefined &&
      (typeof answer !== 'string' ||
        answer.length === 0 ||
        answer.length > MAX_ANSWER_LENGTH)) ||
    (optionId !== undefined &&
      (typeof optionId !== 'string' ||
        optionId.length === 0 ||
        optionId.length > MAX_OPTION_ID_LENGTH))
  ) {
    return null;
  }
  return {
    runId,
    requestId,
    allow,
    answer: typeof answer === 'string' ? answer : undefined,
    ...(typeof optionId === 'string' ? { optionId } : {}),
  };
}

const RUN_ROOM_PREFIX = 'run:';

/** Socket.IO room a client joins to receive one run's streamed items. */
function runRoom(runId: string): string {
  return `${RUN_ROOM_PREFIX}${runId}`;
}

/**
 * The room a client joins to receive the debug log.
 *
 * Not keyed by anything: the log is daemon-wide, and there is exactly one of
 * it. A room rather than a broadcast because nobody should receive this unless
 * they opened the panel — with `agent-stdio` on it is thousands of lines a
 * turn, and a client that is not showing them would be paying to throw them
 * away.
 */
const DEBUG_ROOM = 'debug';

/** Defensively read a runId from a `join`/`leave` payload (string or `{runId}`). */
function extractRunId(data: unknown): string | null {
  return extractStringField(data, 'runId');
}

/** The room every socket of the Mac's own windows joins — never a paired device's. */
const DESKTOP_ROOM = 'desktop';

/** The key a settings card's report is matched on: the run and the card's request. */
function cardReportKey(runId: string, requestId: string): string {
  return JSON.stringify([runId, requestId]);
}

/**
 * A settings card's report from the window that applied it.
 *
 * TWIN PARSER: `sendCardReport` in apps/ui/src/renderer/daemon-client.ts writes
 * this shape.
 */
const CardReportWireSchema = z.object({
  runId: z.string().min(1).max(128),
  requestId: z.string().min(1).max(128),
  outcome: z.enum(['saved', 'not-saved']),
  revision: z.string().min(1).max(128).optional(),
  reason: z.string().min(1).max(500).optional(),
});

/**
 * Loopback notifications gateway (Socket.IO). The renderer authenticates with
 * the per-launch loopback token via the handshake `auth` payload (browsers
 * can't set an Authorization header on the WS upgrade). `cors.origin: '*'` is
 * safe — the daemon binds 127.0.0.1 only and the token is the real gate.
 *
 * M2 grows the M1 hello/echo stub into the live run-event channel: a single
 * subscription to {@link AgentEventBus} fans each persisted item out to its
 * run's room, and clients `join`/`leave` a run to stream it. Because items are
 * persisted before they reach the bus (persist-then-emit), a client that joins
 * late replays the history over REST first, then attaches here for live items,
 * de-duplicating on `seq`.
 */
@WebSocketGateway({
  path: '/ws',
  cors: { origin: '*' },
  maxHttpBufferSize: BROWSER_REPLY_MAX_BYTES,
})
export class NotificationsGateway
  implements
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnGatewayInit,
    OnModuleDestroy
{
  private readonly logger = new Logger(NotificationsGateway.name);
  /** The window that applied each settings card, until its report or the wait the daemon gives it. */
  private readonly cardReportSenders = new Map<
    string,
    { socketId: string; expiry: ReturnType<typeof setTimeout> }
  >();
  private busSubscription?: Subscription;
  private rowsMissedSubscription?: Subscription;
  private deltaSubscription?: Subscription;
  private statusSubscription?: Subscription;
  private activityTimeSubscription?: Subscription;
  private deletedSubscription?: Subscription;
  private changedSubscription?: Subscription;
  private groupsSubscription?: Subscription;
  private debugSubscription?: Subscription;
  private usageSubscription?: Subscription;
  private taskSubscription?: Subscription;
  private shareSubscription?: Subscription;
  private memorySubscription?: Subscription;
  private lessonsSubscription?: Subscription;
  private backgroundJobsSubscription?: Subscription;
  private systemAnalysesSubscription?: Subscription;
  private teamAnalysesSubscription?: Subscription;
  private knowledgeSubscription?: Subscription;
  private pluginsSubscription?: Subscription;
  private mcpRegistrySubscription?: Subscription;
  private embeddingsSubscription?: Subscription;
  private threadMessagesSubscription?: Subscription;
  private reviewCommentsSubscription?: Subscription;
  private suggestedRepliesClosedSubscription?: Subscription;
  private commandCenterSubscription?: Subscription;
  private userItemsSubscription?: Subscription;
  private projectSubscription?: Subscription;
  private scheduleSubscription?: Subscription;
  private triggerSubscription?: Subscription;
  private teamLibrarySubscription?: Subscription;
  private agentLibrarySubscription?: Subscription;
  private resourceAlertSubscription?: Subscription;
  private stopSignInsChanged?: () => void;
  private stopMachineSetupChanged?: () => void;
  private stopHomeChanged?: () => void;
  private stopStandingsChanged?: () => void;
  private stopAppSettingsChanged?: () => void;
  private stopSuggestedRepliesChanged?: () => void;
  private stopMachinesChanged?: () => void;
  /**
   * Debug fan-out failures, counted rather than logged.
   *
   * Logging one would feed the very stream that just failed — `this.logger`
   * writes into the debug sink — so an emit error would produce an entry,
   * which would fail to emit, which would log again. A counter breaks that
   * loop; the diagnostics report is where it surfaces.
   */
  private debugEmitFailures = 0;

  constructor(
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
    private readonly bus: AgentEventBus,
    private readonly approvals: ApprovalRegistry,
    private readonly presence: WsPresenceService,
    private readonly debugLog: DebugLogService,
    private readonly usage: UsageEventBus,
    private readonly tasks: TaskEventBus,
    private readonly partials: PartialStreamService,
    private readonly subagents: SubagentRecoveryService,
    private readonly shares: ShareEventBus,
    private readonly memories: MemoryEventBus,
    private readonly projects: ProjectEventBus,
    private readonly knowledge: KnowledgeEventBus,
    private readonly resourceAlerts: ResourceAlertEventBus,
    private readonly browserBridge: BrowserBridgeService,
    @Optional() private readonly lessons?: LessonsEventBus,
    @Optional() private readonly commandCenter?: CommandCenterEventBus,
    @Optional() private readonly backgroundJobs?: BackgroundJobsRegistry,
    @Optional() private readonly systemAnalyses?: SystemAnalysisEventBus,
    @Optional() private readonly embeddings?: EmbeddingIndexService,
    @Optional() private readonly plugins?: PluginEventBus,
    @Optional() private readonly cardReports?: CardReportsService,
    @Optional() private readonly schedules?: ScheduleEventBus,
    @Optional() private readonly mcpRegistry?: McpRegistryEventBus,
    @Optional() private readonly accountSignIns?: AccountSignIns,
    @Optional() private readonly teamLibrary?: TeamLibraryEventBus,
    @Optional() private readonly pullRequestStandings?: PullRequestStandings,
    @Optional() private readonly appSettings?: AppSettingsSnapshotService,
    @Optional() private readonly agentLibrary?: AgentLibraryEventBus,
    @Optional() private readonly suggestedReplies?: SuggestedReplyWriterService,
    @Optional() private readonly triggers?: TriggerEventBus,
    @Optional() private readonly teamAnalyses?: TeamAnalysisEventBus,
    @Optional() private readonly machineRuns?: MachineRuns,
    @Optional() private readonly machineSockets?: MachineSocketsService,
    @Optional() private readonly machineChats?: MachineForwardService,
    @Optional() private readonly machineLinks?: MachineLinks,
    @Optional() private readonly machineSetup?: MachineSetup,
    @Optional() private readonly homeStores?: HomeStores,
    @Optional() private readonly homeAsks?: HomeAsks,
  ) {}

  afterInit(server: Server): void {
    // A browser request goes to the one socket that registered as the browser's
    // host and never to DESKTOP_ROOM: it acts with the Mac's own browser, and a
    // second window would run it twice.
    this.browserBridge.attachEmitter((socketId, event, payload) => {
      server.to(socketId).emit(event, payload);
    });
    // Isolate per-emit failures: a single throw from `emit` (or a bus error)
    // must not terminate this subscription, or ALL live streaming would die
    // silently for the rest of the daemon's life.
    this.busSubscription = this.bus.all({ copies: true }).subscribe({
      next: ({ runId, item }) => {
        try {
          server.to(runRoom(runId)).emit('item', item);
        } catch (err) {
          this.logger.error(
            `failed to emit item to ${runRoom(runId)}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`agent event bus errored: ${String(err)}`),
    });
    this.rowsMissedSubscription = this.bus
      .allRowsMissed({ copies: true })
      .subscribe({
        next: (missed) => {
          try {
            server.to(runRoom(missed.runId)).emit('rows_missed', missed);
          } catch (err) {
            this.logger.error(
              `failed to emit rows_missed to ${runRoom(missed.runId)}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`missed rows bus errored: ${String(err)}`),
      });
    // The EPHEMERAL live-text plane rides the same rooms, as its own event so
    // a client can ignore it entirely and still receive a complete transcript.
    // Isolated for the same reason as above: a throw here must not kill item
    // delivery, which is the durable half.
    this.deltaSubscription = this.bus.allDeltas({ copies: true }).subscribe({
      next: (delta) => {
        try {
          server.to(runRoom(delta.runId)).emit('agent_delta', delta);
        } catch (err) {
          this.logger.error(
            `failed to emit agent_delta to ${runRoom(delta.runId)}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`agent delta bus errored: ${String(err)}`),
    });
    // Run status goes to EVERY client, not to the run's room. A client only
    // joins the run it is showing, so a background run's badge had no way to
    // learn it had settled and lied until the next refetch. Isolated like the
    // two above.
    this.statusSubscription = this.bus.allStatuses({ copies: true }).subscribe({
      next: (status) => {
        try {
          server.emit('run_status', status);
        } catch (err) {
          this.logger.error(
            `failed to broadcast run_status for ${status.runId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`run status bus errored: ${String(err)}`),
    });
    // A row's time rides the same event, from a stream of its own so the
    // daemon's status subscribers never see it (`announceRowWritten`).
    this.activityTimeSubscription = this.bus
      .allActivityTimes({ copies: true })
      .subscribe({
        next: (status) => {
          try {
            server.emit('run_status', status);
          } catch (err) {
            this.logger.error(
              `failed to broadcast run_status for ${status.runId}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`run activity time bus errored: ${String(err)}`),
      });
    // A task write goes to EVERY client, not to a run's room — a board is not
    // scoped to one run, and a card can move from a window that has none of
    // this project's runs open at all. Isolated like its neighbours.
    this.taskSubscription = this.tasks.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('task_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast task_changed for ${change.taskId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`task event bus errored: ${String(err)}`),
    });
    // A share row written or removed goes to every DESKTOP client, whichever
    // run it has open: an agent's share waiting on sign-in must reach the
    // window that will ask the user. Never a paired device, which no share
    // route serves; and the event never carries the link.
    this.shareSubscription = this.shares.allChanges().subscribe({
      next: (change) => {
        try {
          server.to(DESKTOP_ROOM).emit('shares_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast shares_changed for ${change.shareId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`share event bus errored: ${String(err)}`),
    });
    // Goes to EVERY client, paired devices included: a phone reads the same
    // waiting list. The event names the thread, never a message.
    this.threadMessagesSubscription = this.bus
      .allThreadMessageChanges({ copies: true })
      .subscribe({
        next: (change) => {
          try {
            server.emit('thread_messages_changed', change);
          } catch (err) {
            this.logger.error(
              `failed to broadcast thread_messages_changed (${change.runId}): ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`thread message bus errored: ${String(err)}`),
      });
    // Goes to EVERY client, paired devices included: a phone reviews too.
    this.reviewCommentsSubscription = this.bus
      .allReviewCommentChanges({ copies: true })
      .subscribe({
        next: (change) => {
          try {
            server.emit('review_comments_changed', change);
          } catch (err) {
            this.logger.error(
              `failed to broadcast review_comments_changed (${change.runId}): ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`review comment bus errored: ${String(err)}`),
      });
    // Goes to EVERY client, the one that closed it included.
    this.suggestedRepliesClosedSubscription = this.bus
      .allSuggestedRepliesClosed()
      .subscribe({
        next: (closed) => {
          try {
            server.emit('suggested_reply_closed', closed);
          } catch (err) {
            this.logger.error(
              `failed to broadcast suggested_reply_closed (${closed.id}): ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`suggested reply bus errored: ${String(err)}`),
      });
    // Goes to EVERY client, paired devices included: the command center reads
    // the same board on the phone. Run ids and message ends only, never text.
    this.commandCenterSubscription = this.commandCenter
      ?.allChanges()
      .subscribe({
        next: (change) => {
          try {
            server.emit('command_center_changed', change);
          } catch (err) {
            this.logger.error(
              `failed to broadcast command_center_changed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`command center bus errored: ${String(err)}`),
      });
    // The user's own list, to EVERY client, paired devices included: the phone
    // reads and ticks it too. No payload; clients read the list over HTTP.
    this.userItemsSubscription = this.commandCenter
      ?.allItemChanges()
      .subscribe({
        next: () => {
          try {
            server.emit('user_items_changed');
          } catch (err) {
            this.logger.error(
              `failed to broadcast user_items_changed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`user items bus errored: ${String(err)}`),
      });
    // Goes to EVERY client, paired devices included: the phone shows the same
    // alert strip. No payload; clients read the list over HTTP.
    //
    // TWIN PARSER: `DaemonClient.onResourceAlertsChanged`
    // (apps/ui/src/renderer/daemon-client.ts) takes this event bare.
    this.resourceAlertSubscription = this.resourceAlerts
      .allChanges()
      .subscribe({
        next: () => {
          try {
            server.emit('resource_alerts_changed');
          } catch (err) {
            this.logger.error(
              `failed to broadcast resource_alerts_changed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`resource alert bus errored: ${String(err)}`),
      });
    // A memory write goes to EVERY client, paired devices included: the user
    // reads and edits memory from the phone too. The event names the entry,
    // never its text.
    this.memorySubscription = this.memories.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('memory_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast memory_changed (${change.change} ${change.memoryId ?? 'many'}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`memory event bus errored: ${String(err)}`),
    });
    // A lessons change goes to every client on the same terms: offers and
    // "Not reflected yet" are acted on from the phone too. It names the thread only.
    this.lessonsSubscription = this.lessons?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('lessons_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast lessons_changed (${change.runId ?? 'many'}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`lessons event bus errored: ${String(err)}`),
    });
    // A background job's change goes to every client: the title bar's list
    // re-reads on it. It names the kind only.
    this.backgroundJobsSubscription = this.backgroundJobs
      ?.allChanges()
      .subscribe({
        next: (change) => {
          try {
            server.emit('background_jobs_changed', change);
          } catch (err) {
            this.logger.error(
              `failed to broadcast background_jobs_changed (${change.kind}): ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(`background jobs registry errored: ${String(err)}`),
      });
    // A system analysis's change goes to every client: Settings' past analyses
    // re-read on it. It names the analysis only.
    this.systemAnalysesSubscription = this.systemAnalyses
      ?.allChanges()
      .subscribe({
        next: (change) => {
          try {
            server.emit('system_analyses_changed', change);
          } catch (err) {
            this.logger.error(
              `failed to broadcast system_analyses_changed (${change.runId}): ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        error: (err: unknown) =>
          this.logger.error(
            `system analysis event bus errored: ${String(err)}`,
          ),
      });
    // No payload: a client re-reads what waits on the team it shows.
    //
    // TWIN PARSER: `onTeamAnalysesChanged` in
    // apps/ui/src/renderer/daemon-client.ts listens for this event name.
    this.teamAnalysesSubscription = this.teamAnalyses
      ?.allChanges()
      .subscribe(() => {
        try {
          server.emit('team_analyses_changed', {});
        } catch (err) {
          this.logger.error(
            `failed to broadcast team_analyses_changed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });
    // A knowledge write goes to EVERY client, as a memory write does; the
    // event names the document and its place, never its text.
    this.knowledgeSubscription = this.knowledge.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('knowledge_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast knowledge_changed (${change.change} ${change.documentId ?? 'many'}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`knowledge event bus errored: ${String(err)}`),
    });
    // A plugin file write goes to EVERY client, paired devices included: the
    // chat's right panel and Settings → Plugins re-read on it. It names the
    // plugin only.
    this.pluginsSubscription = this.plugins?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('plugins_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast plugins_changed (${change.slug ?? 'many'}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`plugin event bus errored: ${String(err)}`),
    });
    this.mcpRegistrySubscription = this.mcpRegistry?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('mcp_registry_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast mcp_registry_changed (${change.scope ?? 'many'}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`MCP registry event bus errored: ${String(err)}`),
    });
    // Settings → Knowledge and search re-reads the status on it; it carries only why.
    this.embeddingsSubscription = this.embeddings?.changes().subscribe({
      next: (change) => {
        try {
          server.emit('embeddings_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast embeddings_changed (${change.reason}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`embeddings change bus errored: ${String(err)}`),
    });
    // A project write goes to EVERY client, paired devices included, like a
    // task write: the Projects page, the board and the composer all read it.
    this.projectSubscription = this.projects.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('projects_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast projects_changed for ${change.projectId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`project event bus errored: ${String(err)}`),
    });
    // A team library write goes to every client, paired devices included: every
    // surface that names a team by its library name reads the list again.
    this.teamLibrarySubscription = this.teamLibrary?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('teams_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast teams_changed for ${change.slug}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`team library event bus errored: ${String(err)}`),
    });
    this.agentLibrarySubscription = this.agentLibrary?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('saved_agents_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast saved_agents_changed for ${change.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`agent library event bus errored: ${String(err)}`),
    });
    // A schedule write or fire goes to every client, paired devices included:
    // the Scheduled page reads it on any of them.
    this.scheduleSubscription = this.schedules?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('schedules_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast schedules_changed for ${change.scheduleId ?? 'all'}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`schedule event bus errored: ${String(err)}`),
    });
    this.triggerSubscription = this.triggers?.allChanges().subscribe({
      next: (change) => {
        try {
          server.emit('triggers_changed', change);
        } catch (err) {
          this.logger.error(
            `failed to broadcast triggers_changed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`trigger event bus errored: ${String(err)}`),
    });
    // A DESTROYED run goes to every client, and it is the one announcement
    // whose absence a client cannot recover from on its own.
    //
    // `bus.allDeleted()` had three subscribers and all of them were inside the
    // daemon, so the fact never crossed the wire at all: whichever client
    // pressed Delete dropped the row itself, and every OTHER client kept a row
    // for a run that no longer existed — with no event able to correct it,
    // since `run_status` only ever describes runs that are still there. The
    // ghost then answered a click with `404 RUN_NOT_FOUND`, which is how a user
    // came to have a row they could neither open nor delete. REPORTED as "I
    // cant delete thread from app", against a run whose `runs`, `items` and
    // `node_state` rows had all been gone for minutes.
    //
    // No room, on `run_status`'s reasoning exactly: a client joins only the run
    // it is showing, and the row that has to disappear is in every client's
    // sidebar. Isolated like its neighbours.
    this.deletedSubscription = this.bus.allDeleted().subscribe({
      next: (runId) => {
        try {
          server.emit('run_deleted', { runId });
        } catch (err) {
          this.logger.error(
            `failed to broadcast run_deleted for ${runId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`run deleted bus errored: ${String(err)}`),
    });
    // A RE-FILED run goes to every client too, and for `run_deleted`'s
    // reason: archiving, renaming or pinning moves a row in every sidebar, and
    // a client joins only the run it is showing. Without it a thread archived
    // on the phone stayed on the desktop's desk — REPORTED as "I deleted
    // threads from mobile, but still can see it on PC".
    //
    // TWIN PARSER: `parseChangedRuns` in apps/ui/src/renderer/daemon-client.ts
    // reads this `{runs}` envelope; a shape change here is mirrored there.
    this.changedSubscription = this.bus.allChanged({ copies: true }).subscribe({
      next: (runs) => {
        try {
          server.emit('runs_changed', { runs });
        } catch (err) {
          this.logger.error(
            `failed to broadcast runs_changed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`run changed bus errored: ${String(err)}`),
    });
    // A recorded turn goes to EVERY client, like `run_status` and for the
    // mirror-image reason: the page that cares is Stats, which belongs to no
    // run's room — it is about all of them at once. It is a handful of bytes
    // per finished turn, and without it an open Stats page kept showing the
    // totals it was opened on while the agent went on spending. Isolated like
    // its neighbours, so a throw here cannot take transcript delivery with it.
    // The sidebar's GROUP list changed, for every client, on `runs_changed`'s
    // reasoning: a group made or deleted on the phone has to appear or vanish
    // on the desktop too, and a client joins only the run it is showing. No
    // payload — the client re-reads `GET /v1/groups`, the one answer it
    // already draws groups from.
    //
    // TWIN PARSER: `onGroupsChanged` in apps/ui/src/renderer/daemon-client.ts
    // listens for this event name; renaming it here is mirrored there.
    this.groupsSubscription = this.bus.allGroupsChanged().subscribe({
      next: () => {
        try {
          server.emit('groups_changed', {});
        } catch (err) {
          this.logger.error(
            `failed to broadcast groups_changed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`groups changed bus errored: ${String(err)}`),
    });
    // No payload: a client re-reads `POST /v1/auth/needed` for the accounts
    // its open run uses.
    //
    // TWIN PARSER: `onSignInsChanged` in apps/ui/src/renderer/daemon-client.ts
    // listens for this event name; renaming it here is mirrored there.
    this.stopSignInsChanged = this.accountSignIns?.onChanged(() => {
      try {
        server.emit('sign_ins_changed', {});
      } catch (err) {
        this.logger.error(
          `failed to broadcast sign_ins_changed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
    // TWIN PARSER: `onMachineSetupChanged` in apps/ui/src/renderer/daemon-client.ts
    this.stopMachineSetupChanged = this.machineSetup?.onChanged(() => {
      try {
        server.emit('machine_setup_changed', {});
      } catch (err) {
        this.logger.error(
          `failed to broadcast machine_setup_changed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
    // TWIN PARSER: `MachineSocketsService`, on the Mac whose id it names.
    this.stopHomeChanged = this.homeStores?.onChanged((home) => {
      try {
        server.emit('home_changed', { home });
      } catch (err) {
        this.logger.error(
          `failed to broadcast home_changed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
    // No payload: a paired device re-reads the settings it draws, the theme
    // first, since no Electron push reaches it.
    //
    // TWIN PARSER: `onAppSettingsChanged` in apps/ui/src/renderer/daemon-client.ts
    // listens for this event name.
    this.stopAppSettingsChanged = this.appSettings?.onChanged(() => {
      try {
        server.emit('app_settings_changed', {});
      } catch (err) {
        this.logger.error(
          `failed to broadcast app_settings_changed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
    // No payload: a client re-reads `GET /v1/suggested-replies/status`.
    this.stopSuggestedRepliesChanged = this.suggestedReplies?.onStatusChanged(
      () => {
        try {
          server.emit('suggested_replies_changed', {});
        } catch (err) {
          this.logger.error(
            `failed to broadcast suggested_replies_changed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    );
    this.stopMachinesChanged = this.machineLinks?.onChanged(() => {
      server.emit('machines_changed', {});
    });
    if (this.machineSockets !== undefined) {
      server.of('/').adapter.on('delete-room', (room: string) => {
        if (room.startsWith(RUN_ROOM_PREFIX)) {
          this.machineSockets?.unwatch(room.slice(RUN_ROOM_PREFIX.length));
        }
      });
    }
    // No payload: an open team thread re-reads its notes, whose sheet and
    // settled pointers these decide.
    //
    // TWIN PARSER: `onPullRequestStandingsChanged` in
    // apps/ui/src/renderer/daemon-client.ts listens for this event name.
    this.stopStandingsChanged = this.pullRequestStandings?.onChanged(() => {
      try {
        server.emit('pull_request_standings_changed', {});
      } catch (err) {
        this.logger.error(
          `failed to broadcast pull_request_standings_changed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
    this.usageSubscription = this.usage.all().subscribe({
      next: (event) => {
        try {
          server.emit('usage_recorded', event);
        } catch (err) {
          this.logger.error(
            `failed to broadcast usage_recorded for ${event.runId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
      error: (err: unknown) =>
        this.logger.error(`usage event bus errored: ${String(err)}`),
    });
    // The debug log goes to the DEBUG_ROOM, not to every client — the one
    // stream here that nobody should receive by default. It carries the raw
    // agent conversation when that channel is on, at thousands of lines a
    // turn, and a client that never opened the panel has no use for a single
    // one of them. Joining the room is the act of opening the panel.
    //
    // Isolated like its neighbours: a throw in this fan-out must not be able
    // to kill transcript delivery, which is the half the app depends on.
    this.debugSubscription = this.debugLog.stream().subscribe({
      next: (entry) => {
        try {
          server.to(DEBUG_ROOM).emit('debug', entry);
        } catch {
          // Deliberately NOT `this.logger.error`: that call is itself a source
          // of debug entries, so logging a fan-out failure through it feeds
          // the stream that just failed and recurses. The counter is what
          // records it instead.
          this.debugEmitFailures += 1;
        }
      },
      error: () => {
        this.debugEmitFailures += 1;
      },
    });
  }

  onModuleDestroy(): void {
    for (const sender of this.cardReportSenders.values()) {
      clearTimeout(sender.expiry);
    }
    this.cardReportSenders.clear();
    this.busSubscription?.unsubscribe();
    this.rowsMissedSubscription?.unsubscribe();
    this.deltaSubscription?.unsubscribe();
    this.statusSubscription?.unsubscribe();
    this.activityTimeSubscription?.unsubscribe();
    this.taskSubscription?.unsubscribe();
    this.scheduleSubscription?.unsubscribe();
    this.triggerSubscription?.unsubscribe();
    this.teamLibrarySubscription?.unsubscribe();
    this.agentLibrarySubscription?.unsubscribe();
    this.shareSubscription?.unsubscribe();
    this.memorySubscription?.unsubscribe();
    this.lessonsSubscription?.unsubscribe();
    this.backgroundJobsSubscription?.unsubscribe();
    this.systemAnalysesSubscription?.unsubscribe();
    this.teamAnalysesSubscription?.unsubscribe();
    this.knowledgeSubscription?.unsubscribe();
    this.pluginsSubscription?.unsubscribe();
    this.mcpRegistrySubscription?.unsubscribe();
    this.embeddingsSubscription?.unsubscribe();
    this.threadMessagesSubscription?.unsubscribe();
    this.reviewCommentsSubscription?.unsubscribe();
    this.suggestedRepliesClosedSubscription?.unsubscribe();
    this.commandCenterSubscription?.unsubscribe();
    this.userItemsSubscription?.unsubscribe();
    this.projectSubscription?.unsubscribe();
    this.resourceAlertSubscription?.unsubscribe();
    this.deletedSubscription?.unsubscribe();
    this.changedSubscription?.unsubscribe();
    this.groupsSubscription?.unsubscribe();
    this.stopSignInsChanged?.();
    this.stopMachineSetupChanged?.();
    this.stopHomeChanged?.();
    this.stopStandingsChanged?.();
    this.stopAppSettingsChanged?.();
    this.stopSuggestedRepliesChanged?.();
    this.stopMachinesChanged?.();
    this.debugSubscription?.unsubscribe();
    this.usageSubscription?.unsubscribe();
  }

  /**
   * Start/stop receiving debug entries on this socket.
   *
   * A room rather than a per-socket flag so the fan-out stays one `emit` no
   * matter how many clients are watching, exactly like the run rooms.
   */
  @SubscribeMessage('debug_subscribe')
  async debugSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: unknown,
  ): Promise<WsResponse<{ subscribed: boolean }>> {
    // Default TRUE: `debug_subscribe` with no body plainly means "subscribe",
    // and a missing field must not silently mean the opposite.
    const on = extractBooleanField(data, 'on') ?? true;
    if (on) {
      await client.join(DEBUG_ROOM);
    } else {
      await client.leave(DEBUG_ROOM);
    }
    return { event: 'debug_subscribed', data: { subscribed: on } };
  }

  handleConnection(client: Socket): void {
    if (!enforceWsHandshakeAuth(client, this.runtime)) {
      // Deliberately NOT counted: a socket that failed the token check was
      // never a client, and counting it would keep the daemon believing
      // someone is using it.
      return;
    }
    this.presence.opened(client.id);
    // The Mac's own windows, apart from a paired device's socket (stamped by
    // the LAN gateway): share changes go to these only, as every share route
    // is desktop-only.
    if (!cameViaRemote(client.handshake.headers ?? {})) {
      void client.join(DESKTOP_ROOM);
    }
    client.emit('hello', { version: this.runtime.version });
  }

  handleDisconnect(client: Socket): void {
    this.presence.closed(client.id);
    this.browserBridge.unregister(client.id);
    this.homeAsks?.left(client.id);
  }

  /**
   * The Geniro of the owner's Mac says which one it is: chats it started here
   * ask it what only it can answer. TWIN: `MachineSocketsService`.
   */
  @SubscribeMessage('home_here')
  homeHere(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: unknown,
  ): void {
    const home = extractStringField(data, 'home');
    if (home === null || cameViaRemote(client.handshake.headers ?? {})) {
      return;
    }
    this.homeAsks?.arrived(home, client.id, (asked) =>
      client.timeout(HOME_ANSWER_MS).emitWithAck('home_ask', asked),
    );
  }

  /**
   * The desktop window offers to host the in-app browser. Refused from a paired
   * device's socket: the browser is the Mac's.
   */
  @SubscribeMessage('browser_host')
  browserHost(@ConnectedSocket() client: Socket): void {
    if (cameViaRemote(client.handshake.headers ?? {})) {
      this.logger.debug('refused browser_host from a remote socket');
      return;
    }
    this.browserBridge.register(client.id);
  }

  /**
   * An answer to a `browser_request`.
   *
   * TWIN PARSER: the renderer emits this envelope from
   * `apps/ui/src/renderer/daemon-client.ts`; the shape is `BrowserReplySchema`
   * (`v1/browser/browser.types.ts`).
   */
  @SubscribeMessage('browser_reply')
  browserReply(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: unknown,
  ): void {
    this.browserBridge.reply(client.id, data);
  }

  @SubscribeMessage('join')
  async join(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: unknown,
  ): Promise<WsResponse<{ runId: string | null }>> {
    const runId = extractRunId(data);
    if (runId) {
      await client.join(runRoom(runId));
      if (this.machineRuns?.has(runId) === true) {
        this.machineSockets?.watch(runId);
        return { event: 'joined', data: { runId } };
      }
      this.subagents.schedule(runId);
      // The live plane as it stands, to this socket alone. A delta is
      // published only when its figure changes and the room kept nothing for
      // a client that was not in it, so a thread reopened mid-turn started on
      // an empty plane — and its header lost the running spend until the next
      // reading moved. Sent before `joined`, so the client holds the plane by
      // the time it learns the join landed.
      for (const delta of this.partials.snapshot(runId)) {
        client.emit('agent_delta', delta);
      }
    }
    return { event: 'joined', data: { runId } };
  }

  @SubscribeMessage('leave')
  leave(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: unknown,
  ): WsResponse<{ runId: string | null }> {
    const runId = extractRunId(data);
    if (runId) {
      void client.leave(runRoom(runId));
    }
    return { event: 'left', data: { runId } };
  }

  /**
   * The elicitation card's answer: routes a tool-approval verdict to the
   * paused `ask`-mode turn via the {@link ApprovalRegistry}. The acknowledgment
   * distinguishes applied, expired, and retryable-invalid payloads. The socket
   * is already token-authenticated at `handleConnection`.
   *
   * TWIN PARSER: the `verdict_ack` reply shape is re-declared by the renderer
   * as `VerdictAck` (apps/ui/src/renderer/daemon-client.ts) — a shape change
   * here must be mirrored there, and vice versa.
   */
  @SubscribeMessage('verdict')
  takeVerdict(
    @MessageBody() data: unknown,
    @ConnectedSocket() client: Socket,
  ): WsResponse<VerdictAck> | Promise<WsResponse<VerdictAck>> {
    const parsed = extractVerdict(data);
    return parsed !== null && this.machineRuns?.has(parsed.runId) === true
      ? this.verdictElsewhere(
          parsed,
          cameViaRemote(client.handshake.headers ?? {}),
          client.id,
        )
      : this.verdict(data, client);
  }

  /** A yes in this Geniro's own window to a card about what the Mac of its chat keeps. */
  private waitsForHome({ runId, requestId, allow }: ExtractedVerdict): boolean {
    return (
      allow &&
      this.homeAsks?.isAway(runId) === true &&
      this.approvals
        .listByRun(runId)
        .some(
          (card) =>
            card.requestId === requestId && HOME_CARD_TOOLS.has(card.toolName),
        )
    );
  }

  verdict(data: unknown, client?: Socket): WsResponse<VerdictAck> {
    const parsed = extractVerdict(data);
    if (!parsed) {
      return {
        event: 'verdict_ack',
        data: {
          runId: extractStringField(data, 'runId'),
          requestId: extractStringField(data, 'requestId'),
          status: 'invalid',
        },
      };
    }
    const via =
      client === undefined || cameViaRemote(client.handshake.headers ?? {})
        ? 'remote'
        : 'desktop';
    // A paired device's Approve on a card only the Mac may approve: not
    // applied and not expired, so the card stays live everywhere.
    if (
      this.approvals.waitsForMac(
        parsed.runId,
        parsed.requestId,
        parsed.allow,
        via,
      ) ||
      this.waitsForHome(parsed)
    ) {
      return {
        event: 'verdict_ack',
        data: {
          runId: parsed.runId,
          requestId: parsed.requestId,
          status: 'invalid',
        },
      };
    }
    const applied = this.approvals.resolve(
      parsed.runId,
      parsed.requestId,
      parsed.allow,
      parsed.answer,
      parsed.optionId,
      via,
    );
    if (applied && client !== undefined) {
      this.expectCardReport(parsed.runId, parsed.requestId, client.id);
    }
    return {
      event: 'verdict_ack',
      data: {
        runId: parsed.runId,
        requestId: parsed.requestId,
        status: applied ? 'applied' : 'expired',
      },
    };
  }

  /**
   * A settings card's report. Only the window that applied the card may send
   * it, within the wait the daemon gives the card; any other report is refused.
   *
   * TWIN PARSER: `sendCardReport` in apps/ui/src/renderer/daemon-client.ts writes
   * this shape.
   */
  @SubscribeMessage('card_report')
  cardReport(
    @MessageBody() data: unknown,
    @ConnectedSocket() client: Socket,
  ): void {
    const parsed = CardReportWireSchema.safeParse(data);
    if (!parsed.success) {
      return;
    }
    const key = cardReportKey(parsed.data.runId, parsed.data.requestId);
    const sender = this.cardReportSenders.get(key);
    if (sender === undefined || sender.socketId !== client.id) {
      this.logger.warn(
        `card_report refused: not from the window that applied its card (run ${parsed.data.runId})`,
      );
      return;
    }
    clearTimeout(sender.expiry);
    this.cardReportSenders.delete(key);
    this.cardReports?.report(parsed.data);
  }

  /** The card stands on another machine: what it says of the answer is what the window hears. */
  private async verdictElsewhere(
    { runId, requestId, ...verdict }: ExtractedVerdict,
    guest: boolean,
    socketId: string,
  ): Promise<WsResponse<VerdictAck>> {
    const status = await this.machineChats
      ?.act({
        runId,
        method: 'POST',
        path: `/v1/chats/${encodeURIComponent(runId)}/questions/${encodeURIComponent(requestId)}/verdict`,
        body: verdict,
        guest,
      })
      .then(
        () => 'applied' as const,
        (error: unknown) =>
          error instanceof BaseException &&
          error.errorCode === 'QUESTION_CLOSED'
            ? ('expired' as const)
            : ('invalid' as const),
      );
    if (status === 'applied') {
      this.expectCardReport(runId, requestId, socketId);
    }
    return {
      event: 'verdict_ack',
      data: { runId, requestId, status: status ?? 'invalid' },
    };
  }

  /** A card a window applied expects that window's report for the wait the daemon gives it. */
  private expectCardReport(
    runId: string,
    requestId: string,
    socketId: string,
  ): void {
    const key = cardReportKey(runId, requestId);
    clearTimeout(this.cardReportSenders.get(key)?.expiry);
    const expiry = setTimeout(() => {
      this.cardReportSenders.delete(key);
    }, CARD_REPORT_WAIT_MS);
    expiry.unref();
    this.cardReportSenders.set(key, { socketId, expiry });
  }

  @SubscribeMessage('echo')
  echo(@MessageBody() data: unknown): WsResponse<unknown> {
    return { event: 'echo', data };
  }
}
