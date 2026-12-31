import { type RefObject, useEffect } from 'react';

import { scrolledWithin, TEXT_FIELD } from '../components/ui/use-sheet-drag';
import { useLatestCallback } from '../components/use-latest-callback';

/** How far a finger pulls a card down before it folds. */
const PULL_PX = 64;

/**
 * A second way to fold a docked card on a phone: a finger that starts with the
 * card at its top and is let go further down. Every listener is passive, so the
 * card's own scroll never waits for this one.
 */
export function usePullToFold(
  panel: RefObject<HTMLElement | null>,
  enabled: boolean,
  onFold: () => void,
): void {
  const fold = useLatestCallback(onFold, []);
  useEffect(() => {
    const box = panel.current;
    if (!enabled || box === null) {
      return;
    }
    let from: { x: number; y: number } | null = null;
    const start = (event: TouchEvent): void => {
      const touch = event.touches[0];
      const target = event.target as Element;
      from =
        event.touches.length !== 1 ||
        touch === undefined ||
        target.closest(TEXT_FIELD) !== null ||
        scrolledWithin(target, box)
          ? null
          : { x: touch.clientX, y: touch.clientY };
    };
    const end = (event: TouchEvent): void => {
      const began = from;
      from = null;
      const touch = event.changedTouches[0];
      if (began === null || touch === undefined) {
        return;
      }
      const down = touch.clientY - began.y;
      if (down >= PULL_PX && down > Math.abs(touch.clientX - began.x)) {
        fold();
      }
    };
    const cancel = (): void => {
      from = null;
    };
    box.addEventListener('touchstart', start, { passive: true });
    box.addEventListener('touchend', end, { passive: true });
    box.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      box.removeEventListener('touchstart', start);
      box.removeEventListener('touchend', end);
      box.removeEventListener('touchcancel', cancel);
    };
  }, [panel, enabled, fold]);
}
