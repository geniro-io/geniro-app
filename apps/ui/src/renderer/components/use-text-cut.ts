import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

/**
 * Whether `text`, drawn in the element of `ref`, is cut there now: past its
 * one line (`x`), or past the lines a clamp leaves it (`y`). Never while no
 * element holds it.
 */
export function useTextCut(
  text: string,
  axis: 'x' | 'y' = 'x',
): {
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
      setCut(
        axis === 'x'
          ? span.scrollWidth > span.clientWidth
          : span.scrollHeight > span.clientHeight + 1,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(span);
    return () => observer.disconnect();
  }, [text, axis]);
  return { ref, cut };
}
