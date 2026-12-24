import type { Item } from '../../runs/entity/item.entity';
import type { AgentKind } from '../../runs/runs.types';
import { parseJsonColumn } from './json-util';
import { turnAgentKindOf, usageFiguresFrom } from './usage-figures';

type UsageRow = Pick<Item, 'seq' | 'memberId' | 'payload'>;

/** Which CLI ran the turn a usage row closed. */
export type TurnKindReader = (
  row: Pick<Item, 'seq' | 'memberId'>,
  payload: unknown,
) => AgentKind | null;

/**
 * Reads each usage row's CLI: the one the row names, else the one the usage
 * ledger recorded as the turn ended, else the one its member is on now. A
 * member that moved to a CLI billed by its account would otherwise take the
 * price of its earlier turns out of every total with it.
 *
 * Only rows from before usage rows named their CLI need the ledger, so
 * `recorded` is asked only when one of them holds a price the member's CLI of
 * today would leave out.
 */
export async function turnKindReader(
  rows: readonly UsageRow[],
  kindNow: ReadonlyMap<string | null, AgentKind | null>,
  pollsSpend: (kind: string | null) => boolean,
  recorded: () => Promise<ReadonlyMap<number, AgentKind>>,
): Promise<TurnKindReader> {
  const unsure = rows.some((row) => {
    if (
      row.memberId === null ||
      !pollsSpend(kindNow.get(row.memberId) ?? null)
    ) {
      return false;
    }
    const payload = parseJsonColumn(row.payload);
    return (
      turnAgentKindOf(payload) === null &&
      (usageFiguresFrom(payload)?.costUsd ?? null) !== null
    );
  });
  const ledger = unsure ? await recorded() : null;
  return (row, payload) =>
    turnAgentKindOf(payload) ??
    ledger?.get(row.seq) ??
    kindNow.get(row.memberId) ??
    null;
}
