import { cssZoomOf } from '../components/ui/css-zoom';
import { TRANSCRIPT_BLOCK, TRANSCRIPT_ROW } from './transcript-row';

/** How far past the view, in views, rows stay drawn; a scroll of one view draws the next ones, so none is met undrawn. */
const DRAWN_VIEWS = 3;
/** The first pass waits out an opening, and changes that come one after another share a pass. */
const PASS_AFTER_MS = 500;
const WIDTH_SETTLE_MS = 150;
/** What goes on by itself off screen: an embedded page, a playing file. */
const LIVE_CONTENT = 'iframe, video, audio';
const PART = `${TRANSCRIPT_ROW}, ${TRANSCRIPT_BLOCK}`;

function partsIn(node: Node): HTMLElement[] {
  if (!(node instanceof HTMLElement)) {
    return [];
  }
  const inside = Array.from(node.querySelectorAll<HTMLElement>(PART));
  return node.matches(PART) ? [node, ...inside] : inside;
}

function partOf(target: EventTarget | null): HTMLElement | null {
  const element = target instanceof Text ? target.parentElement : target;
  return element instanceof Element ? element.closest<HTMLElement>(PART) : null;
}

function partsAround(part: HTMLElement | null): HTMLElement[] {
  return part === null
    ? []
    : [...partsAround(partOf(part.parentElement)), part];
}

export function placedBoxOf(element: HTMLElement): HTMLElement {
  let box = element;
  for (
    let block = element.parentElement?.closest<HTMLElement>(TRANSCRIPT_BLOCK);
    block;
    block = block.parentElement?.closest<HTMLElement>(TRANSCRIPT_BLOCK)
  ) {
    if (block.style.contentVisibility === 'auto') {
      box = block;
    }
  }
  return box;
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
  const drawn = new Set(partsIn(scroller));
  const skipped = new Set<HTMLElement>();
  const letGo = new Map<
    HTMLElement,
    { drawn: HTMLElement[]; skipped: HTMLElement[] }
  >();
  let drawnAt = scroller.scrollTop;
  let zoom = cssZoomOf(scroller);
  let place: ReturnType<typeof holdPlace> = null;
  let pass: ReturnType<typeof setTimeout> | undefined;

  const measure = (parts: Iterable<HTMLElement>) => {
    const view = scroller.getBoundingClientRect();
    const reach = view.height * DRAWN_VIEWS;
    // Hidden behind another page, nothing has a place to measure.
    return view.height === 0
      ? []
      : Array.from(parts, (part) => {
          const { top, bottom, height } = part.getBoundingClientRect();
          return {
            part,
            height,
            far: bottom < view.top - reach || top > view.bottom + reach,
          };
        });
  };

  const letGoOfRowsIn = (block: HTMLElement): void => {
    const inside = partsIn(block).slice(1);
    const held = {
      drawn: inside.filter((part) => drawn.delete(part)),
      skipped: inside.filter((part) => skipped.delete(part)),
    };
    held.skipped.forEach((part) =>
      part.style.removeProperty('content-visibility'),
    );
    letGo.set(block, held);
  };
  const takeRowsBack = (block: HTMLElement): void => {
    const held = letGo.get(block);
    letGo.delete(block);
    held?.drawn
      .filter((part) => block.contains(part))
      .forEach((part) => drawn.add(part));
    held?.skipped
      .filter((part) => block.contains(part))
      .forEach((part) => {
        part.style.contentVisibility = 'auto';
        skipped.add(part);
      });
  };
  const draw = (part: HTMLElement): void => {
    part.style.removeProperty('content-visibility');
    part.style.removeProperty('height');
    part.style.removeProperty('flex-shrink');
    skipped.delete(part);
    drawn.add(part);
    takeRowsBack(part);
  };
  const drawNear = (): void => {
    drawnAt = scroller.scrollTop;
    for (;;) {
      const near = measure(skipped).filter(({ far }) => !far);
      if (near.length === 0) {
        return;
      }
      near.forEach(({ part }) => draw(part));
    }
  };
  const skipFar = (): void => {
    const far = measure(drawn).filter(
      ({ part, height, far }) =>
        far &&
        height > 0 &&
        // A skipped row that holds rows would take their heights with it.
        part.querySelector(
          part.matches(TRANSCRIPT_BLOCK)
            ? LIVE_CONTENT
            : `${TRANSCRIPT_ROW}, ${LIVE_CONTENT}`,
        ) === null,
    );
    const blocks = new Set(
      far
        .map(({ part }) => part)
        .filter((part) => part.matches(TRANSCRIPT_BLOCK)),
    );
    const leaving = far
      .filter(({ part }) => {
        const around =
          part.parentElement?.closest<HTMLElement>(TRANSCRIPT_BLOCK);
        return !around || !blocks.has(around);
      })
      .map(({ part, height }) => {
        // The box is exact, but scaled while the canvas is pinched; the
        // computed height never is, and is rounded: over a thread that drifts.
        const exact = height / cssZoomOf(part);
        const own = Number.parseFloat(getComputedStyle(part).height);
        return { part, height: Math.abs(exact - own) < 0.1 ? exact : own };
      });
    for (const { part, height } of leaving) {
      part.style.height = `${height}px`;
      part.style.flexShrink = '0';
      part.style.contentVisibility = 'auto';
      drawn.delete(part);
      skipped.add(part);
      if (blocks.has(part)) {
        letGoOfRowsIn(part);
      }
    }
  };
  const drawAll = (): void => {
    while (skipped.size > 0) {
      Array.from(skipped).forEach(draw);
    }
  };
  const passSoon = (): void => {
    pass ??= setTimeout(() => {
      pass = undefined;
      drawNear();
      skipFar();
    }, PASS_AFTER_MS);
  };

  const drawChanged = (part: HTMLElement | null): void => {
    for (const each of partsAround(part)) {
      if (skipped.has(each)) {
        draw(each);
      }
    }
    passSoon();
  };
  const content = new MutationObserver((records) => {
    for (const { target, attributeName, addedNodes, removedNodes } of records) {
      for (const part of Array.from(removedNodes).flatMap(partsIn)) {
        skipped.delete(part);
        drawn.delete(part);
        letGo.delete(part);
      }
      Array.from(addedNodes).flatMap(partsIn).forEach(draw);
      const part = partOf(target);
      if (attributeName !== 'style' || target !== part) {
        drawChanged(part);
      }
    }
  });
  // A picture brings its height with no change to the page's elements.
  const onLoad = ({ target }: Event): void => drawChanged(partOf(target));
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
    drawAll();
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
    drawAll();
  };
}
