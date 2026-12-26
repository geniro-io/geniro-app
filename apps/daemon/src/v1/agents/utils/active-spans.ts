import type { ItemKind } from '../../runs/runs.types';
import type { ActiveSpan } from '../chat.types';
import {
  asRecord,
  asString,
  parseJsonColumn,
  payloadString,
} from './json-util';
import { delegateIdOf } from './open-delegates';
import { isDatedByStop } from './stop-dated-row';
import { usageFiguresFromRaw } from './usage-figures';

/** One row of the projection {@link teamClockFrom} folds. */
export interface SpanRow {
  kind: string;
  memberId: string | null;
  createdAt: Date;
  /** The row's JSON text, exactly as stored. */
  payload: string;
}

/**
 * Every kind {@link teamClockFrom} reads — what its DAO projection selects.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/turn-duration.ts` →
 * `movesTeamClock`, the rows on whose arrival the renderer re-reads the clock
 * (cards, background units, questions between agents, `running` status rows and
 * a call's ending one).
 */
export const SPAN_ROW_KINDS = [
  'status',
  'turn_complete',
  'turn_cancelled',
  'error',
  'approval_request',
  'approval_verdict',
  'unanswerable',
  'shell_open',
  'shell_info',
  'subagent_info',
  'call_started',
  'call_question',
  'call_answer',
] as const satisfies readonly ItemKind[];

const TURN_ENDING_KINDS: ReadonlySet<string> = new Set<ItemKind>([
  'turn_complete',
  'turn_cancelled',
  'error',
]);

/** A TEAM header's clock over a whole run, as {@link teamClockFrom} folds it. */
export interface TeamClock {
  /** The stretches already over, every paused one cut out. */
  activeSpans: ActiveSpan[];
  /** Where the run waited on the user with nothing running. */
  pausedSpans: ActiveSpan[];
  /** Since when some turn or call has been open without a break, epoch ms; null while none is. */
  workingSince: number | null;
}

/**
 * The wall-clock stretches in which SOME agent of a run was working, merged —
 * what the chat header's clock is drawn from on a TEAM run.
 *
 * Why this exists rather than `ChatTotals.workedMs`: that figure is a SUM of
 * every turn's own duration, so two agents working a minute in parallel is two
 * minutes there. On a team that is the ordinary case — a Manager's turn
 * stays open for the whole time it waits in `await_agent` while its Engineer
 * works — and a clock built on the sum advances two seconds a second. A clock
 * is read as a clock, so its settled half is the UNION of these spans.
 *
 * A turn's span runs from its conversation's `running` status row (member and
 * `callId`) — the same instant the renderer's live clock counts an open turn
 * from — to the row that ends it, finished, stopped or failed alike, so a turn
 * ending does not move the total. A turn a boot closed has only a status row:
 * one dated by the stop (`stop-dated-row.ts`) ends it there, one from before
 * that mark is dated by the boot and is left out. A turn with no
 * `running` row reaches back from its end by the CLI's own `durationMs`; a turn
 * with neither is left out: a stretch nothing measured is not invented.
 *
 * A CALL counts between its turns too, until the status that ends it: its
 * callee waits there on a monitor, a command or a call of its own, which the
 * call's own clock (`call-clock.ts`) counts as well. One a boot closed counts
 * as such a turn does, downtime being no wait of the call's.
 * A member's own conversation between its turns counts nothing.
 *
 * The union then loses every stretch in which the run waited on the USER and
 * nothing else went on: a card is open, no background shell or delegate runs,
 * and no open conversation works. One does not work while it waits on a card of
 * its own, on its caller's answer, or on a call it made (that call says whether
 * work goes on) — a Manager sitting in `await_agent` on an Engineer parked on a
 * question is two open turns and no work, and a second Engineer at work beside
 * them keeps the clock going. A wait still open at the last row runs to
 * `Infinity`.
 *
 * Card and shell ids are per-process counters (`n:0`, `bash_1`), so every unit
 * is keyed by its member as well. A card that never got a closing row ends when
 * its own conversation starts its next turn, so one lost close cannot stop the
 * clock for the rest of the run.
 *
 * Rows must arrive in `seq` order.
 */
