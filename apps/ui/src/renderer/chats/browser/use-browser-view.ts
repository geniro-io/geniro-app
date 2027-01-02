import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

import { pageBounds, wholeBounds } from '../../../shared/browser-bounds';
import type {
  BrowserBounds,
  BrowserPageWidth,
} from '../../../shared/contracts';
import {
  anyOverlayOpen,
  browserViewsSteppedAside,
  dismissTips,
  holdPageArea,
  holdShownView,
  useAnyOverlayOpen,
  useOnlyTipsOpen,
} from '../../components/browser-occlusion';

export interface BrowserStill {
  src: string;
  /** Insets from the placeholder to the whole-pixel box main gave the view. */
  box: { left: number; top: number; right: number; bottom: number };
}

function roomOf(element: HTMLElement): DOMRect | null {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

function viewBox(
  element: HTMLElement | null,
  pageWidth: BrowserPageWidth | null,
): BrowserStill['box'] {
  if (element === null) {
    return { left: 0, top: 0, right: 0, bottom: 0 };
  }
  const rect = element.getBoundingClientRect();
  const view = wholeBounds(
    pageBounds(
      { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
      pageWidth,
    ),
  );
  return {
    left: view.x - rect.left,
    top: view.y - rect.top,
    right: rect.left + rect.width - (view.x + view.width),
    bottom: rect.top + rect.height - (view.y + view.height),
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
      a.height === b.height &&
      a.room?.width === b.room?.width &&
      a.room?.height === b.room?.height &&
      a.aside === b.aside)
  );
}

/**
 * Keep the chat's native tab view over `placeholder`.
 *
 * `wanted` is whether a page should be showing at all. While any overlay is
 * open the view would sit above it, so a still of the page takes its place: the
 * view is taken off its window, or only held aside while tooltips are all there
 * is, which leaves the page the keyboard. A page held at `pageWidth` takes that
 * width of the placeholder, in the middle.
 */
export function useBrowserView(
  runId: string,
  placeholder: RefObject<HTMLElement | null>,
  wanted: boolean,
  pageWidth: BrowserPageWidth | null,
): { still: BrowserStill | null } {
  const overlayOpen = useAnyOverlayOpen();
  const tipsOnly = useOnlyTipsOpen();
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
              : { src: capture, box: viewBox(placeholder.current, pageWidth) },
          );
          setCovered(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [runId, wanted, overlayOpen, placeholder, pageWidth]);

  // `covered` outlives the last overlay by a render: the view must not leave the window for it.
  const stoodIn = covered && overlayOpen;
  const aside = stoodIn && tipsOnly;
  const onWindow = wanted && (!stoodIn || aside);

  useLayoutEffect(() => {
    if (!onWindow) {
      return;
    }
    return () => {
      void window.geniro
        .browserSetBounds(runId, null)
        .catch(() => undefined)
        .then(() => requestAnimationFrame(browserViewsSteppedAside));
    };
  }, [runId, onWindow]);

  useLayoutEffect(() => {
    const element = placeholder.current;
    if (!onWindow || element === null) {
      return;
    }
    let sent: BrowserBounds | null = null;
    let disposed = false;
    const releaseShown = aside ? null : holdShownView();
    const send = (next: BrowserBounds | null): Promise<unknown> => {
      if (sameBounds(sent, next)) {
        return Promise.resolve();
      }
      sent = next;
      return window.geniro.browserSetBounds(runId, next).catch(() => undefined);
    };
    const measure = (): Promise<unknown> => {
      const rect = roomOf(element);
      return send(
        rect === null
          ? null
          : {
              ...pageBounds(
                {
                  x: rect.left,
                  y: rect.top,
                  width: rect.width,
                  height: rect.height,
                },
                pageWidth,
              ),
              ...(aside ? { aside } : {}),
            },
      );
    };
    void measure().then(() => {
      requestAnimationFrame(() => {
        if (aside) {
          browserViewsSteppedAside();
        } else if (!disposed && !anyOverlayOpen()) {
          // The still stays until main has placed the view over it.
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
    // A key that reaches the page never reaches the window's own key handlers.
    const stopKeys = aside
      ? window.geniro.onBrowserState((event) => {
          if (event.keyWhileAside === true && event.state.runId === runId) {
            dismissTips();
          }
        })
      : null;
    return () => {
      disposed = true;
      releaseShown?.();
      window.removeEventListener('resize', remeasure);
      observer?.disconnect();
      stopKeys?.();
      sent = null;
    };
  }, [runId, onWindow, aside, placeholder, pageWidth]);

  return { still };
}
