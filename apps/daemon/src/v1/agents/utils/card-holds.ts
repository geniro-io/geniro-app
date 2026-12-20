import type { ItemKind } from '../../runs/runs.types';
import { MAX_WATERFALL_LABEL_CHARS } from '../chat.types';
import { asRecord, asString } from './json-util';
import { carriesUsage, usageFiguresFrom } from './usage-figures';

/** The rows a card's wait is read from. */
export const CARD_KINDS: readonly ItemKind[] = [
  'approval_request',
  'approval_verdict',
];

/** A stored row the card fold reads, in seq order. */
export interface CardRow {
  seq: number;
  kind: string;
  payload: string;
  memberId: string | null;
  createdAt: Date;
}

/** A stretch of wall-clock time, in epoch milliseconds. */
export interface CardStretch {
  startMs: number;
  endMs: number;
}

/**
 * An approval card the user answered, with the conversation that raised it:
 * `null` for the member's own, a call id for a call's — the `callId` its
 * request row carries, as a turn's does. Not `inCall`: a card is filed in its
 * caller's flow.
 */
export interface ClosedCard extends CardStretch {
  memberId: string | null;
  /** The request row's seq. */
  seq: number;
  conversation: string | null;
  request: Record<string, unknown>;
  verdict: Record<string, unknown>;
}

/** Per member, the cards it raised. */
export type CardTime = ReadonlyMap<string | null, readonly ClosedCard[]>;

function parsed(payload: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(payload));
  } catch {
    return null;
  }
}

/** A call id cut to what a turn's own label carries, so the two compare equal. */
export function boundedCallId(value: string | null): string | null {
  return value === null ? null : value.slice(0, MAX_WATERFALL_LABEL_CHARS);
}

/** The conversation a usage or card row names. */
export function conversationOf(payload: string): string | null {
  return boundedCallId(asString(parsed(payload)?.callId));
}

/**
 * Every card answered by its verdict, paired by the payload `id` both rows
 * carry, in the order the verdicts landed. A card nobody answered has no end
 * and holds nothing: drawing it to the end of the run would report a wait
 * nobody has finished waiting.
 */
export function closedCards(rows: readonly CardRow[]): ClosedCard[] {
  const open = new Map<
    string,
    { row: CardRow; body: Record<string, unknown> }
  >();
  const out: ClosedCard[] = [];
  for (const row of rows) {
    const body = parsed(row.payload);
    const id = asString(body?.id);
    if (body === null || id === null) {
      continue;
    }
    if (row.kind === 'approval_request') {
      open.set(id, { row, body });
      continue;
    }
    if (row.kind !== 'approval_verdict') {
      continue;
    }
    const started = open.get(id);
    if (started === undefined) {
      continue;
    }
    open.delete(id);
    const startMs = started.row.createdAt.getTime();
    out.push({
      memberId: started.row.memberId,
      seq: started.row.seq,
      conversation: boundedCallId(asString(started.body.callId)),
      request: started.body,
      verdict: body,
      startMs,
      endMs: startMs + Math.max(0, row.createdAt.getTime() - startMs),
    });
  }
  return out;
}

export function cardTimeOf(cards: readonly ClosedCard[]): CardTime {
  const byMember = new Map<string | null, ClosedCard[]>();
  for (const card of cards) {
    byMember.set(card.memberId, [...(byMember.get(card.memberId) ?? []), card]);
  }
  return byMember;
}

/**
 * The stretches of `[startMs, endMs]` a card of this member's conversation was
 * open, merged so no moment counts twice. A card of another conversation — a
 * parallel instance of the same member answering another call — takes nothing
 * out.
 */
export function holdsWithin(
  cards: CardTime,
  memberId: string | null,
  conversation: string | null,
  startMs: number,
  endMs: number,
): CardStretch[] {
  const clipped = (cards.get(memberId) ?? [])
    .filter((card) => card.conversation === conversation)
    .map((card) => ({
      startMs: Math.max(card.startMs, startMs),
      endMs: Math.min(card.endMs, endMs),
    }))
    .filter((stretch) => stretch.endMs > stretch.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  const merged: CardStretch[] = [];
  for (const stretch of clipped) {
    const last = merged[merged.length - 1];
    if (last !== undefined && stretch.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, stretch.endMs);
    } else {
      merged.push({ ...stretch });
    }
  }
  return merged;
}

export function heldMs(stretches: readonly CardStretch[]): number {
  return stretches.reduce(
    (sum, stretch) => sum + stretch.endMs - stretch.startMs,
    0,
  );
}

/** How long cards of its own conversation held a turn that ended at `endMs`. */
export function turnHeldMs(
  cards: CardTime,
  memberId: string | null,
  conversation: string | null,
  endMs: number,
  durationMs: number,
): number {
  return heldMs(
    holdsWithin(cards, memberId, conversation, endMs - durationMs, endMs),
  );
}

/** How long a 1:1 chat's own answered cards held it inside `[startMs, endMs]`. */
export function chatCardHeldMs(
  rows: readonly CardRow[],
  startMs: number,
  endMs: number,
): number {
  return heldMs(
    holdsWithin(cardTimeOf(closedCards(rows)), null, null, startMs, endMs),
  );
}

/** A CLI-timed turn's own duration and the part of it a card held. */
export interface TurnHold {
  memberId: string | null;
  kind: string;
  durationMs: number;
  heldMs: number;
}

/**
 * Each CLI-timed usage row's card hold, keyed by its seq: the stretch its own
 * conversation's cards were open inside `[ended − durationMs, ended]`. A row
 * with no CLI duration has no entry.
 */
export function turnHolds(
  rows: readonly CardRow[],
  cards: CardTime,
): Map<number, TurnHold> {
  const out = new Map<number, TurnHold>();
  for (const row of rows) {
    if (!carriesUsage(row.kind)) {
      continue;
    }
    const durationMs =
      usageFiguresFrom(parsed(row.payload))?.durationMs ?? null;
    if (durationMs === null) {
      continue;
    }
    out.set(row.seq, {
      memberId: row.memberId,
      kind: row.kind,
      durationMs,
      heldMs: turnHeldMs(
        cards,
        row.memberId,
        conversationOf(row.payload),
        row.createdAt.getTime(),
        durationMs,
      ),
    });
  }
  return out;
}

/**
 * Each agent's time over these rows: every CLI-timed usage row — a finished
 * turn, a failed one or a stopped one — less the time a card of its
 * conversation held it. An agent none of whose rows carried a timing has no
 * entry.
 */
export function workedByAgent(
  rows: readonly CardRow[],
  cards: CardTime,
): Map<string | null, number> {
  const out = new Map<string | null, number>();
  for (const turn of turnHolds(rows, cards).values()) {
    out.set(
      turn.memberId,
      (out.get(turn.memberId) ?? 0) +
        Math.max(0, turn.durationMs - turn.heldMs),
    );
  }
  return out;
}

/** {@link workedByAgent} summed over every agent; null when no row was timed. */
export function workedNetOfCards(
  rows: readonly CardRow[],
  cards: CardTime,
): number | null {
  const byAgent = workedByAgent(rows, cards);
  return byAgent.size === 0
    ? null
    : [...byAgent.values()].reduce((sum, ms) => sum + ms, 0);
}