export function teamClockFrom(rows: readonly SpanRow[]): TeamClock {
  const open = new Map<string, OpenConversation>();
  const waits = new WaitFold(open);
  const spans: ActiveSpan[] = [];
  const pausedSpans: ActiveSpan[] = [];
  let pausedSince: number | null = null;
  for (const row of rows) {
    const at = row.createdAt.getTime();
    if (!Number.isFinite(at)) {
      continue;
    }
    const body = parseJsonColumn(row.payload);
    if (row.kind === 'status' || TURN_ENDING_KINDS.has(row.kind)) {
      foldTurnRow(open, spans, row, body, at);
    }
    waits.read(row, body);
    if (waits.onlyOnUser) {
      pausedSince ??= at;
    } else if (pausedSince !== null) {
      pausedSpans.push({ startMs: pausedSince, endMs: at });
      pausedSince = null;
    }
  }
  if (pausedSince !== null) {
    pausedSpans.push({
      startMs: pausedSince,
      endMs: Number.POSITIVE_INFINITY,
    });
  }
  return {
    activeSpans: subtractSpans(mergeSpans(spans), pausedSpans),
    pausedSpans,
    workingSince:
      open.size === 0
        ? null
        : Math.min(...[...open.values()].map((each) => each.since)),
  };
}

/** A turn or a call under way: its member, the call it answers, and since when it counts. */
interface OpenConversation {
  memberId: string;
  callId: string | null;
  since: number;
}

/** Parallel calls run one member in several conversations at once. */
const keyOf = (memberId: string, id: string | null): string =>
  `${memberId}\u0000${id ?? ''}`;

/** Opens, closes and measures conversations by one `status` or turn-ending row. */
function foldTurnRow(
  open: Map<string, OpenConversation>,
  spans: ActiveSpan[],
  row: SpanRow,
  body: unknown,
  at: number,
): void {
  const record = asRecord(body);
  const callId = payloadString(body, 'callId');
  const memberId = row.memberId ?? '';
  const key = keyOf(memberId, callId);
  const opened = open.get(key);
  const measure = (): void => {
    if (opened !== undefined && opened.since < at) {
      spans.push({ startMs: opened.since, endMs: at });
    }
  };
  if (row.kind === 'status') {
    const status = record?.status;
    if (status === 'running') {
      if (opened === undefined) {
        open.set(key, { memberId, callId, since: at });
      }
    } else if (
      status === 'completed' ||
      status === 'failed' ||
      status === 'cancelled' ||
      status === 'skipped'
    ) {
      if (
        isDatedByStop(record) ||
        (callId !== null && status !== 'failed' && record?.continues !== true)
      ) {
        measure();
      }
      // A stretch that ended with no row of its own ending — an off-turn
      // badge restored — must not lend its start to the member's NEXT turn,
      // or that one would be measured from here. A turn writes the row that
      // ends it before this one.
      open.delete(key);
    }
    return;
  }
  if (opened !== undefined) {
    measure();
    if (
      row.kind === 'turn_complete' &&
      (callId !== null || record?.insideTurn === true)
    ) {
      open.set(key, { memberId, callId, since: at });
    } else {
      open.delete(key);
    }
    return;
  }
  const durationMs = usageFiguresFromRaw(row.payload)?.durationMs ?? null;
  if (durationMs !== null && durationMs > 0) {
    spans.push({ startMs: at - durationMs, endMs: at });
  }
}

/** What each open conversation waits for, folded row by row — see {@link teamClockFrom}. */
class WaitFold {
  /** Open cards, by member and card id: the conversation each one holds. */
  private readonly cards = new Map<string, string>();
  /** The calls whose callee waits on its caller's answer. */
  private readonly questions = new Set<string>();
  /** Each call's caller and the conversation the call belongs to. */
  private readonly calls = new Map<
    string,
    { caller: string; conversation: string }
  >();
  private readonly shells = new Map<string, readonly string[]>();
  private readonly delegates = new Set<string>();

  constructor(private readonly open: ReadonlyMap<string, OpenConversation>) {}

  /** Whether the run waits on the user and nothing in it works. */
  get onlyOnUser(): boolean {
    if (
      this.cards.size === 0 ||
      this.shells.size > 0 ||
      this.delegates.size > 0
    ) {
      return false;
    }
    const held = new Set(this.cards.values());
    const callers = new Set<string>();
    for (const { callId } of this.open.values()) {
      const caller =
        callId === null ? undefined : this.calls.get(callId)?.caller;
      if (caller !== undefined) {
        callers.add(caller);
      }
    }
    for (const [key, { memberId, callId }] of this.open) {
      const waits =
        held.has(key) ||
        (callId !== null && this.questions.has(callId)) ||
        callers.has(
          keyOf(
            memberId,
            callId === null
              ? null
              : (this.calls.get(callId)?.conversation ?? callId),
          ),
        );
      if (!waits) {
        return false;
      }
    }
    return true;
  }

