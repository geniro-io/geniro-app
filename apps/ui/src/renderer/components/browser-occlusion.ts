import { useEffect, useSyncExternalStore } from 'react';

/**
 * The in-app browser's tabs are native views drawn above the whole page, so an
 * open dialog, menu or popover would sit under one. Every overlay reports
 * itself here while it is open and the browser pane hides its view meanwhile.
 *
 * A module store rather than a provider: the overlay primitives are used
 * everywhere, a portal or a second root would miss a provider, and outside a
 * chat nothing listens and nothing changes.
 */
let openOverlays = 0;
let shownViews = 0;
let coverTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const pageAreas = new Set<Element>();

/** Register the box a browser page is shown in, by its view or its still; call the answer to forget it. */
export function holdPageArea(element: Element): () => void {
  pageAreas.add(element);
  return () => {
    pageAreas.delete(element);
  };
}

/** Whether a box on the window lies over a browser page, which would draw over it. */
export function reachesBrowserPage(box: {
  left: number;
  top: number;
  width: number;
  height: number;
}): boolean {
  return [...pageAreas].some((element) => {
    const page = element.getBoundingClientRect();
    return (
      box.left < page.right &&
      box.left + box.width > page.left &&
      box.top < page.bottom &&
      box.top + box.height > page.top
    );
  });
}

/** The longest an overlay opening over a browser page stays unseen while the page steps aside. */
export const COVER_WAIT_MS = 250;
export const COVERING_ATTRIBUTE = 'data-browser-covering';

function setCovering(on: boolean): void {
  if (coverTimer !== null) {
    clearTimeout(coverTimer);
    coverTimer = null;
  }
  if (on) {
    document.documentElement.setAttribute(COVERING_ATTRIBUTE, '');
    coverTimer = setTimeout(() => setCovering(false), COVER_WAIT_MS);
  } else {
    document.documentElement.removeAttribute(COVERING_ATTRIBUTE);
  }
}

/**
 * Count a browser page drawn over the window; call the answer once it is
 * hidden. While one is drawn, an overlay that opens stays unseen
 * (`data-covers-browser`) until the page steps aside, rather than showing cut
 * by the page for the moment that takes.
 */
export function holdShownView(): () => void {
  shownViews += 1;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      shownViews -= 1;
    }
  };
}

/** The browser pages have stepped aside: show the overlays that waited. */
export function browserViewsSteppedAside(): void {
  setCovering(false);
}

function announce(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Count an overlay that is not a component (a drag in progress); call the answer to end it. */
export function holdOverlay(): () => void {
  openOverlays += 1;
  announce();
  let released = false;
  return () => {
    if (!released) {
      released = true;
      openOverlays -= 1;
      announce();
    }
  };
}

/** Count this overlay as covering the page for as long as `open` holds. */
export function useReportOverlayOpen(open: boolean): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    openOverlays += 1;
    if (openOverlays === 1 && shownViews > 0) {
      setCovering(true);
    }
    announce();
    return () => {
      openOverlays -= 1;
      if (openOverlays === 0) {
        setCovering(false);
      }
      announce();
    };
  }, [open]);
}

/** Whether any dialog, menu or popover is open right now, read outside a render. */
export function anyOverlayOpen(): boolean {
  return openOverlays > 0;
}

/** True while any dialog, menu or popover is open. */
export function useAnyOverlayOpen(): boolean {
  return useSyncExternalStore(subscribe, anyOverlayOpen, () => false);
}
