import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

/** Whether `text`, drawn on one line in the element of `ref`, is cut there now; never while no element holds it. */
export function useTextCut(text: string): {
  ref: RefObject<HTMLSpanElement | null>;
  cut: boolean;
} {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const span = ref.current;
    if (span === null || typeof ResizeObserver === 'undefined') {
      setCut(false);
      return;
    }
    const measure = (): void => {
      setCut(span.scrollWidth > span.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(span);
    return () => observer.disconnect();
  }, [text]);
  return { ref, cut };
}
