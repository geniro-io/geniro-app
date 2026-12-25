import { useEffect, useRef } from 'react';

import { type LiveValue, useOwnLiveValue } from '../components/live-value';
import { useLatestCallback } from '../components/use-latest-callback';
import type { DaemonClient } from '../daemon-client';

/**
 * Debounced autosave for the team builder and a project's overlay, and the
 * save state their header reports. There is no Save button: an edit persists
 * on its own once the user pauses, so leaving the page can never discard work.
 *
 * Change detection is snapshot-based (team-doc's `teamSnapshot`): the document
 * as it stands (`current`) against the one the owner last recorded as on disk
 * (`markSaved`, after a load or a write it accepted). Every edit restarts the debounce, whether it reached the
 * owner's render (`snapshot`) or only its store (`changes`). Edits landing
 * DURING a write are not lost: once the write lands the document is compared
 * again and the debounce re-armed.
 *
 * The saved snapshot and the save state live outside React state, so a write
 * redraws only what draws {@link UseAutosaveResult.status}.
 */

/**
 * What the save state reports. `failed` also surfaces via the error line.
 * `paused` is DERIVED rather than set: the editor holds edits and autosave is
 * not allowed to write them right now (the builder chat's agent is editing the
 * same file) — which read as "Up to date" while it lasted, over edits that were
 * then lost.
 */
export type AutosaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'paused';

/** Long enough that typing a role prompt is one write, short enough that a
 *  drag settles before the user reaches for the Library button. */
export const AUTOSAVE_DELAY_MS = 700;

export interface UseAutosaveOptions {
  /** False when there is nothing to write to yet (no library slug), or while
   *  a destructive op (delete) is in flight — a stray write would resurrect
   *  the file the user just deleted. */
  enabled: boolean;
  /** The document as the owner last drew it, serialized exactly as a write
   *  would store it; a change restarts the debounce. */
  snapshot: string;
  /** The document as it stands this instant, for an owner whose edits reach
   *  its store before they are drawn; `snapshot` when absent. */
  current?: () => string;
  /** Subscribes to edits that reach the owner's store without a render. */
  changes?: (listener: () => void) => () => void;
  /** Persists the document. Resolves false when the write failed (the caller
   *  owns surfacing the error text). */
  save: () => Promise<boolean>;
  /** A failed write stopped mattering: what it carried is on disk, or the
   *  edit was undone. The owner drops the error text it showed for it. */
  onFailureCleared?: () => void;
  delayMs?: number;
  client?: Pick<DaemonClient, 'onReconnect'> | null;
}

export interface UseAutosaveResult {
  /** The save state, for the one line that draws it. */
  status: LiveValue<AutosaveState>;
  /**
   * Write pending edits NOW (leaving the builder) and answer whether the
   * document is on disk once it settles. A write already in flight is WAITED
   * FOR, and the document written again if it moved on since — returning while
   * an older write is still out would let a leave clear edits nothing had
   * written. `false` means they are NOT saved: the write failed, or autosave
   * is paused over a dirty document.
   */
  flush: () => Promise<boolean>;
  /** Resolves once no write is in flight. */
  settled: () => Promise<void>;
  /** The snapshot last loaded or written; null until a document is open. */
  saved: () => string | null;
  /** Whether the document as it stands differs from what was last loaded or written. */
  unsaved: () => boolean;
  /**
   * Records what is on disk now: a load, a re-read, or a write made outside
   * autosave. A failed write no longer reads "not saved" once the document on
   * screen is the one recorded.
   */
  markSaved: (snapshot: string | null) => void;
}

/** One write's outcome, keyed by the snapshot it carried. */
interface WriteResult {
  snapshot: string;
  ok: boolean;
}

