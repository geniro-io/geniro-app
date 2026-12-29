import { useEffect } from 'react';

import { useLatestCallback } from './components/use-latest-callback';

/**
 * Runs `keep` as the page may go for good without unmounting anything: a
 * reload, a quit, and a phone's tab put in the background, which iOS discards
 * without another word.
 */
export function usePageLeaving(keep: () => void): void {
  const latest = useLatestCallback(keep, []);
  useEffect(() => {
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') {
        latest();
      }
    };
    window.addEventListener('pagehide', latest);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', latest);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [latest]);
}
