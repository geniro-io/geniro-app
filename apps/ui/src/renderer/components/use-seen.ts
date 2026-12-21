import { useEffect, useState } from 'react';

/**
 * Whether the element has been on screen yet: false until it first scrolls
 * into view, then true for good. Where the page has no IntersectionObserver
 * it is true at once.
 */
export function useSeen<Node extends Element>(): {
  ref: (node: Node | null) => void;
  seen: boolean;
} {
  const [node, setNode] = useState<Node | null>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || node === null) {
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, seen]);
  return { ref: setNode, seen };
}
