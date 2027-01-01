import { readAgentCallEvents } from './agent-event-payload';
import { compactionFacts } from './compaction-payload';
import { readMonitorNotice } from './monitor-payload';
import {
  type PermissionEnded,
  type PermissionGiven,
  readPermissionEnded,
  readPermissionGiven,
} from './permission-payload';
import {
  type PluginMessageRowView,
  readPluginMessageRow,
} from './plugin-message-payload';
import {
  type PullRequestMergedNote,
  type PullRequestNews,
  pullRequestWakeRest,
  readPullRequestMerged,
  readPullRequestNews,
} from './pull-request-news-payload';
import { readSettingsNoticeRow } from './settings-notice-payload';
import {
  isCliAuthored,
  isInfoNotice,
  isMcpNotesRow,
  isWarningNotice,
  noticeCaption,
  readLateResultWake,
  readMcpNotes,
} from './system-payload';
import { readThreadMessageRow } from './thread-message-payload';
import { recordOf } from './tool-result-text';
import { payloadString } from './transcript-payload';

const GOAL_EVENT_KINDS = [
  'check_passed',
  'check_failed',
  'out_of_date',
  'goal_changed',
  'goal_dropped',
  'goal_removed',
  'goal_reopened',
  'confirm_asked',
  'success_refused',
] as const;

export interface GoalEventView {
  readonly kind: (typeof GOAL_EVENT_KINDS)[number];
  readonly title: string;
  readonly detail: string | null;
}

/**
 * What happened to a run's goals, from a `system` row's `goalEvent`.
 *
 * TWIN PARSER: `GoalEventRow` in `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export function readGoalEvent(payload: unknown): GoalEventView | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const event = (payload as { goalEvent?: unknown }).goalEvent;
  if (event === null || typeof event !== 'object') {
    return null;
  }
  const bag = event as Record<string, unknown>;
  const kind = GOAL_EVENT_KINDS.find((known) => known === bag.kind);
  if (kind === undefined || typeof bag.title !== 'string' || bag.title === '') {
    return null;
  }
  return {
    kind,
    title: bag.title,
    detail: typeof bag.detail === 'string' ? bag.detail : null,
  };
}

/**
 * A saved agent that joined the run or was taken out of it, from a `system`
 * row's `agentJoined`.
 *
 * TWIN PARSER: the run notes of `agent-calls.service.ts` in the daemon.
 */
export interface AgentJoinedNote {
  readonly memberId: string;
  /** Null on the row that takes the agent out. */
  readonly agentId: string | null;
  readonly phase: 'joined' | 'back' | 'left';
}

const AGENT_JOINED_PHASES = ['joined', 'back', 'left'] as const;

export function readAgentJoined(payload: unknown): AgentJoinedNote | null {
  const bag = recordOf(recordOf(payload)?.agentJoined);
  if (bag === null || typeof bag.memberId !== 'string') {
    return null;
  }
  const phase = AGENT_JOINED_PHASES.find((known) => known === bag.phase);
  return phase === undefined
    ? null
    : {
        memberId: bag.memberId,
        agentId: typeof bag.agentId === 'string' ? bag.agentId : null,
        phase,
      };
}

/**
 * The agents an ordinary chat's accepted starts began, from a `system` row's
 * `agentCalls`; null on a row of an older build, which names no agent app.
 *
 * TWIN PARSER: the start notice of `agent-calls.service.ts` in the daemon.
 */
export interface AgentsStartedNote {
  readonly agents: readonly {
    readonly launchId: string;
    readonly name: string;
    readonly agent: string;
    /** The user's own words that started it without a card. */
    readonly words: string | null;
  }[];
}

export function readAgentsStarted(payload: unknown): AgentsStartedNote | null {
  const note = recordOf(recordOf(payload)?.agentCalls);
  if (note?.phase !== 'started' || !Array.isArray(note.calls)) {
    return null;
  }
  const wordsOf = (value: unknown): string | null =>
    typeof value === 'string' ? value : null;
  const agents = note.calls.flatMap((raw: unknown) => {
    const { launchId, name, agent, words } = recordOf(raw) ?? {};
    return typeof launchId === 'string' &&
      typeof name === 'string' &&
      typeof agent === 'string'
      ? [{ launchId, name, agent, words: wordsOf(words ?? note.words) }]
      : [];
  });
  return agents.length === 0 ? null : { agents };
}

type SettingsNoticeOf = NonNullable<ReturnType<typeof readSettingsNoticeRow>>;
type ThreadRowOf = NonNullable<ReturnType<typeof readThreadMessageRow>>;
type AgentCallEventsOf = NonNullable<ReturnType<typeof readAgentCallEvents>>;
type MonitorNoticeOf = NonNullable<ReturnType<typeof readMonitorNotice>>;
type CompactionOf = NonNullable<ReturnType<typeof compactionFacts>>;
type McpNotesOf = ReturnType<typeof readMcpNotes>;

/**
 * What a `system` row draws. One reader decides it for every place that reads a
 * row: the transcript draws it, and the turn grouping asks whether it is a plain
 * note. The first reader that matches wins.
 */
