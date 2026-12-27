import { useEffect, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

/** Runs `onHome` once for each press of the phone's tab already on show, counted by `signal`. */
export function useHomeSignal(signal: number, onHome: () => void): void {
  const seen = useRef(signal);
  const home = useLatestCallback(() => onHome(), [onHome]);
  useEffect(() => {
    if (signal === seen.current) {
      return;
    }
    seen.current = signal;
    home();
  }, [signal, home]);
}
