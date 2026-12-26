import { useEffect } from 'react';

import type { AttentionCounts } from '../command-center/use-attention-cards';

/**
 * Keeps the Dock icon's count at how many things need the user, the one number
 * every screen shows. Until every source of the cards has answered, the icon keeps the
 * count it had.
 */
export function useDockBadge({
  counts,
  loaded,
}: {
  counts: Pick<AttentionCounts, 'needsYou'>;
  loaded: boolean;
}): void {
  const { needsYou } = counts;
  useEffect(() => {
    if (loaded) {
      window.geniro.setDockBadge(needsYou).catch((err: unknown) => {
        console.error('failed to set the Dock icon count', err);
      });
    }
  }, [loaded, needsYou]);
}
