import { useState } from 'react';

import { useSecondNow } from '../components/use-second-tick';

interface Seen {
  runId: string | null;
  settled: boolean;
  /** The shared second this client saw the run settle in; null for one it opened settled. */
  at: number | null;
}

/**
 * The last second a team's clock may count to while the daemon's reading of the
 * stretch that just ended is on its way: when this client saw `runId` settle.
 * Null while it runs, and for a run opened already settled, whose reading may
 * hold a stretch a dead daemon never closed.
 */
export function useSettleSeenAt(
  runId: string | null,
  settled: boolean,
): number | null {
  const now = useSecondNow(false);
  const [seen, setSeen] = useState<Seen>({ runId, settled, at: null });
  if (seen.runId === runId && seen.settled === settled) {
    return seen.at;
  }
  const at = seen.runId === runId && settled ? now : null;
  setSeen({ runId, settled, at });
  return at;
}
