import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { type LiveValue, useOwnLiveValue } from './live-value';
import { useLatestCallback } from './use-latest-callback';

/**
 * The fields of one autosaved document whose typed text is still their own:
 * the owner commits all of it before it writes or replaces the document.
 */
export interface PendingTexts {
  /** Registers a field's commit; answers its removal. */
  add: (commit: () => void) => () => void;
  /** Commits every field's typed text into the owner, without drawing it. */
  commitNow: () => void;
  /**
   * {@link commitNow}, drawn at once, so the owner's next render-fed read sees
   * the document whole. Never call it during a render or an effect: wait a
   * microtask first.
   */
  commitAll: () => void;
  /**
   * A field was typed in: the document's one pause starts over, so moving to
   * another field never commits or writes in the middle of typing.
   */
  typed: () => void;
}

/**
 * The registry an owner hands its fields: once no field has been typed in for
 * `pauseMs`, every field commits and `paused` runs. `paused` may change
 * between renders.
 */
export function usePendingTexts(
  paused: () => void,
  pauseMs: number,
): PendingTexts {
  const onPause = useLatestCallback(paused, []);
  const pause = useRef(pauseMs);
  pause.current = pauseMs;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [registry] = useState<PendingTexts>(() => {
    const commits = new Set<() => void>();
    const stop = (): void => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
    const commitNow = (): void => {
      stop();
      for (const commit of [...commits]) {
        commit();
      }
    };
    const commitAll = (): void => {
      flushSync(commitNow);
    };
    return {
      add: (commit) => {
        commits.add(commit);
        return () => {
          commits.delete(commit);
        };
      },
      commitNow,
      commitAll,
      typed: () => {
        stop();
        timer.current = setTimeout(() => {
          timer.current = null;
          commitAll();
          onPause();
        }, pause.current);
      },
    };
  });
  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    },
    [],
  );
  return registry;
}

/**
 * A field's text kept in the field while it is typed, so only the field
 * redraws: it reaches `commit` once the user pauses — across the whole of
 * `pending`'s document, or for `pauseMs` in this field when there is none —
 * when the field leaves, and whenever `pending`'s owner commits every field. A
 * `value` that changes to anything but the last commit replaces what is typed.
 */
export function useCommittedText(
  value: string,
  commit: (text: string) => void,
  { pauseMs, pending }: { pauseMs: number; pending: PendingTexts | null },
): { text: LiveValue<string>; typed: () => void; commit: () => void } {
  const text = useOwnLiveValue(value);
  const committed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommit = useLatestCallback(commit, []);

  const flush = useLatestCallback((): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const typed = text.get();
    if (typed !== committed.current) {
      committed.current = typed;
      onCommit(typed);
    }
  }, []);

  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      text.set(value);
    }
  }, [value, text]);

  useEffect(() => pending?.add(flush), [pending, flush]);
  useEffect(() => () => flush(), [flush]);

  const typed = useLatestCallback((): void => {
    if (pending !== null) {
      pending.typed();
      return;
    }
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      flushSync(flush);
    }, pauseMs);
  }, []);

  return { text, typed, commit: flush };
}
