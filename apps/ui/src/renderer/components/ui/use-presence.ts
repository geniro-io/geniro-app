import { useEffect, useRef, useState } from 'react';

/**
 * Keeps a surface mounted while it plays its leaving animation: `mounted`
 * stays true for `exitMs` after `open` turns false, with `leaving` set
 * meanwhile, so the surface can swap its entering animation for its leaving
 * one. A timer that outlives the component is cleared, never fired.
 */
export function usePresence(
  open: boolean,
  exitMs: number,
): { mounted: boolean; leaving: boolean } {
  const [mounted, setMounted] = useState(open);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (open) {
      setMounted(true);
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      setMounted(false);
    }, exitMs);
    return () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [open, exitMs]);

  return { mounted: open || mounted, leaving: !open && mounted };
}

/** A panel's leaving time: two thirds of `--motion-panel` (220ms). */
export const PANEL_EXIT_MS = 147;
