import { useLayoutEffect } from 'react';

import { type AppView, sectionOf } from './nav-rail';
import { useLatestCallback } from './use-latest-callback';
import { useNarrowViewport } from './use-narrow-viewport';
import { usePersistedFlag } from './use-persisted-flag';

/** Up to this width the menu starts as the rail, or the page would lose too much room. */
const TIGHT_MAX_WIDTH_PX = 1199;

const MAIN_MENU = '[data-slot="main-menu"]';

function focusItem(name: string): void {
  const find = (item: string): HTMLElement | null =>
    document.querySelector<HTMLElement>(
      `${MAIN_MENU} :not([inert] *)[data-nav="${item}"]`,
    );
  (
    find(name) ?? (name === 'toggle' ? null : find(sectionOf(name as AppView)))
  )?.focus();
}

/** Called by the wide menu and by the rail: the item that had the keyboard keeps it when one takes the other's place. */
export function useFocusOverSwap(
  focused: React.RefObject<string | null>,
): void {
  useLayoutEffect(() => {
    if (focused.current !== null) {
      focusItem(focused.current);
      focused.current = null;
    }
    return () => {
      const item = document.activeElement?.closest<HTMLElement>(
        `${MAIN_MENU} :is([data-nav], [data-nav-fold])`,
      );
      focused.current = item?.dataset.nav ?? item?.dataset.navFold ?? null;
    };
  }, [focused]);
}

/**
 * Whether the main menu is drawn at full width. What the user chose is kept on
 * this device for a wide and for a narrow window apart.
 */
export function useMainMenu(): { wide: boolean; toggle: () => void } {
  const tight = useNarrowViewport(TIGHT_MAX_WIDTH_PX);
  const [roomyWide, setRoomyWide] = usePersistedFlag(
    'geniro:menu-wide:roomy',
    true,
  );
  const [tightWide, setTightWide] = usePersistedFlag(
    'geniro:menu-wide:tight',
    false,
  );
  const wide = tight ? tightWide : roomyWide;
  const toggle = useLatestCallback((): void => {
    (tight ? setTightWide : setRoomyWide)(!wide);
  }, [tight, wide]);
  return { wide, toggle };
}
