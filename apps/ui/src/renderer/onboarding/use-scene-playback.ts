import { useEffect, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { usePrefersReducedMotion } from '../components/use-prefers-reduced-motion';

/**
 * Steps a scene through its cues once: `frame` counts the cues reached, from
 * 0 to `cues.length`. `replay` starts it over. Under reduced motion the
 * scene stands at its last frame at once, and nothing ever loops.
 *
 * `cues` are milliseconds from the start and must be a stable array (a
 * module constant): a new array restarts the scene.
 */
export function useScenePlayback(cues: readonly number[]): {
  frame: number;
  replay: () => void;
} {
  const reduced = usePrefersReducedMotion();
  const [run, setRun] = useState(0);
  const [frame, setFrame] = useState(reduced ? cues.length : 0);
  useEffect(() => {
    if (reduced) {
      setFrame(cues.length);
      return;
    }
    setFrame(0);
    const timers = cues.map((at, index) =>
      window.setTimeout(() => setFrame(index + 1), at),
    );
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [cues, reduced, run]);
  const replay = useLatestCallback(() => setRun((prev) => prev + 1), []);
  return { frame, replay };
}
