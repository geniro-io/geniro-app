import { useEffect, useState } from 'react';

import { whenSeen } from './when-seen';

/**
 * True once the element has scrolled into view, or `near` it ({@link whenSeen}),
 * and at once where the page has no IntersectionObserver. Seen is said of one
 * thing: another `of` in the same element has to come into view itself.
 */
export function useSeen<Node extends Element>(
  watch = true,
  near = false,
  of: string | null = null,
): {
  ref: (node: Node | null) => void;
  seen: boolean;
} {
  const [node, setNode] = useState<Node | null>(null);
  const [unwatched] = useState(typeof IntersectionObserver === 'undefined');
  const [sight, setSight] = useState({ of, seen: false });
  if (sight.of !== of) {
    setSight({ of, seen: false });
  }
  const seen = unwatched || (sight.of === of && sight.seen);
  useEffect(
    () =>
      !watch || seen || node === null
        ? undefined
        : whenSeen(node, near, () => setSight({ of, seen: true })),
    [watch, near, node, seen, of],
  );
  return { ref: setNode, seen };
}
