import { useState } from 'react';

import {
  NearDuplicateError,
  similarEntriesMessage,
  vouchedAfterRefusal,
} from './use-memory-editor';

/**
 * The handles a form's near-duplicate refusals named, vouched past on its next
 * press until the form's text or target changes.
 */
export function useVouch(setError: (error: string | null) => void): {
  body: { notDuplicateOf?: string[] };
  drop: () => void;
  settled: () => void;
  refused: (err: unknown, action: string) => void;
} {
  const [vouched, setVouched] = useState<string[]>([]);
  return {
    body: vouched.length > 0 ? { notDuplicateOf: vouched } : {},
    drop: () => {
      if (vouched.length > 0) {
        setVouched([]);
        setError(null);
      }
    },
    settled: () => setVouched([]),
    refused: (err, action) => {
      if (err instanceof NearDuplicateError) {
        setVouched(vouchedAfterRefusal(vouched, err.handles));
        setError(similarEntriesMessage(err.handles, action));
      } else {
        setVouched([]);
        setError(err instanceof Error ? err.message : String(err));
      }
    },
  };
}
