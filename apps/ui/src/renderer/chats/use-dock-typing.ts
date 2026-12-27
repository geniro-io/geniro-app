import type { RefObject } from 'react';

import { useNarrowViewport } from '../components/use-narrow-viewport';
import { useTypedUnderKeyboard } from '../components/use-soft-keyboard-open';

export type DockTyping = 'answer' | 'message' | null;

/**
 * Where a phone's user types while the on-screen keyboard has its room: in a
 * docked card, or in the message box of the same chat. The other gives way.
 */
export function useDockTyping(
  dockRef: RefObject<HTMLElement | null>,
): DockTyping {
  const phone = useNarrowViewport();
  const typing = useTypedUnderKeyboard<'answer' | 'message'>((field) => {
    const dock = dockRef.current;
    if (dock === null) {
      return null;
    }
    if (dock.contains(field)) {
      return 'answer';
    }
    return field.closest('[data-slot="composer-dock"]')?.parentElement ===
      dock.parentElement
      ? 'message'
      : null;
  });
  return phone ? typing : null;
}
