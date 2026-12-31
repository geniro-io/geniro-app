import type * as React from 'react';
import { useEffect, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

export const HOLD_MS = 450;
/** How far a finger may drift before the press counts as a scroll. */
export const SLOP_PX = 10;

/**
 * A finger held on an element, as a second way to the menu its own button
 * opens. The release after it presses nothing. A mouse and a press inside a
 * layer opened from the element are left alone.
 */
export function useLongPress(
  onLongPress: () => void,
  enabled: boolean,
): {
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
} {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const onPointerDown = useLatestCallback(
    (event: React.PointerEvent<HTMLElement>): void => {
      stop.current?.();
      if (
        !enabled ||
        event.pointerType === 'mouse' ||
        !event.currentTarget.contains(event.target as Node)
      ) {
        return;
      }
      const { clientX, clientY, pointerId } = event;
      const onMove = (move: PointerEvent): void => {
        if (
          move.pointerId === pointerId &&
          Math.hypot(move.clientX - clientX, move.clientY - clientY) > SLOP_PX
        ) {
          stop.current?.();
        }
      };
      const end = (): void => stop.current?.();
      const timer = setTimeout(() => {
        stop.current?.();
        const swallow = (click: Event): void => {
          click.preventDefault();
          click.stopPropagation();
        };
        const release = (): void => {
          setTimeout(
            () => window.removeEventListener('click', swallow, true),
            50,
          );
          window.removeEventListener('pointerup', release, true);
          window.removeEventListener('pointercancel', release, true);
        };
        window.addEventListener('click', swallow, true);
        window.addEventListener('pointerup', release, true);
        window.addEventListener('pointercancel', release, true);
        onLongPress();
      }, HOLD_MS);
      stop.current = () => {
        stop.current = null;
        clearTimeout(timer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
      };
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },
    [enabled, onLongPress],
  );
  return { onPointerDown };
}
