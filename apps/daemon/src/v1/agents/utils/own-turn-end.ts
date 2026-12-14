import type { OwnFlowRow } from '../chat.types';
import { asRecord, parseJsonColumn } from './json-util';

/** The end of one of the thread's own turns, never the row a team run closes its pass with. */
export function isOwnTurnEnd(row: Pick<OwnFlowRow, 'payload'>): boolean {
  const payload = asRecord(parseJsonColumn(row.payload));
  const reason = payload?.stopReason;
  return (
    payload?.insideTurn !== true &&
    !(typeof reason === 'string' && reason.startsWith('team_'))
  );
}
