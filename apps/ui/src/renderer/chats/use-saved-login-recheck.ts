import { useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { readableDaemonError } from '../daemon-api';

/**
 * The Re-check press of an account whose saved login macOS withholds: which
 * account is being asked about, and why the last press changed nothing.
 */
export function useSavedLoginRecheck(): {
  checking: string | null;
  failed: { key: string; reason: string } | null;
  /** `ask` answers whether macOS still refuses. */
  recheck: (key: string, ask: () => Promise<boolean>) => Promise<void>;
} {
  const [checking, setChecking] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ key: string; reason: string } | null>(
    null,
  );
  const recheck = useLatestCallback(
    async (key: string, ask: () => Promise<boolean>): Promise<void> => {
      setChecking(key);
      setFailed(null);
      try {
        if (await ask()) {
          setFailed({ key, reason: 'macOS still refuses it.' });
        }
      } catch (err) {
        setFailed({ key, reason: readableDaemonError(String(err)) });
      } finally {
        setChecking(null);
      }
    },
    [],
  );
  return { checking, failed, recheck };
}