export function useAutosave({
  enabled,
  snapshot,
  current,
  changes,
  save,
  onFailureCleared,
  delayMs = AUTOSAVE_DELAY_MS,
  client = null,
}: UseAutosaveOptions): UseAutosaveResult {
  const status = useOwnLiveValue<AutosaveState>('idle');
  const phase = useRef<Exclude<AutosaveState, 'paused'>>('idle');
  const savedRef = useRef<string | null>(null);
  // The ONE write in flight, shared by both entry points (the debounce timer
  // and an explicit flush) so they never overlap — and awaitable: `flush` has
  // to wait for it rather than skip.
  const inFlight = useRef<Promise<WriteResult> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Counts the times the daemon was reached anew, by a reconnect or a new client. */
  const connection = useRef(0);
  // Read AFTER an await and from timers, when the values a render closed over
  // may be stale.
  const latest = useRef({
    enabled,
    snapshot,
    current,
    save,
    onFailureCleared,
    delayMs,
  });
  latest.current = {
    enabled,
    snapshot,
    current,
    save,
    onFailureCleared,
    delayMs,
  };

  const now = (): string =>
    latest.current.current?.() ?? latest.current.snapshot;
  const dirty = useLatestCallback(
    (): boolean => savedRef.current !== null && now() !== savedRef.current,
    [],
  );

  const publish = useLatestCallback((): void => {
    if (phase.current === 'failed' && inFlight.current === null && !dirty()) {
      phase.current = 'idle';
      latest.current.onFailureCleared?.();
    }
    status.set(
      !latest.current.enabled && dirty() && phase.current !== 'saving'
        ? 'paused'
        : phase.current,
    );
  }, []);

  const stop = useLatestCallback((): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const write = useLatestCallback(
    async (target: string): Promise<WriteResult> => {
      stop();
      const sentOver = connection.current;
      const job = (async (): Promise<WriteResult> => {
        phase.current = 'saving';
        publish();
        let ok: boolean;
        try {
          ok = await latest.current.save();
        } catch {
          // `save` owns error reporting; this only keeps the indicator from
          // claiming "Saved" when the write never landed.
          ok = false;
        }
        phase.current = ok ? 'saved' : 'failed';
        return { snapshot: target, ok };
      })();
      inFlight.current = job;
      let landed: WriteResult | null = null;
      try {
        landed = await job;
        return landed;
      } finally {
        if (inFlight.current === job) {
          inFlight.current = null;
        }
        publish();
        if (landed?.ok === true || connection.current !== sentOver) {
          arm();
        }
      }
    },
    [],
  );

  const arm = useLatestCallback((): void => {
    stop();
    if (!latest.current.enabled || !dirty() || inFlight.current !== null) {
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      if (inFlight.current === null && latest.current.enabled && dirty()) {
        void write(now());
      }
    }, latest.current.delayMs);
  }, []);

  useEffect(() => {
    arm();
    publish();
  }, [enabled, snapshot, delayMs, arm, publish]);

  useEffect(() => {
    if (changes === undefined) {
      return undefined;
    }
    return changes(() => {
      arm();
      publish();
    });
  }, [changes, arm, publish]);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    if (client === null) {
      return undefined;
    }
    const reached = (): void => {
      connection.current += 1;
      if (phase.current === 'failed') {
        arm();
      }
    };
    reached();
    return client.onReconnect(reached);
  }, [client, arm]);

  const flush = useLatestCallback(async (): Promise<boolean> => {
    let written: string | null = null;
    for (;;) {
      const pending = inFlight.current;
      if (pending !== null) {
        const landed = await pending;
        if (landed.ok) {
          written = landed.snapshot;
        }
        continue;
      }
      const target = now();
      const baseline = written ?? savedRef.current;
      if (baseline === null || baseline === target) {
        return true;
      }
      if (!latest.current.enabled) {
        return false;
      }
      const landed = await write(target);
      if (!landed.ok) {
        return false;
      }
      written = now() === savedRef.current ? savedRef.current : landed.snapshot;
    }
  }, [write]);

  const settled = useLatestCallback(async (): Promise<void> => {
    while (inFlight.current !== null) {
      await inFlight.current;
    }
  }, []);

  const saved = useLatestCallback((): string | null => savedRef.current, []);

  const markSaved = useLatestCallback((next: string | null): void => {
    savedRef.current = next;
    arm();
    publish();
  }, []);

  return { status, flush, settled, saved, unsaved: dirty, markSaved };
}
