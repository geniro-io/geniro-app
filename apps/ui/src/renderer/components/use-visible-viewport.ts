import { useLayoutEffect } from 'react';

import { useNarrowViewport } from './use-narrow-viewport';
import { useSoftKeyboardOpen } from './use-soft-keyboard-open';

export const VISIBLE_VIEWPORT_TOP = '--visible-viewport-top';
export const VISIBLE_VIEWPORT_HEIGHT = '--visible-viewport-height';

/**
 * A phone surface fixed to the window, placed over the part of it the
 * on-screen keyboard leaves visible. iOS keeps the window as tall under the
 * keyboard, so a surface as tall as the window keeps its lower part, and the
 * field typed in there, under the keyboard: the browser then moves the whole
 * page to show the caret instead of the surface scrolling its own body.
 * Applied only while the keyboard is up, over {@link useVisibleViewport}.
 */
export const VISIBLE_VIEWPORT_BOX =
  'max-sm:top-[var(--visible-viewport-top,0px)] max-sm:h-[var(--visible-viewport-height,100%)]';

/**
 * Publishes the visible part of the window (`visualViewport`) on the root as
 * {@link VISIBLE_VIEWPORT_TOP} and {@link VISIBLE_VIEWPORT_HEIGHT} while the
 * on-screen keyboard is up on a phone, for {@link VISIBLE_VIEWPORT_BOX}.
 * Mounted once, by the app.
 */
export function useVisibleViewport(): void {
  const keyboard = useSoftKeyboardOpen();
  const phone = useNarrowViewport();
  const active = keyboard && phone;

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!active || viewport === null || viewport === undefined) {
      return;
    }
    const root = document.documentElement;
    const write = (): void => {
      root.style.setProperty(VISIBLE_VIEWPORT_TOP, `${viewport.offsetTop}px`);
      root.style.setProperty(VISIBLE_VIEWPORT_HEIGHT, `${viewport.height}px`);
    };
    write();
    viewport.addEventListener('resize', write);
    viewport.addEventListener('scroll', write);
    return () => {
      viewport.removeEventListener('resize', write);
      viewport.removeEventListener('scroll', write);
      root.style.removeProperty(VISIBLE_VIEWPORT_TOP);
      root.style.removeProperty(VISIBLE_VIEWPORT_HEIGHT);
    };
  }, [active]);
}