  read(row: SpanRow, body: unknown): void {
    const memberId = row.memberId ?? '';
    const callId = payloadString(body, 'callId');
    // Not the payload's `callId`: an `unanswerable` close carries none.
    const unitKey = (id: string | null): string | null =>
      id === null ? null : keyOf(memberId, id);
    switch (row.kind) {
      case 'status': {
        // An off-turn badge is activity between turns, not the conversation
        // taking its next turn — a deferred question stays open through it.
        const record = asRecord(body);
        if (record?.status === 'running' && record.offTurn !== true) {
          const key = keyOf(memberId, callId);
          for (const [id, holds] of this.cards) {
            if (holds === key) {
              this.cards.delete(id);
            }
          }
        }
        return;
      }
      case 'approval_request': {
        const id = unitKey(payloadString(body, 'id'));
        if (id !== null && !this.cards.has(id)) {
          this.cards.set(id, keyOf(memberId, callId));
        }
        return;
      }
      case 'approval_verdict':
      case 'unanswerable':
        this.cards.delete(unitKey(payloadString(body, 'id')) ?? '');
        return;
      case 'call_started':
        if (callId !== null) {
          const thread = payloadString(body, 'thread');
          this.calls.set(callId, {
            caller: keyOf(
              payloadString(body, 'callerNodeId') ?? memberId,
              payloadString(body, 'callerConversationId'),
            ),
            conversation:
              (thread === null
                ? undefined
                : this.calls.get(thread)?.conversation) ?? callId,
          });
        }
        return;
      case 'call_question':
        if (callId !== null) {
          this.questions.add(callId);
        }
        return;
      case 'call_answer':
        // A message of the caller's own, delivered or not, answers no question.
        if (callId !== null && payloadString(body, 'message') === null) {
          this.questions.delete(callId);
        }
        return;
      case 'shell_open': {
        // Either id may be the one its settle names, so both find the shell.
        const keys = [
          unitKey(payloadString(body, 'workId')),
          unitKey(payloadString(body, 'id')),
        ].filter((key): key is string => key !== null);
        if (!keys.some((key) => this.shells.has(key))) {
          for (const key of keys) {
            this.shells.set(key, keys);
          }
        }
        return;
      }
      case 'shell_info': {
        const keys =
          this.shells.get(unitKey(payloadString(body, 'workId')) ?? '') ??
          this.shells.get(unitKey(payloadString(body, 'id')) ?? '');
        for (const key of keys ?? []) {
          this.shells.delete(key);
        }
        return;
      }
      case 'subagent_info': {
        // `openDelegateIds`' ranking: a stated outcome outranks `backgroundOpen`.
        const id = unitKey(delegateIdOf(body));
        const record = asRecord(body);
        if (id === null || record === null) {
          return;
        }
        if (
          asString(record.backgroundOutcome) !== null ||
          record.backgroundOpen === false
        ) {
          this.delegates.delete(id);
        } else if (record.backgroundOpen === true) {
          this.delegates.add(id);
        }
      }
    }
  }
}

/**
 * Sort and coalesce overlapping (or touching) spans into disjoint ones.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/turn-duration.ts` → `mergeSpans`,
 * which merges these again for the live half.
 */
export function mergeSpans(spans: readonly ActiveSpan[]): ActiveSpan[] {
  const sorted = [...spans].sort((a, b) => a.startMs - b.startMs);
  const merged: ActiveSpan[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && span.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, span.endMs);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

/**
 * `from` with every stretch of `minus` cut out; both disjoint and sorted.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/turn-duration.ts` →
 * `subtractSpans`, the same cut made on the live half.
 */
export function subtractSpans(
  from: readonly ActiveSpan[],
  minus: readonly ActiveSpan[],
): ActiveSpan[] {
  const out: ActiveSpan[] = [];
  for (const span of from) {
    let start = span.startMs;
    for (const cut of minus) {
      if (cut.endMs <= start || cut.startMs >= span.endMs) {
        continue;
      }
      if (cut.startMs > start) {
        out.push({ startMs: start, endMs: cut.startMs });
      }
      start = Math.max(start, cut.endMs);
      if (start >= span.endMs) {
        break;
      }
    }
    if (start < span.endMs) {
      out.push({ startMs: start, endMs: span.endMs });
    }
  }
  return out;
}
