import { vi } from 'vitest';

import { type HeldWorkService } from '../services/held-work.service';

/** A held-time double that records each catch-up it is asked for. */
export function heldWorkDouble(
  onCatchUp: (runId: string) => void = () => undefined,
) {
  const catchUpRun = vi.fn(async (runId: string) => {
    onCatchUp(runId);
    return new Map();
  });
  return {
    catchUpRun,
    held: { catchUpRun } as unknown as Pick<HeldWorkService, 'catchUpRun'>,
  };
}
