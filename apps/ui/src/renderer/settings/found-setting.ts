import { createContext, useContext, useEffect } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import type { CatalogEntry } from './settings-catalog';

/** The setting search is opening right now; null once it is on screen. */
export const FoundSettingContext = createContext<CatalogEntry | null>(null);

/** Opens what folds one of `entries` away when search looks for it. */
export function useFoundSetting(
  entries: readonly CatalogEntry[],
  open: (entry: CatalogEntry) => void,
): void {
  const found = useContext(FoundSettingContext);
  const here = found !== null && entries.includes(found) ? found : null;
  const openLatest = useLatestCallback(open, []);
  useEffect(() => {
    if (here !== null) {
      openLatest(here);
    }
  }, [here, openLatest]);
}
