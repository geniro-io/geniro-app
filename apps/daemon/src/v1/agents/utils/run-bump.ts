import type { ItemKind } from '../../runs/runs.types';
import { payloadString } from './json-util';

/**
 * The rows that move a thread up its list: what the user writes into it, a
 * turn of its own ending, and a question put to the user or answered. What an
 * agent writes while it works does not, or two working threads swap places.
 */
export const BUMP_TURN_END_KINDS = [
  'turn_complete',
  'turn_cancelled',
  'error',
] as const satisfies readonly ItemKind[];

export const BUMP_QUESTION_KINDS = [
  'approval_request',
  'approval_verdict',
] as const satisfies readonly ItemKind[];

export function bumpsThread(row: {
  kind: ItemKind;
  role: string | null;
  payload: unknown;
}): boolean {
  if (BUMP_QUESTION_KINDS.some((kind) => kind === row.kind)) {
    return true;
  }
  if (payloadString(row.payload, 'parentToolUseId') !== null) {
    return false;
  }
  if (row.kind === 'message') {
    return row.role === 'user';
  }
  if (!BUMP_TURN_END_KINDS.some((kind) => kind === row.kind)) {
    return false;
  }
  const record = row.payload as { continues?: unknown } | null;
  return (
    payloadString(row.payload, 'callId') === null && record?.continues !== true
  );
}
