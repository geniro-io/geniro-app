/** How far past what is on screen counts as near it: one height of the box that scrolls. */
const NEAR_MARGIN = '100% 0px';

/** More than an edge: a box folded to no height still touches what it hides. */
const ANY_PART = 0.000001;

/**
 * The outermost box that scrolls `node` up and down, or null for the page
 * itself. What stands around a `position: fixed` box does not scroll it.
 */
function scrollerOf(node: Element): Element | null {
  let scroller: Element | null = null;
  for (
    let box = node.parentElement;
    box !== null && box !== document.body;
    box = box.parentElement
  ) {
    const { overflowY, position } = getComputedStyle(box);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      scroller = box;
    }
    if (position === 'fixed') {
      break;
    }
  }
  return scroller;
}

/**
 * Calls `onSeen` once `node` has scrolled into view, or `near` it; the answer
 * stops the watch. One that is folded away, hidden or cut off by a box around
 * it is not seen.
 */
export function whenSeen(
  node: Element,
  near: boolean,
  onSeen: () => void,
): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        onSeen();
      }
    },
    // Measured from the scroller: the boxes around it cut off all that is past
    // its edge, so a margin of the page's own reaches nothing there.
    near
      ? {
          root: scrollerOf(node),
          rootMargin: NEAR_MARGIN,
          threshold: ANY_PART,
        }
      : undefined,
  );
  observer.observe(node);
  return () => observer.disconnect();
}
