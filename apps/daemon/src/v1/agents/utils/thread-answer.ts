import {
  HOST_FLAG_ISSUE_TOOL,
  HOST_GOALS_TOOL,
  HOST_MEMORY_FEEDBACK_TOOL,
  HOST_MEMORY_SAVE_TOOL,
  HOST_MILESTONE_TOOL,
  HOST_MOVE_STAGE_TOOL,
  HOST_PUBLISH_ACTION_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
  HOST_REMOVE_ACTION_TOOL,
  HOST_STOP_MONITOR_TOOL,
  HOST_TEAM_NOTE_TOOL,
} from '../chat.types';
import { asRecord } from './json-util';

/** The transcript row of a wake geniro opens for a stage nobody closed. */
export const STAGE_REMINDER_ROW = 'Woke the lead to finish the open stage';

/** One message of a thread's own agent. */
export interface AgentMessage {
  seq: number;
  text: string;
}

/**
 * What opened or joined a turn, as its `system` row says: a monitor's output,
 * geniro's reminder of an open stage, or anything else that brings the agent
 * something new.
 */
export type WakeKind = 'monitor' | 'reminder' | 'news';

/**
 * The newest stretch of a thread's own flow, everything
 * {@link foldThreadTail} decides from. Every list is in seq order.
 */
export interface ThreadTail {
  /** The user's newest message. */
  userSeq: number | null;
  messages: readonly AgentMessage[];
  wakes: readonly { seq: number; kind: WakeKind }[];
  /** The agent's own tool calls by wire name, lower-cased; null for a call whose name was not read. */
  calls: readonly { seq: number; name: string | null }[];
  /** When the agent declared its work done: an outcome it recorded, an answer it marked. */
  declared: readonly number[];
  /** Nothing at or below this seq was read, so a stretch reaching it counts as work. */
  readFrom: number;
}

/** What a thread's newest stretch says. */
export interface ThreadTailReading {
  /** The newest message of the agent's that carries news; null when it wrote none. */
  fresh: AgentMessage | null;
  /** Whether everything read is one quiet stretch, so what came before it may matter too. */
  unbroken: boolean;
  /** Whether the turn between two seqs brought the user nothing new. */
  quiet: (from: number, to: number) => boolean;
}

/**
 * Geniro's tools that only keep records. A turn that calls nothing else did no
 * work of its own.
 */
const BOOKKEEPING_TOOLS: ReadonlySet<string> = new Set([
  HOST_MOVE_STAGE_TOOL,
  HOST_GOALS_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
  HOST_MILESTONE_TOOL,
  HOST_TEAM_NOTE_TOOL,
  HOST_PUBLISH_ACTION_TOOL,
  HOST_REMOVE_ACTION_TOOL,
  HOST_STOP_MONITOR_TOOL,
  'update_task',
  HOST_MEMORY_SAVE_TOOL,
  HOST_MEMORY_FEEDBACK_TOOL,
  HOST_FLAG_ISSUE_TOOL,
]);

/** Calls that say nothing by themselves: the ones made inside them have rows of their own. */
const WRAPPER_TOOLS: ReadonlySet<string> = new Set([
  'execute',
  'repl',
  'toolsearch',
  'todowrite',
]);

const HOST_TOOL_NAME =
  /^(?:mcp__geniro(?:-[0-9a-f]+)?__|geniro(?:-[0-9a-f]+)?(?:-[a-z_]+)?: )([a-z_]+)$/;

function hostToolOf(name: string | null): string | null {
  return name === null ? null : (HOST_TOOL_NAME.exec(name)?.[1] ?? null);
}

type CallKind = 'wrapper' | 'bookkeeping' | 'work';

function callKindOf(name: string | null): CallKind {
  const tool = hostToolOf(name);
  if (WRAPPER_TOOLS.has(tool ?? name ?? '')) {
    return 'wrapper';
  }
  return tool !== null && BOOKKEEPING_TOOLS.has(tool) ? 'bookkeeping' : 'work';
}

/** Which wake a `system` row of a thread's own flow is, or null for a note that woke nobody. */
export function wakeKindOf(payload: unknown): WakeKind | null {
  const row = asRecord(payload);
  if (row === null) {
    return null;
  }
  if (Array.isArray(row.monitors) && row.monitors.length > 0) {
    return 'monitor';
  }
  if (row.message === STAGE_REMINDER_ROW) {
    return 'reminder';
  }
  return row.woke === true ||
    row.wake !== undefined ||
    row.toldWorking !== undefined ||
    row.lateResult !== undefined
    ? 'news'
    : null;
}

