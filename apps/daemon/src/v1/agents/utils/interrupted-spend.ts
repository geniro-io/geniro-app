import type { AgentUsage } from '../adapters/adapter.types';
import { asRecord, parseJsonColumn } from './json-util';

/**
 * The payload of the `turn_cancelled` row holding what a turn the daemon's own
 * stop cut off had spent. `continues` says no user stopped it, and `insideTurn`
 * that the row ends nothing: the reconcile's own rows do.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/transcript-item.tsx` (the
 * `turn_cancelled` case) and `settled-status.ts` read these two keys.
 */
export function interruptedSpendPayload(
  usage: AgentUsage,
  owner: { memberId: string | null; callId: string | null },
): Record<string, unknown> {
  return {
    usage,
    continues: true,
    insideTurn: true,
    ...(owner.memberId === null ? {} : { nodeId: owner.memberId }),
    ...(owner.callId === null ? {} : { callId: owner.callId }),
  };
}

export function isInterruptedSpendRow(row: {
  kind: string;
  payload: unknown;
}): boolean {
  if (row.kind !== 'turn_cancelled') {
    return false;
  }
  const payload = asRecord(parseJsonColumn(row.payload));
  return payload?.continues === true && payload.insideTurn === true;
}
