import { useRef } from 'react';

import { type LiveValue, useOwnLiveValue } from './live-value';
import type { SaveStateKind } from './save-state';
import { useLatestCallback } from './use-latest-callback';

export interface TrackedSaveFacts {
  /** `null` until the first write of this visit. */
  kind: SaveStateKind | null;
  message: string | null;
  /** Why the latest write failed, in words for the save state; `null` when unknown. */
  reason: string | null;
  retry: (() => void) | null;
}

export interface TrackedSave {
  facts: LiveValue<TrackedSaveFacts>;
  /**
   * Runs a write and reports it in `facts`. A refused write is retried by
   * `again` when the caller passed one — the caller's own action with the same
   * new value, so a screen rolled back on refusal re-applies its change — and
   * by `write` itself otherwise.
   */
  track: (write: () => Promise<unknown>, again?: () => void) => Promise<void>;
  /** The outcome of a write that runs elsewhere, with what Retry runs when it failed. */
  report: (kind: 'saving' | 'saved' | 'error', retry?: () => void) => void;
}

const NO_FACTS: TrackedSaveFacts = {
  kind: null,
  message: null,
  reason: null,
  retry: null,
};

/**
 * A page's one save state: the latest write decides it, and a failed write
 * keeps what Retry runs — its `again`, or else the write itself.
 */
export function useTrackedSave(
  reasonOf?: (message: string) => string | null,
): TrackedSave {
  const facts = useOwnLiveValue<TrackedSaveFacts>(NO_FACTS);
  const latest = useRef(0);
  const report = useLatestCallback<TrackedSave['report']>((kind, retry) => {
    facts.set({ kind, message: null, reason: null, retry: retry ?? null });
  }, []);
  const track = useLatestCallback(
    async (
      write: () => Promise<unknown>,
      again?: () => void,
    ): Promise<void> => {
      const ticket = ++latest.current;
      facts.set((held) => ({
        ...held,
        kind: 'saving',
        message: null,
        reason: null,
      }));
      try {
        await write();
        if (ticket === latest.current) {
          facts.set((held) => ({ ...held, kind: 'saved', retry: null }));
        }
      } catch (err) {
        if (ticket === latest.current) {
          const message = err instanceof Error ? err.message : String(err);
          facts.set((held) => ({
            ...held,
            kind: 'error',
            message,
            reason: reasonOf?.(message) ?? null,
            retry: again ?? (() => void track(write).catch(() => undefined)),
          }));
        }
        throw err;
      }
    },
    [],
  );
  return { facts, track, report };
}