function between<T extends { seq: number }>(
  rows: readonly T[],
  from: number,
  to: number,
): T[] {
  return rows.filter((row) => row.seq > from && row.seq < to);
}

type Stretch = Omit<ThreadTail, 'messages'>;

/**
 * Whether the agent had declared its work done when a monitor woke it. Before
 * that, a monitor's output is what the thread waits for, so it is news.
 */
function wasDoneAt(tail: Stretch, seq: number): boolean {
  return tail.declared.some((at) => at < seq && at > (tail.userSeq ?? -1));
}

/** Whether the reminder was answered by moving the stage, rather than by saying what blocks it. */
function stageMovedAfter(tail: Stretch, reminderSeq: number): boolean {
  const next = tail.wakes.find((wake) => wake.seq > reminderSeq);
  return between(tail.calls, reminderSeq, next?.seq ?? Infinity).some(
    (call) => hostToolOf(call.name) === HOST_MOVE_STAGE_TOOL,
  );
}

/**
 * Whether a stretch holds no news: geniro's own wakes and record keeping, and
 * nothing else. A stretch with neither a wake nor a call is no such stretch:
 * two messages in a row are the agent going on.
 */
function isQuiet(tail: Stretch, from: number, to: number): boolean {
  if (
    from < tail.readFrom ||
    (tail.userSeq !== null && tail.userSeq > from && tail.userSeq < to)
  ) {
    return false;
  }
  const wakes = between(tail.wakes, from, to);
  const calls = between(tail.calls, from, to)
    .map((call) => callKindOf(call.name))
    .filter((kind) => kind !== 'wrapper');
  return (
    wakes.length + calls.length > 0 &&
    calls.every((kind) => kind === 'bookkeeping') &&
    wakes.every(
      (wake) =>
        (wake.kind === 'monitor' && wasDoneAt(tail, wake.seq)) ||
        (wake.kind === 'reminder' && stageMovedAfter(tail, wake.seq)),
    )
  );
}

/** Whether a message was written to close a stage geniro reminded the agent of, with no work in between. */
function answersReminder(tail: Stretch, message: AgentMessage): boolean {
  const wake = tail.wakes.filter(({ seq }) => seq < message.seq).at(-1);
  return (
    wake?.kind === 'reminder' &&
    (tail.userSeq ?? -1) < wake.seq &&
    stageMovedAfter(tail, wake.seq) &&
    between(tail.calls, wake.seq, message.seq).every(
      (call) => callKindOf(call.name) !== 'work',
    )
  );
}

/**
 * The messages the agent wrote since its last real work, oldest first: its
 * newest, and each one before it that only a quiet stretch parts from the next.
 */
function messagesSinceWork(tail: ThreadTail): AgentMessage[] {
  const group: AgentMessage[] = [];
  for (let at = tail.messages.length - 1; at >= 0; at -= 1) {
    const message = tail.messages[at]!;
    const next = group[0];
    if (next !== undefined && !isQuiet(tail, message.seq, next.seq)) {
      break;
    }
    group.unshift(message);
  }
  return group;
}

/** Its own function, so a kept reading holds no message text but `fresh`. */
function quietTurnsOf(
  stretch: Stretch,
  freshSeq: number | null,
): ThreadTailReading['quiet'] {
  return (from, to) =>
    isQuiet(stretch, from, to) &&
    between(stretch.wakes, from, to).length > 0 &&
    !stretch.declared.some((at) => at > from && at < to) &&
    (freshSeq === null || freshSeq < from || freshSeq > to);
}

/**
 * Which message of a thread carries its news. Geniro wakes an agent after its
 * answer — a stage left open, a late line of a monitor once the work was
 * declared done — and the agent then writes a line of its own ("stage closed,
 * see above"). Such a line never takes the place of a longer message before it,
 * and one written only to close a stage never takes the place of any.
 */
export function foldThreadTail(tail: ThreadTail): ThreadTailReading {
  const { messages: _messages, ...stretch } = tail;
  const group = messagesSinceWork(tail);
  const own = group.filter((message) => !answersReminder(stretch, message));
  const fresh =
    own.length === 0
      ? (group.at(-1) ?? null)
      : own.reduce((best, message) =>
          message.text.length >= best.text.length ? message : best,
        );
  return {
    fresh,
    unbroken: group.length === tail.messages.length,
    quiet: quietTurnsOf(stretch, fresh?.seq ?? null),
  };
}
