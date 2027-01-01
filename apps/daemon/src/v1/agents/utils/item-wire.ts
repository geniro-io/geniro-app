import type { ItemWire, WireRow } from '../chat.types';
import { OUTSIDE_ANY_CALL } from './call-membership';
import { LATER_REPORT_KEY } from './call-seed';
import { callStartedTitle } from './call-title';
import { parseJsonColumn } from './json-util';
import { asLateResultRow } from './late-script-result';
import { TURN_CONFIG_DIR_KEY } from './used-accounts';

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
    payload: wirePayload(item.kind, parseJsonColumn(item.payload)),
    createdAt: item.createdAt.toISOString(),
    inCall: inCallWire(item.inCall),
  });
}

/**
 * A `call_started` row's title as every client shows it (`callStartedTitle`),
 * so no client reads a stored title itself, and a turn's ending without what
 * the daemon keeps on it for itself.
 */
export function wirePayload(kind: string, payload: unknown): unknown {
  if (payload === null || typeof payload !== 'object') {
    return payload;
  }
  if (LATER_REPORT_KEY in payload || TURN_CONFIG_DIR_KEY in payload) {
    const {
      [LATER_REPORT_KEY]: _kept,
      [TURN_CONFIG_DIR_KEY]: _dir,
      ...rest
    } = payload as Record<string, unknown>;
    return rest;
  }
  if (kind !== 'call_started') {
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
