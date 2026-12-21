import { useEffect, useState } from 'react';

/** True once the element has scrolled into view, and at once where the page has no IntersectionObserver. */
export function useSeen<Node extends Element>(
  watch = true,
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
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [watch, node, seen]);
  return { ref: setNode, seen };
}
