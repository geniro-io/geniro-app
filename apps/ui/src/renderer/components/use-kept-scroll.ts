import { useLayoutEffect, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

/** Where a list stood, held above the page that draws it. */
export interface KeptScroll {
  /** What the list showed there: another selection starts at its top. */
  of: string;
  top: number;
}

/**
 * Brings a list back to where it stood when its page is drawn afresh. `ready`
 * once its rows are drawn and in sight: until then there is nothing to scroll.
 */
export function useKeptScroll(
  kept: React.RefObject<KeptScroll>,
  of: string,
  ready: boolean,
): {
  ref: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!ready || ref.current === null) {
      return;
    }
    if (kept.current.of !== of) {
      kept.current = { of, top: 0 };
    }
    ref.current.scrollTop = kept.current.top;
  }, [kept, of, ready]);
  return {
    ref,
    onScroll: useLatestCallback((): void => {
      if (ready && ref.current !== null) {
        kept.current = { of, top: ref.current.scrollTop };
      }
    }, [kept, of, ready]),
  };
}
