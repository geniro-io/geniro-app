import type { RefObject } from 'react';

import { useNarrowViewport } from '../components/use-narrow-viewport';
import { useTypedUnderKeyboard } from '../components/use-soft-keyboard-open';

export type DockTyping = 'answer' | 'message' | null;

/**
 * Where a phone's user types while the on-screen keyboard has its room: in a
 * docked card, or elsewhere in the same chat (its message box, a reply box in
 * the conversation). The other gives way.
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
    return dock.parentElement?.contains(field) === true ? 'message' : null;
  });
  return phone ? typing : null;
}
