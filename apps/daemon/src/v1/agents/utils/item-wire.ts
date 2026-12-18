import type { ItemWire, WireRow } from '../chat.types';
import { OUTSIDE_ANY_CALL } from './call-membership';
import { callStartedTitle } from './call-title';
import { parseJsonColumn } from './json-util';
import { asLateResultRow } from './late-script-result';

/**
 * A stored row as the wire carries it — `payload` parsed back from its JSON
 * text, so the renderer receives structured data rather than a doubly-encoded
 * string. The one projection every route serving transcript rows goes through,
 * so a page and the rows it is anchored by cannot differ in shape.
 */
export function itemToWire(item: WireRow): ItemWire {
  return asLateResultRow({
    id: item.id,
    runId: item.runId,
    memberId: item.memberId,
    seq: item.seq,
    kind: item.kind,
    role: item.role,
    payload: withReadableCallTitle(item.kind, parseJsonColumn(item.payload)),
    createdAt: item.createdAt.toISOString(),
    inCall: inCallWire(item.inCall),
  });
}

/** A `call_started` row's title as every client shows it (`callStartedTitle`), so no client reads a stored title itself. */
export function withReadableCallTitle(kind: string, payload: unknown): unknown {
  if (
    kind !== 'call_started' ||
    payload === null ||
    typeof payload !== 'object'
  ) {
    return payload;
  }
  return { ...payload, title: callStartedTitle(payload) };
}

/** `Item.inCall` as the wire states it: absent while unstamped, null outside every call. */
export function inCallWire(inCall: string | null): string | null | undefined {
  if (inCall === null) {
    return undefined;
  }
  return inCall === OUTSIDE_ANY_CALL ? null : inCall;
}
