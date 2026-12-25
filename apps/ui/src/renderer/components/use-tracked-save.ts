import { useRef } from 'react';

import { createLiveValue, type LiveValue, useOwnLiveValue } from './live-value';
import type { SaveStateKind } from './save-state';
import { useLatestCallback } from './use-latest-callback';

export interface TrackedSaveFacts {
  /** `null` until the first write of this visit. */
  kind: SaveStateKind | null;
  message: string | null;
  /** Why the latest write failed, in words for the save state; `null` when unknown. */
  reason: string | null;
  retry: (() => void) | null;
  /** What the refused writes carry, which Retry would send again. */
  refusedKeys: readonly string[];
}

/** One write on its way: tells the tracker how it ended. */
export interface SaveAttempt {
  landed: () => void;
  /** False when a newer write replaced this one: its refusal then says nothing. */
  refused: (message: string) => boolean;
}

export interface TrackedSave {
  facts: LiveValue<TrackedSaveFacts>;
  /**
   * Starts a write of `keys`. It replaces whole every earlier write that
   * carries one of them, so a retry never sends half of an older choice. A
   * refused write stays, for Retry to run its `again`, until replaced.
   */
  begin: (keys: readonly string[], again: () => void) => SaveAttempt;
  /**
   * Runs a write of `keys` and reports it in `facts`. A refused write is
   * retried by `again` when the caller passed one — the caller's own action
   * with the same new value, so a screen rolled back on refusal re-applies its
   * change — and by `write` itself otherwise.
   */
  track: (
    keys: readonly string[],
    write: () => Promise<unknown>,
    again?: () => void,
  ) => Promise<void>;
}

interface Write {
  keys: readonly string[];
  again: () => void;
  refusal: string | null;
}

const NO_FACTS: TrackedSaveFacts = {
  kind: null,
  message: null,
  reason: null,
  retry: null,
  refusedKeys: [],
};

/** Writes and what they report, for a page whose state must outlive one visit to it. */
export interface TrackedSaveStore {
  facts: LiveValue<TrackedSaveFacts>;
  writes: React.RefObject<Write[]>;
}

export function createTrackedSaveStore(): TrackedSaveStore {
  return { facts: createLiveValue(NO_FACTS), writes: { current: [] } };
}

/**
 * A page's one save state over writes that may overlap: Saved only once no
 * write is out and none is left refused.
 */
export function useTrackedSave({
  reasonOf,
  onResolved,
  store,
}: {
  reasonOf?: (message: string) => string | null;
  /** A refusal stopped mattering: what it carried is being written again. */
  onResolved?: (message: string) => void;
  /** Kept by the caller; without it the state lives as long as this component. */
  store?: TrackedSaveStore;
} = {}): TrackedSave {
  const ownFacts = useOwnLiveValue<TrackedSaveFacts>(NO_FACTS);
  const ownWrites = useRef<Write[]>([]);
  const facts = store?.facts ?? ownFacts;
  const writes = store?.writes ?? ownWrites;
  const publish = useLatestCallback((): void => {
    const refused = writes.current.filter((write) => write.refusal !== null);
    const message = refused.at(-1)?.refusal ?? null;
    facts.set({
      kind:
        message !== null
          ? 'error'
          : writes.current.length > 0
            ? 'saving'
            : 'saved',
      message,
      reason: message === null ? null : (reasonOf?.(message) ?? null),
      refusedKeys: refused.flatMap((write) => write.keys),
      retry:
        message === null
          ? null
          : () => {
              for (const write of refused) {
                write.again();
              }
            },
    });
  }, []);
  const begin = useLatestCallback<TrackedSave['begin']>((keys, again) => {
    const replaces = (write: Write): boolean =>
      write.keys.some((key) => keys.includes(key));
    const gone = writes.current.filter(replaces);
    const mine: Write = { keys, again, refusal: null };
    writes.current = [
      ...writes.current.filter((write) => !replaces(write)),
      mine,
    ];
    publish();
    for (const { refusal } of gone) {
      if (
        refusal !== null &&
        !writes.current.some((write) => write.refusal === refusal)
      ) {
        onResolved?.(refusal);
      }
    }
    return {
      landed: () => {
        writes.current = writes.current.filter((write) => write !== mine);
        publish();
      },
      refused: (message) => {
        if (!writes.current.includes(mine)) {
          return false;
        }
        mine.refusal = message;
        publish();
        return true;
      },
    };
  }, []);
  const track = useLatestCallback(
    async (
      keys: readonly string[],
      write: () => Promise<unknown>,
      again?: () => void,
    ): Promise<void> => {
      const attempt = begin(keys, () =>
        again === undefined
          ? void track(keys, write).catch(() => undefined)
          : again(),
      );
      try {
        await write();
        attempt.landed();
      } catch (err) {
        attempt.refused(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [],
  );
  return { facts, begin, track };
}
