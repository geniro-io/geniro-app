import type { ChatTotalsWire } from '../chat.types';
import { asRecord, parseJsonColumn } from './json-util';
import {
  addUsage,
  addWallWork,
  emptyTotals,
  usageFiguresFrom,
} from './usage-figures';

export interface ConversationTotals {
  byMember: Map<string, ChatTotalsWire>;
  byOwnConversation: Map<string, ChatTotalsWire>;
  byCall: Map<string, { memberId: string; totals: ChatTotalsWire }>;
}

/**
 * Fold a run's turn rows — every row of {@link USAGE_ITEM_KINDS}, in seq order —
 * into the spend and worked time of each member, of each member's own
 * conversation and of each call. A turn counts wherever it ended: a failed or
 * stopped turn that carried usage is spend like any other.
 */
export function foldConversationTotals(
  rows: readonly { seq: number; memberId: string | null; payload: string }[],
  holds: ReadonlyMap<number, { heldMs: number }> = new Map(),
  wallBySeq: ReadonlyMap<number, number> = new Map(),
): ConversationTotals {
  const byMember = new Map<string, ChatTotalsWire>();
  const byOwnConversation = new Map<string, ChatTotalsWire>();
  const byCall = new Map<
    string,
    { memberId: string; totals: ChatTotalsWire }
  >();
  for (const row of rows) {
    if (row.memberId === null) {
      continue;
    }
    const payload = asRecord(parseJsonColumn(row.payload));
    const figures = usageFiguresFrom(payload);
    const wallMs = wallBySeq.get(row.seq);
    if (figures === null && wallMs === undefined) {
      continue;
    }
    const callId = typeof payload?.callId === 'string' ? payload.callId : null;
    const conversation =
      callId === null
        ? totalsIn(byOwnConversation, row.memberId)
        : callTotalsIn(byCall, callId, row.memberId);
    for (const totals of [totalsIn(byMember, row.memberId), conversation]) {
      if (figures !== null) {
        addUsage(totals, {
          ...figures,
          heldMs: holds.get(row.seq)?.heldMs ?? null,
        });
      }
      addWallWork(totals, wallMs);
    }
  }
  return { byMember, byOwnConversation, byCall };
}

function totalsIn(
  map: Map<string, ChatTotalsWire>,
  key: string,
): ChatTotalsWire {
  const totals = map.get(key) ?? emptyTotals();
  map.set(key, totals);
  return totals;
}

function callTotalsIn(
  byCall: Map<string, { memberId: string; totals: ChatTotalsWire }>,
  callId: string,
  memberId: string,
): ChatTotalsWire {
  const call = byCall.get(callId) ?? { memberId, totals: emptyTotals() };
  byCall.set(callId, call);
  return call.totals;
}
