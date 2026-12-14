import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

import type { BrowserBounds } from '../../../shared/contracts';
import {
  anyOverlayOpen,
  browserViewsSteppedAside,
  holdPageArea,
  holdShownView,
  useAnyOverlayOpen,
} from '../../components/browser-occlusion';

export interface BrowserStill {
  src: string;
  /** Insets from the placeholder to the whole-pixel box main gave the view. */
  box: { left: number; top: number; right: number; bottom: number };
}

/** Main rounds the view's bounds, so the still takes the same box or the page moves as they swap. */
function viewBox(element: HTMLElement | null): BrowserStill['box'] {
  if (element === null) {
    return { left: 0, top: 0, right: 0, bottom: 0 };
  }
  const rect = element.getBoundingClientRect();
  const x = Math.round(rect.left);
  const y = Math.round(rect.top);
  return {
    left: x - rect.left,
    top: y - rect.top,
    right: rect.left + rect.width - (x + Math.round(rect.width)),
    bottom: rect.top + rect.height - (y + Math.round(rect.height)),
  };
}

function sameBounds(a: BrowserBounds | null, b: BrowserBounds | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.x === b.x &&
      a.y === b.y &&
      a.width === b.width &&
      a.height === b.height)
  );
}

/**
 * Keep the chat's native tab view over `placeholder`.
 *
 * `wanted` is whether a page should be showing at all. While any overlay is
 * open the view would sit above it, so a still of the page takes its place and
 * the view is hidden until the overlay closes.
 */
export function useBrowserView(
  runId: string,
  placeholder: RefObject<HTMLElement | null>,
  wanted: boolean,
): { still: BrowserStill | null } {
  const overlayOpen = useAnyOverlayOpen();
  const [covered, setCovered] = useState(false);
  const [still, setStill] = useState<BrowserStill | null>(null);

  useEffect(() => {
    const element = placeholder.current;
    return wanted && element !== null ? holdPageArea(element) : undefined;
  }, [runId, wanted, placeholder]);

  useEffect(() => {
    if (!wanted || !overlayOpen) {
      setCovered(false);
      if (!wanted) {
        setStill(null);
      }
      return;
    }
    let cancelled = false;
    void window.geniro
      .browserCapture(runId)
      .catch(() => null)
      .then((capture) => {
        if (!cancelled) {
          setStill(
            capture === null
              ? null
              : { src: capture, box: viewBox(placeholder.current) },
          );
          setCovered(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [runId, wanted, overlayOpen, placeholder]);

  const showing = wanted && !covered;

  useLayoutEffect(() => {
    const element = placeholder.current;
    if (!showing || element === null) {
      return;
    }
    let sent: BrowserBounds | null = null;
    let disposed = false;
    const releaseShown = holdShownView();
    const send = (next: BrowserBounds | null): Promise<unknown> => {
      if (sameBounds(sent, next)) {
        return Promise.resolve();
      }
      sent = next;
      return window.geniro.browserSetBounds(runId, next).catch(() => undefined);
    };
    const measure = (): Promise<unknown> => {
      const rect = element.getBoundingClientRect();
      return send(
        rect.width > 0 && rect.height > 0
          ? {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
            }
          : null,
      );
    };
    // The still stays until main has placed the view over it.
    void measure().then(() => {
      requestAnimationFrame(() => {
        if (!disposed && !anyOverlayOpen()) {
          setStill(null);
        }
      });
    });
    const remeasure = (): void => {
      void measure();
    };
    window.addEventListener('resize', remeasure);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(remeasure);
    if (observer !== null) {
      observer.observe(element);
      const column = element.closest('[data-slot="browser-column"]');
      for (const neighbour of [
        column?.parentElement,
        column?.previousElementSibling,
      ]) {
        if (neighbour) {
          observer.observe(neighbour);
        }
      }
    }
    return () => {
      disposed = true;
      releaseShown();
      window.removeEventListener('resize', remeasure);
      observer?.disconnect();
      sent = null;
      void window.geniro
        .browserSetBounds(runId, null)
        .catch(() => undefined)
        .then(() => requestAnimationFrame(browserViewsSteppedAside));
    };
  }, [runId, showing, placeholder]);

  return { still };
}
