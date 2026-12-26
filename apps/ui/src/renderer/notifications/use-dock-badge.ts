import { useEffect } from 'react';

import type { AttentionCounts } from '../command-center/use-attention-cards';

/**
 * Keeps the Dock icon's count at how many cards wait on the user, the Inbox's
 * own total. Until every source of the cards has answered, the icon keeps the
 * count it had.
 */
export function useDockBadge({
  counts,
  loaded,
}: {
  counts: Pick<AttentionCounts, 'total'>;
  loaded: boolean;
}): void {
  const { total } = counts;
  useEffect(() => {
    if (loaded) {
      window.geniro.setDockBadge(total).catch((err: unknown) => {
        console.error('failed to set the Dock icon count', err);
      });
    }
  }, [loaded, total]);
}
