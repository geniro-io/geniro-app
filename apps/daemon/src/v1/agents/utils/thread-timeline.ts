/**
 * Where a thread's time went, folded from rows geniro already stores: per-member
 * busy and waiting time, each tool call's duration, and the critical path.
 *
 * Pure over the waterfall's own spans (`ChatWaterfallService.fold`) plus the
 * id-only tool rows (`ItemDao.toolCallTimes`), so the analysis tools and the
 * waterfall card can never disagree about the same turns.
 */

import type {
  CriticalSegment,
  NodeTime,
  ThreadTimeline,
  TimelineSpans,
  ToolCallTime,
  ToolSpan,
  ToolTotal,
} from '../chat.types';
import { firstIndexWhere } from './first-index-where';

type Interval = readonly [number, number];

/** The intervals merged into disjoint, sorted ones. */
function merge(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      out.push([start, end]);
    }
  }
  return out;
}

function length(intervals: readonly Interval[]): number {
  return merge(intervals).reduce((sum, [start, end]) => sum + end - start, 0);
}

/** `base` minus everything `cut` covers. Both are merged first. */
function subtract(
  base: readonly Interval[],
  cut: readonly Interval[],
): Interval[] {
  const holes = merge(cut);
  const out: Interval[] = [];
  let passed = 0;
  for (const [start, end] of merge(base)) {
    let cursor = start;
    while (passed < holes.length && holes[passed]![1] <= start) {
      passed += 1;
    }
    for (let at = passed; at < holes.length && holes[at]![0] < end; at += 1) {
      const [holeStart, holeEnd] = holes[at]!;
      if (holeStart > cursor) {
        out.push([cursor, holeStart]);
      }
      cursor = holeEnd;
    }
    if (cursor < end) {
      out.push([cursor, end]);
    }
  }
  return out;
}

function intersect(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  return subtract(a, subtract(a, b));
}

/**
 * Pair each tool call with the result carrying its id.
 *
 * The first result after a call answers it; a later duplicate is ignored. A
 * call never answered is open while the run works (drawn to `to`) and has no
 * duration once it settled — a record that lost its ending, not a long call.
 */
export function pairToolCalls(
  rows: readonly ToolCallTime[],
  to: number,
  working: boolean,
): ToolSpan[] {
  // Ids are unique per CONVERSATION, not per run: an ACP CLI numbers its
  // calls from one in every session, so two members routinely reuse an id.
  const keyOf = (row: ToolCallTime): string =>
    `${row.memberId ?? ''}\u0000${row.inCall ?? ''}\u0000${row.toolId ?? ''}`;
  // A queue per key: a CLI can open a second call under a reused id before the
  // first is answered, and the first result answers the first call.
  const open = new Map<string, ToolCallTime[]>();
  const spans: ToolSpan[] = [];
  const bySeq = new Map<number, ToolSpan>();
  for (const row of rows) {
    if (row.toolId === null) {
      continue;
    }
    if (row.kind === 'tool_call') {
      open.set(keyOf(row), [...(open.get(keyOf(row)) ?? []), row]);
      const entry: ToolSpan = {
        seq: row.seq,
        resultSeq: null,
        memberId: row.memberId,
        inCall: row.inCall,
        name: row.name ?? 'unknown',
        startMs: row.at,
        durationMs: null,
        open: false,
        delegate: row.delegate,
        failed: false,
      };
      spans.push(entry);
      bySeq.set(row.seq, entry);
      continue;
    }
    const queue = open.get(keyOf(row));
    const call = queue?.shift();
    if (call === undefined) {
      continue;
    }
    const entry = bySeq.get(call.seq)!;
    entry.resultSeq = row.seq;
    entry.durationMs = Math.max(0, row.at - call.at);
    entry.failed = row.isError;
  }
  if (working) {
    for (const call of [...open.values()].flat()) {
      const entry = bySeq.get(call.seq)!;
      entry.open = true;
      entry.durationMs = Math.max(0, to - call.at);
    }
  }
  return spans;
}

/**
 * Walk back from the end of the run, each time taking the work that was still
 * going latest before the cursor — the "last finisher" chain. An interval that
 * runs PAST the cursor counts up to the cursor: it was busy right then, and
 * dropping it would report its stretch as idle. A stretch nothing on the chain
 * covers is a wait on the user when a card was open, unconfirmed where a
 * member's recovered turn spans it, else idle.
 *
 * Parallel work that finished earlier than its sibling is, by construction,
 * off the path: shortening it would not have ended the run any sooner.
 */