export type SystemRowView =
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'pull-request-news';
      readonly news: readonly PullRequestNews[];
    }
  | {
      readonly kind: 'pull-request-merged';
      readonly merged: PullRequestMergedNote;
    }
  | { readonly kind: 'late-result'; readonly tools: readonly string[] }
  | { readonly kind: 'settings-notice'; readonly row: SettingsNoticeOf }
  | { readonly kind: 'plugin-message'; readonly row: PluginMessageRowView }
  | {
      readonly kind: 'mcp-notes';
      readonly message: string;
      readonly notes: McpNotesOf;
    }
  | { readonly kind: 'thread'; readonly row: ThreadRowOf }
  | { readonly kind: 'agent-call'; readonly events: AgentCallEventsOf }
  | { readonly kind: 'monitor'; readonly notice: MonitorNoticeOf }
  | { readonly kind: 'goal-event'; readonly event: GoalEventView }
  | { readonly kind: 'permission-given'; readonly given: PermissionGiven }
  | { readonly kind: 'permission-ended'; readonly ended: PermissionEnded }
  | {
      readonly kind: 'agent-joined';
      readonly message: string;
      readonly joined: AgentJoinedNote;
    }
  | { readonly kind: 'agents-started'; readonly started: AgentsStartedNote }
  | {
      readonly kind: 'compaction';
      readonly message: string;
      readonly facts: CompactionOf;
    }
  | { readonly kind: 'cli-note'; readonly message: string }
  | { readonly kind: 'info-note'; readonly message: string }
  | {
      readonly kind: 'system-line';
      readonly caption: string;
      readonly message: string;
    }
  | {
      readonly kind: 'warning';
      readonly message: string;
      readonly caption: string;
    }
  | { readonly kind: 'failure'; readonly message: string };

/** A system row that draws as a plain note or a divider: a line a CLI or the daemon wrote, never a card. */
export function isPlainNoteRow(item: {
  readonly kind: string;
  readonly payload: unknown;
}): boolean {
  if (item.kind !== 'system') {
    return false;
  }
  const { kind } = readSystemRowView(item.payload);
  return (
    kind === 'cli-note' ||
    kind === 'info-note' ||
    kind === 'system-line' ||
    kind === 'late-result' ||
    kind === 'pull-request-news' ||
    kind === 'goal-event' ||
    kind === 'permission-given' ||
    kind === 'permission-ended' ||
    kind === 'agent-joined' ||
    kind === 'agents-started' ||
    kind === 'pull-request-merged'
  );
}

export function readSystemRowView(payload: unknown): SystemRowView {
  const message =
    pullRequestWakeRest(payload) ?? payloadString(payload, 'message');
  if (message === null || message === '') {
    return { kind: 'empty' };
  }
  const news = readPullRequestNews(payload);
  if (news !== null) {
    return { kind: 'pull-request-news', news };
  }
  const merged = readPullRequestMerged(payload);
  if (merged !== null) {
    return { kind: 'pull-request-merged', merged };
  }
  const lateResult = readLateResultWake(payload);
  if (lateResult !== null) {
    return { kind: 'late-result', tools: lateResult.tools };
  }
  const settingsNotice = readSettingsNoticeRow(payload);
  if (settingsNotice !== null) {
    return { kind: 'settings-notice', row: settingsNotice };
  }
  const pluginMessage = readPluginMessageRow(payload);
  if (pluginMessage !== null) {
    return { kind: 'plugin-message', row: pluginMessage };
  }
  if (isMcpNotesRow(payload)) {
    return { kind: 'mcp-notes', message, notes: readMcpNotes(payload) };
  }
  const threadRow = readThreadMessageRow(payload);
  if (threadRow !== null) {
    return { kind: 'thread', row: threadRow };
  }
  const events = readAgentCallEvents(payload);
  if (events !== null) {
    return { kind: 'agent-call', events };
  }
  const notice = readMonitorNotice(payload);
  if (notice !== null) {
    return { kind: 'monitor', notice };
  }
  const goalEvent = readGoalEvent(payload);
  if (goalEvent !== null) {
    return { kind: 'goal-event', event: goalEvent };
  }
  const given = readPermissionGiven(payload);
  if (given !== null) {
    return { kind: 'permission-given', given };
  }
  const ended = readPermissionEnded(payload);
  if (ended !== null) {
    return { kind: 'permission-ended', ended };
  }
  const joined = readAgentJoined(payload);
  if (joined !== null) {
    return { kind: 'agent-joined', message, joined };
  }
  const started = readAgentsStarted(payload);
  if (started !== null) {
    return { kind: 'agents-started', started };
  }
  const facts = compactionFacts(payload);
  if (facts !== null) {
    return { kind: 'compaction', message, facts };
  }
  if (isCliAuthored(payload)) {
    return { kind: 'cli-note', message };
  }
  if (isInfoNotice(payload)) {
    const caption = noticeCaption(payload);
    return caption === null
      ? { kind: 'info-note', message }
      : { kind: 'system-line', caption, message };
  }
  if (isWarningNotice(payload)) {
    return {
      kind: 'warning',
      message,
      caption: noticeCaption(payload) ?? 'not applied',
    };
  }
  return { kind: 'failure', message };
}
