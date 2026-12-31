import type { ItemKind } from '../../runs/runs.types';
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
 * What opened or joined a turn, as its row says: a `signal` of work left
 * running (a monitor's output, a background command or sub-agent that ended),
 * the `spent` end of a monitor whose output an earlier wake already brought,
 * geniro's reminder of an open stage, or anything else that brings the agent
 * something new.
 */
export type WakeKind = 'signal' | 'spent' | 'reminder' | 'news';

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
  /** The ends of the thread's own turns. */
  ends: readonly number[];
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

/** The rows that may wake an agent; {@link wakeKindOf} says which of them did. */
export const WAKE_ROW_KINDS = [
  'system',
  'shell_info',
  'subagent_info',
] as const satisfies readonly ItemKind[];

/**
 * Which wake a row of a thread's own flow is, or null for one that woke nobody.
 * A background command's or sub-agent's end is all the CLI leaves of a turn it
 * opens by itself to report on it.
 */
export function wakeKindOf(kind: ItemKind, payload: unknown): WakeKind | null {
  const row = asRecord(payload);
  if (row === null) {
    return null;
  }
  if (kind === 'shell_info') {
    return row.stoppedByShutdown === true ? null : 'signal';
  }
  if (kind === 'subagent_info') {
    return row.backgroundOpen === false ? 'signal' : null;
  }
  if (
    (Array.isArray(row.monitors) && row.monitors.length > 0) ||
    row.commandEnd === true
  ) {
    return 'signal';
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

/** A monitor's end that printed nothing and failed at nothing. */
function isBareEnd(monitor: Record<string, unknown>): boolean {
  return (
    monitor.event === 'end' &&
    asRecord(monitor.end)?.code === 0 &&
    Array.isArray(monitor.lines) &&
    monitor.lines.length === 0 &&
    monitor.omitted === 0
  );
}

/** The wakes among a thread's rows, read in seq order. */
export function wakesIn(
  rows: readonly { seq: number; kind: ItemKind; payload: unknown }[],
): { seq: number; kind: WakeKind }[] {
  const told = new Set<unknown>();
  return rows.flatMap(({ seq, kind, payload }) => {
    const wake = wakeKindOf(kind, payload);
    if (wake === null) {
      return [];
    }
    const row = asRecord(payload);
    const monitors = (Array.isArray(row?.monitors) ? row.monitors : [])
      .map(asRecord)
      .filter((monitor) => monitor !== null);
    const spent =
      monitors.length > 0 &&
      monitors.every((monitor) => isBareEnd(monitor) && told.has(monitor.id));
    for (const monitor of monitors) {
      if (Array.isArray(monitor.lines) && monitor.lines.length > 0) {
        told.add(monitor.id);
      }
    }
    return [{ seq, kind: spent ? 'spent' : wake }];
  });
}

function between<T extends { seq: number }>(
  rows: readonly T[],
  from: number,
  to: number,
): T[] {
  return rows.filter((row) => row.seq > from && row.seq < to);
}

type Stretch = Omit<ThreadTail, 'messages'> & {
  /** When each message was written; a kept reading holds no text. */
  spokenAt: readonly number[];
};

/**
 * The wakes of a stretch. One that starts at a turn's end and holds none was
 * opened by work that ended while that turn was closing, after its last words.
 */
function wakesOf(tail: Stretch, from: number, to: number): ThreadTail['wakes'] {
  const wakes = between(tail.wakes, from, to);
  if (wakes.length > 0 || !tail.ends.includes(from)) {
    return wakes;
  }
  const lastWords = tail.spokenAt.filter((seq) => seq < from).at(-1) ?? from;
  return between(tail.wakes, lastWords, from).filter(isOfLeftWork);
}

/** Whether a wake tells only of work the agent left running. */
function isOfLeftWork(wake: { kind: WakeKind }): boolean {
  return wake.kind === 'signal' || wake.kind === 'spent';
}

/**
 * Whether the agent had declared its work done when work it left running woke
 * it. Before that, such a signal is what the thread waits for, so it is news.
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
  const wakes = wakesOf(tail, from, to);
  const calls = between(tail.calls, from, to)
    .map((call) => callKindOf(call.name))
    .filter((kind) => kind !== 'wrapper');
  return (
    wakes.length + calls.length > 0 &&
    calls.every((kind) => kind === 'bookkeeping') &&
    wakes.every(
      (wake) =>
        wake.kind === 'spent' ||
        (wake.kind === 'signal' && wasDoneAt(tail, wake.seq)) ||
        (wake.kind === 'reminder' && stageMovedAfter(tail, wake.seq)),
    )
  );
}

/**
 * Whether geniro's reminder of an open stage is all that opened a turn, and the
 * agent neither did any work in it nor marked its words as the answer. Told to
 * somebody outside the app, such words read as a second answer to one question.
 */
export function onlyReminded(
  wakes: readonly { kind: WakeKind }[],
  calls: readonly (string | null)[],
  marked: boolean,
): boolean {
  return (
    !marked &&
    wakes.length > 0 &&
    wakes.every(({ kind }) => kind === 'reminder') &&
    calls.every((name) => callKindOf(name) !== 'work')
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
 * Whether a message was written in a turn that only a signal of work left
 * running opened, after the agent had declared its work done, and that declared
 * nothing new. However long, it is a remark about that work, not the answer.
 */
function answersSignal(tail: Stretch, message: AgentMessage): boolean {
  const start = tail.ends.filter((seq) => seq < message.seq).at(-1);
  if (start === undefined || !isQuiet(tail, start, message.seq)) {
    return false;
  }
  const end = tail.ends.find((seq) => seq > message.seq) ?? Infinity;
  const wakes = wakesOf(tail, start, message.seq);
  return (
    wakes.length > 0 &&
    wakes.every((wake) => isOfLeftWork(wake) && wasDoneAt(tail, wake.seq)) &&
    !tail.declared.some((at) => at > start && at < end)
  );
}

/**
 * The messages the agent wrote since its last real work, oldest first: its
 * newest, and each one before it that only a quiet stretch parts from the next.
 */
function messagesSinceWork(
  tail: Stretch,
  messages: readonly AgentMessage[],
): AgentMessage[] {
  const group: AgentMessage[] = [];
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const message = messages[at]!;
    const next = group[0];
    if (next !== undefined && !isQuiet(tail, message.seq, next.seq)) {
      break;
    }
    group.unshift(message);
  }
  return group;
}

/**
 * The message a turn ended with, of what it wrote and did after a mark: its
 * last one, unless that is only a shorter line on background work that ended
 * once the answer was given.
 *
 * TWIN PARSER: `takeFinal` in apps/ui/src/renderer/chats/answer-mark.ts.
 */
export function finalMessageOf(
  turn: readonly (AgentMessage | 'signal' | 'work')[],
): AgentMessage | null {
  let final: AgentMessage | null = null;
  let remark = false;
  for (const row of turn) {
    if (row === 'signal') {
      remark = true;
    } else if (row === 'work') {
      remark = false;
    } else if (
      final === null ||
      !remark ||
      row.text.length >= final.text.length
    ) {
      final = row;
      remark = false;
    }
  }
  return final;
}

/** Its own function, so a kept reading holds no message text but `fresh`. */
function quietTurnsOf(
  stretch: Stretch,
  freshSeq: number | null,
): ThreadTailReading['quiet'] {
  return (from, to) =>
    isQuiet(stretch, from, to) &&
    wakesOf(stretch, from, to).length > 0 &&
    wakesOf(stretch, from, to).every(
      (wake) => wake.kind !== 'spent' || wasDoneAt(stretch, wake.seq),
    ) &&
    !stretch.declared.some((at) => at > from && at < to) &&
    (freshSeq === null || freshSeq < from || freshSeq > to);
}

/**
 * Which message of a thread carries its news. Geniro wakes an agent after its
 * answer — a stage left open — and so does work it left running once the answer
 * was declared done: a late line of a monitor, a background command that ended.
 * The agent then writes a line of its own ("stage closed, see above"), which
 * never takes the place of the answer. A monitor's bare end after output it
 * already brought lets no shorter line take the place of what was said of that
 * output, though the turn itself is still the thread's ending.
 */
export function foldThreadTail(tail: ThreadTail): ThreadTailReading {
  const { messages, ...rest } = tail;
  const stretch: Stretch = {
    ...rest,
    spokenAt: messages.map((message) => message.seq),
  };
  const group = messagesSinceWork(stretch, messages);
  const own = group.filter(
    (message) =>
      !answersReminder(stretch, message) && !answersSignal(stretch, message),
  );
  const fresh =
    own.length === 0
      ? (group.at(-1) ?? null)
      : own.reduce((best, message) =>
          message.text.length >= best.text.length ? message : best,
        );
  return {
    fresh,
    unbroken: group.length === messages.length,
    quiet: quietTurnsOf(stretch, fresh?.seq ?? null),
  };
}
