import { useLayoutEffect, useRef } from 'react';

import { FADE_EASE, playFrames } from '../components/play-frames';
import { useLatestCallback } from '../components/use-latest-callback';

const FADE_MS = 160;

interface LeftPanel {
  panel: HTMLElement;
  box: DOMRect;
  scrolled: number;
}

const cardsOf = (panel: HTMLElement): HTMLElement | null =>
  panel.querySelector<HTMLElement>('[data-slot="pinned-request-cards"]');

/**
 * Fades the docked card out where it stood once the last one was dealt with:
 * the message box under it keeps its place and the transcript takes the room
 * at once. Leaving the chat itself plays nothing. Answers what the dock calls
 * with its panel right before it goes.
 */
export function useDockFade(
  docked: boolean,
  runId: string,
): (panel: HTMLElement) => void {
  const leftRef = useRef<LeftPanel | null>(null);
  const dockedRunRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const left = leftRef.current;
    const dealtWith = !docked && dockedRunRef.current === runId;
    leftRef.current = null;
    dockedRunRef.current = docked ? runId : null;
    if (left === null || !dealtWith || left.box.width === 0) {
      return;
    }
    const { panel, box, scrolled } = left;
    const ghost = document.createElement('div');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.style.cssText = `position:fixed;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;display:flex;flex-direction:column;pointer-events:none`;
    ghost.append(panel);
    document.body.append(ghost);
    cardsOf(panel)?.scrollTo?.({ top: scrolled });
    void playFrames(ghost, [{ opacity: 1 }, { opacity: 0 }], {
      duration: FADE_MS,
      easing: FADE_EASE,
      fill: 'forwards',
    }).then(() => ghost.remove());
  }, [docked, runId]);
  return useLatestCallback((panel: HTMLElement): void => {
    leftRef.current = {
      panel,
      box: panel.getBoundingClientRect(),
      scrolled: cardsOf(panel)?.scrollTop ?? 0,
    };
  }, []);
}