function criticalPath(
  work: readonly { memberId: string | null; interval: Interval }[],
  unconfirmed: readonly { memberId: string | null; interval: Interval }[],
  userWaits: readonly Interval[],
  from: number,
  to: number,
): CriticalSegment[] {
  const out: CriticalSegment[] = [];
  const unattended = (start: number, end: number): void => {
    let cursor = start;
    while (cursor < end) {
      const covering = unconfirmed
        .filter(({ interval }) => interval[0] <= cursor && interval[1] > cursor)
        .sort((a, b) => a.interval[0] - b.interval[0]);
      const owner = covering[0];
      if (owner === undefined) {
        const next = Math.min(
          end,
          ...unconfirmed
            .map(({ interval }) => interval[0])
            .filter((startMs) => startMs > cursor),
        );
        out.push({
          kind: 'idle',
          memberId: null,
          startMs: cursor,
          durationMs: next - cursor,
        });
        cursor = next;
        continue;
      }
      const next = Math.min(end, owner.interval[1]);
      out.push({
        kind: 'unconfirmed',
        memberId: owner.memberId,
        startMs: cursor,
        durationMs: next - cursor,
      });
      cursor = next;
    }
  };
  const waits = merge(userWaits);
  const gap = (start: number, end: number): void => {
    if (end <= start) {
      return;
    }
    let cursor = start;
    for (
      let at = firstIndexWhere(
        waits.length,
        (index) => waits[index]![1] > start,
      );
      at < waits.length && waits[at]![0] < end;
      at += 1
    ) {
      const waitStart = Math.max(start, waits[at]![0]);
      const waitEnd = Math.min(end, waits[at]![1]);
      if (waitStart > cursor) {
        unattended(cursor, waitStart);
      }
      out.push({
        kind: 'waiting_on_user',
        memberId: null,
        startMs: waitStart,
        durationMs: waitEnd - waitStart,
      });
      cursor = waitEnd;
    }
    if (cursor < end) {
      unattended(cursor, end);
    }
  };
  const byStart = work
    .filter(({ interval }) => interval[1] > interval[0])
    .sort((a, b) => a.interval[0] - b.interval[0]);
  // Of the work begun by each point, the one that ends last; of several that
  // end together, the one begun first.
  const lastEnding: typeof byStart = [];
  for (const candidate of byStart) {
    const held = lastEnding.at(-1);
    lastEnding.push(
      held === undefined || candidate.interval[1] > held.interval[1]
        ? candidate
        : held,
    );
  }
  let cursor = to;
  while (cursor > from) {
    const now = cursor;
    const begun = firstIndexWhere(
      byStart.length,
      (index) => byStart[index]!.interval[0] >= now,
    );
    if (begun === 0) {
      gap(from, cursor);
      break;
    }
    const best =
      lastEnding[
        Math.min(
          begun - 1,
          firstIndexWhere(
            begun,
            (index) => lastEnding[index]!.interval[1] >= now,
          ),
        )
      ]!;
    const bestEnd = Math.min(best.interval[1], cursor);
    gap(bestEnd, cursor);
    out.push({
      kind: 'work',
      memberId: best.memberId,
      startMs: best.interval[0],
      durationMs: bestEnd - best.interval[0],
    });
    cursor = best.interval[0];
  }
  return out.reverse();
}

/** How many of the largest critical-path holders a summary names. */
const SINK_COUNT = 3;

/**
 * A turn geniro bracketed from its status rows that ended failed or cancelled:
 * its CLI timed nothing, so its wall span is recovered, not measured — it can
 * hold a sleep, a lost connection or a wait for a cancel.
 */
function recovered(turn: TimelineSpans['turns'][number]): boolean {
  return (
    turn.timingSource === 'derived' &&
    (turn.outcome === 'failed' || turn.outcome === 'cancelled')
  );
}

