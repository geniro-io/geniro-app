import type { EntityManager } from '@mikro-orm/sqlite';

import type { OwnFlowRow, OwnFlowWindow } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';

/** How many rows of a kind one statement reads; a longer stretch is read in several. */
const PAGE = 200;

/** Every row of these windows after `after`, in order. */
export async function everyRow(
  items: ItemDao,
  em: EntityManager,
  windows: readonly OwnFlowWindow[],
  after: number,
): Promise<OwnFlowRow[]> {
  const rows: OwnFlowRow[] = [];
  for (const window of windows) {
    for (let from: number | null = after; from !== null;) {
      const page: OwnFlowRow[] = await items.ownFlowRows(
        [{ ...window, after: from, oldest: PAGE }],
        em,
      );
      rows.push(...page);
      from =
        page.length < PAGE ? null : Math.max(...page.map(({ seq }) => seq));
    }
  }
  return rows.sort((a, b) => a.seq - b.seq);
}
