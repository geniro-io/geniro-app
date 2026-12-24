import { cssZoomOf } from '../components/ui/css-zoom';
import { TRANSCRIPT_ROW } from './transcript-row';

/** How far past the view, in views, rows stay drawn; a scroll of one view draws the next ones, so none is met undrawn. */
const DRAWN_VIEWS = 3;
/** The first pass waits out an opening, and changes that come one after another share a pass. */
const PASS_AFTER_MS = 500;
const WIDTH_SETTLE_MS = 150;
/** What goes on by itself off screen: an embedded page, a playing file. */
const LIVE_CONTENT = 'iframe, video, audio';

function rowsIn(node: Node): HTMLElement[] {
  if (!(node instanceof HTMLElement)) {
    return [];
  }
  const inside = Array.from(node.querySelectorAll<HTMLElement>(TRANSCRIPT_ROW));
  return node.matches(TRANSCRIPT_ROW) ? [node, ...inside] : inside;
}

function rowOf(target: EventTarget | null): HTMLElement | null {
  const element = target instanceof Text ? target.parentElement : target;
  return element instanceof Element
    ? element.closest<HTMLElement>(TRANSCRIPT_ROW)
    : null;
}

/**
 * Keeps the browser from laying out and painting the rows of `scroller` that
 * are far off screen, until the returned stop runs. The rows stay in the page,
 * each at the exact height it was drawn with, so scrolling, jumps and whatever
 * reads their places see the thread as if it were all drawn. `holdPlace` holds
 * the reader's place from a new width or canvas zoom until every row is measured
 * again.
 */
export function skipOffscreenRows(
  scroller: HTMLElement,
  holdPlace: () => { release: () => void } | null = () => null,
): () => void {
  if (typeof ResizeObserver === 'undefined') {
    return () => undefined;
  }
  const drawn = new Set(rowsIn(scroller));
  const skipped = new Set<HTMLElement>();
  let drawnAt = scroller.scrollTop;
  let zoom = cssZoomOf(scroller);
  let place: ReturnType<typeof holdPlace> = null;
  let pass: ReturnType<typeof setTimeout> | undefined;

  const measure = (rows: Iterable<HTMLElement>) => {
    const view = scroller.getBoundingClientRect();
    const reach = view.height * DRAWN_VIEWS;
    // Hidden behind another page, nothing has a place to measure.
    return view.height === 0
      ? []
      : Array.from(rows, (row) => {
          const { top, bottom, height } = row.getBoundingClientRect();
          return {
            row,
            height,
            far: bottom < view.top - reach || top > view.bottom + reach,
          };
        });
  };

  const draw = (row: HTMLElement): void => {
    row.style.removeProperty('content-visibility');
    row.style.removeProperty('height');
    row.style.removeProperty('flex-shrink');
    skipped.delete(row);
    drawn.add(row);
  };
  const drawNear = (): void => {
    drawnAt = scroller.scrollTop;
    measure(skipped)
      .filter(({ far }) => !far)
      .forEach(({ row }) => draw(row));
  };
  const skipFar = (): void => {
    const leaving = measure(drawn)
      .filter(
        ({ row, height, far }) =>
          far &&
          height > 0 &&
          // A skipped row that holds rows would take their heights with it.
          row.querySelector(`${TRANSCRIPT_ROW}, ${LIVE_CONTENT}`) === null,
      )
      .map(({ row, height }) => {
        // The box is exact, but scaled while the canvas is pinched; the
        // computed height never is, and is rounded: over a thread that drifts.
        const exact = height / cssZoomOf(row);
        const own = Number.parseFloat(getComputedStyle(row).height);
        return { row, height: Math.abs(exact - own) < 0.1 ? exact : own };
      });
    for (const { row, height } of leaving) {
      row.style.height = `${height}px`;
      row.style.flexShrink = '0';
      row.style.contentVisibility = 'auto';
      drawn.delete(row);
      skipped.add(row);
    }
  };
  const passSoon = (): void => {
    pass ??= setTimeout(() => {
      pass = undefined;
      drawNear();
      skipFar();
    }, PASS_AFTER_MS);
  };

  const drawChanged = (row: HTMLElement | null): void => {
    if (row !== null && skipped.has(row)) {
      draw(row);
    }
    passSoon();
  };
  const content = new MutationObserver((records) => {
    for (const { target, attributeName, addedNodes, removedNodes } of records) {
      for (const row of Array.from(removedNodes).flatMap(rowsIn)) {
        skipped.delete(row);
        drawn.delete(row);
      }
      Array.from(addedNodes).flatMap(rowsIn).forEach(draw);
      const row = rowOf(target);
      if (attributeName !== 'style' || target !== row) {
        drawChanged(row);
      }
    }
  });
  // A picture brings its height with no change to the page's elements.
  const onLoad = ({ target }: Event): void => drawChanged(rowOf(target));
  // Before the frame is painted, so a far jump never shows a blank view.
  const onScroll = (): void => {
    // A canvas zoom wraps some text anew at the same width, and nothing tells of it.
    if (cssZoomOf(scroller) !== zoom) {
      measureAgain();
    } else if (
      Math.abs(scroller.scrollTop - drawnAt) >= scroller.clientHeight
    ) {
      drawNear();
      passSoon();
    }
  };

  const measureAgain = (): void => {
    zoom = cssZoomOf(scroller);
    place ??= holdPlace();
    skipped.forEach(draw);
    place?.release();
    place = null;
    passSoon();
  };
  let width = scroller.clientWidth;
  let settled: ReturnType<typeof setTimeout> | undefined;
  const size = new ResizeObserver(() => {
    passSoon();
    // Zero while the screen is hidden, which changes no row.
    if (scroller.clientWidth !== 0 && scroller.clientWidth !== width) {
      width = scroller.clientWidth;
      place ??= holdPlace();
      clearTimeout(settled);
      settled = setTimeout(measureAgain, WIDTH_SETTLE_MS);
    }
  });

  passSoon();
  content.observe(scroller, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  size.observe(scroller);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  scroller.addEventListener('load', onLoad, true);
  document.fonts?.addEventListener('loadingdone', measureAgain);

  return () => {
    clearTimeout(pass);
    clearTimeout(settled);
    place?.release();
    content.disconnect();
    size.disconnect();
    scroller.removeEventListener('scroll', onScroll);
    scroller.removeEventListener('load', onLoad, true);
    document.fonts?.removeEventListener('loadingdone', measureAgain);
    skipped.forEach(draw);
  };
}