export function foldThreadTimeline(
  spans: TimelineSpans,
  tools: readonly ToolSpan[],
): ThreadTimeline {
  const memberIds = new Set<string | null>();
  for (const turn of spans.turns) {
    memberIds.add(turn.memberId);
  }
  for (const tool of tools) {
    memberIds.add(tool.memberId);
  }

  // Every span is clipped to the read: a turn reaches BACK from its
  // turn_complete by the CLI's own duration, so the first one can start
  // before the run's first row, and nothing may outlast the last.
  const span = (startedAt: string, durationMs: number): Interval => {
    const start = Date.parse(startedAt);
    return [
      Math.max(spans.from, start),
      Math.min(spans.to, Math.max(spans.from, start + durationMs)),
    ];
  };
  const allUserWaits = spans.waits.map((wait) =>
    span(wait.startedAt, wait.durationMs),
  );
  const work: { memberId: string | null; interval: Interval }[] = [];
  const unconfirmed: { memberId: string | null; interval: Interval }[] = [];
  const busyAll: Interval[] = [];
  const nodes: NodeTime[] = [...memberIds].map((memberId) => {
    const turns = spans.turns
      .filter((turn) => turn.memberId === memberId)
      .map((turn) => span(turn.startedAt, turn.durationMs));
    // Anything not explicitly async holds its caller. TWIN of the renderer's
    // `blocksCaller` (`run-waterfall-geometry.ts`), which hatches the same
    // stretch on the caller's lane — change one, change the other.
    const calleeWaits = spans.calls
      .filter(
        (call) => call.callerMemberId === memberId && call.mode !== 'async',
      )
      .map((call) => span(call.startedAt, call.durationMs));
    const userWaits = spans.waits
      .filter((wait) => wait.memberId === memberId)
      .map((wait) => span(wait.startedAt, wait.durationMs));
    const lane = tools.filter((tool) => tool.memberId === memberId);
    const confirmed = [
      ...spans.turns
        .filter((turn) => turn.memberId === memberId && !recovered(turn))
        .map((turn) => span(turn.startedAt, turn.durationMs)),
      ...lane
        .filter((tool) => tool.durationMs !== null)
        .map((tool): Interval => [
          tool.startMs,
          tool.startMs + tool.durationMs!,
        ]),
    ];
    const unknown = subtract(
      spans.turns
        .filter((turn) => turn.memberId === memberId && recovered(turn))
        .map((turn) => span(turn.startedAt, turn.durationMs)),
      [...confirmed, ...calleeWaits, ...userWaits],
    );
    const onCallee = intersect(turns, calleeWaits);
    const onUser = subtract(intersect(turns, userWaits), onCallee);
    const busy = subtract(turns, [...calleeWaits, ...userWaits, ...unknown]);
    for (const interval of busy) {
      work.push({ memberId, interval });
      busyAll.push(interval);
    }
    for (const interval of unknown) {
      unconfirmed.push({ memberId, interval });
    }
    const own = lane.filter((tool) => !tool.delegate);
    return {
      memberId,
      inTurnsMs: length(turns),
      waitingOnCalleeMs: length(onCallee),
      waitingOnUserMs: length(onUser),
      busyMs: length(busy),
      unconfirmedMs: length(unknown),
      turns: turns.length,
      toolCalls: own.length,
      delegateToolCalls: lane.length - own.length,
      toolMs: own.reduce((sum, tool) => sum + (tool.durationMs ?? 0), 0),
      delegateToolMs: lane
        .filter((tool) => tool.delegate)
        .reduce((sum, tool) => sum + (tool.durationMs ?? 0), 0),
    };
  });

  const path = criticalPath(
    work,
    unconfirmed,
    allUserWaits,
    spans.from,
    spans.to,
  );
  const byNode = new Map<string | null, number>();
  for (const segment of path) {
    if (segment.kind === 'work') {
      byNode.set(
        segment.memberId,
        (byNode.get(segment.memberId) ?? 0) + segment.durationMs,
      );
    }
  }

  const totals = new Map<string, ToolTotal>();
  for (const tool of tools) {
    // Own and sub-agents' calls are separate rows, so each row's time is its count's.
    const key = `${tool.memberId ?? ''}\u0000${tool.name}\u0000${tool.delegate}`;
    const total = totals.get(key) ?? {
      memberId: tool.memberId,
      name: tool.name,
      delegate: tool.delegate,
      calls: 0,
      totalMs: 0,
      maxMs: 0,
      failed: 0,
    };
    total.calls += 1;
    total.failed += tool.failed ? 1 : 0;
    total.totalMs += tool.durationMs ?? 0;
    total.maxMs = Math.max(total.maxMs, tool.durationMs ?? 0);
    totals.set(key, total);
  }

  return {
    from: spans.from,
    to: spans.to,
    wallMs: Math.max(0, spans.to - spans.from),
    activeMs: length(busyAll),
    unconfirmedMs: length(unconfirmed.map(({ interval }) => interval)),
    waitingOnUserMs: length(allUserWaits),
    criticalPathMs: [...byNode.values()].reduce((sum, ms) => sum + ms, 0),
    criticalPath: path,
    sinks: [...byNode.entries()]
      .map(([memberId, ms]) => ({ memberId, ms }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, SINK_COUNT),
    nodes: nodes.sort((a, b) => b.inTurnsMs - a.inTurnsMs),
    tools: [...tools],
    toolTotals: [...totals.values()].sort((a, b) => b.totalMs - a.totalMs),
  };
}
