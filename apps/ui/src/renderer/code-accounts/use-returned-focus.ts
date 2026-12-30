import { type RefObject, useEffect, useRef } from 'react';

/** Gives the keyboard back to `target` once what replaced it is gone and nothing else took the focus. */
export function useReturnedFocus(
  replaced: boolean,
  target: RefObject<HTMLElement | null>,
): void {
  const was = useRef(replaced);
  useEffect(() => {
    if (was.current && !replaced && document.activeElement === document.body) {
      target.current?.focus({ preventScroll: true });
    }
    was.current = replaced;
  }, [replaced, target]);
}
