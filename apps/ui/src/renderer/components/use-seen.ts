import { useEffect, useState } from 'react';

/** How far past what is on screen counts as near it: one height of the box that scrolls. */
const NEAR_MARGIN = '100% 0px';

/**
 * True once the element has scrolled into view, or `near` it, and at once where
 * the page has no IntersectionObserver. An element that is folded away, hidden
 * or cut off by a box around it is not seen.
 */
export function useSeen<Node extends Element>(
  watch = true,
  near = false,
): {
  ref: (node: Node | null) => void;
  seen: boolean;
} {
  const [node, setNode] = useState<Node | null>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!watch || seen || node === null) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      // `rootMargin` alone stops at the edge of the box that scrolls.
      near ? { rootMargin: NEAR_MARGIN, scrollMargin: NEAR_MARGIN } : undefined,
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [watch, near, node, seen]);
  return { ref: setNode, seen };
}
