import { useRef } from 'react';

import {
  CLI_KINDS,
  type CliDetection,
  type CliKind,
} from '../../shared/contracts';
import { type LiveValue, useOwnLiveValue } from './live-value';
import { useLatestCallback } from './use-latest-callback';

export type BinaryPaths = Partial<Record<CliKind, string>>;

export interface BinaryPathsControl {
  /** What each field reads: the text being typed, else the saved path, else the detected one. */
  shown: LiveValue<BinaryPaths>;
  /** The paths settings hold: the only ones that are the user's choice. */
  load: (saved: BinaryPaths) => void;
  /** Shows a found program's path in a field that is empty; it is never saved. */
  showDetected: (clis: readonly CliDetection[]) => void;
  edit: (kind: CliKind, path: string) => void;
  /** Saves a finished edit: `none` when there was none, `same` when it leaves the saved path as it is; rejects when refused. */
  commit: (kind: CliKind) => Promise<'none' | 'same' | 'saved'>;
}

/**
 * The agents' binary-path fields of Settings and onboarding. Saving a path
 * restarts the daemon, so only a path the user typed or picked is saved, and
 * only once they finish it.
 */
export function useBinaryPaths(
  save: (paths: BinaryPaths) => Promise<unknown>,
): BinaryPathsControl {
  const shown = useOwnLiveValue<BinaryPaths>({});
  const saved = useRef<BinaryPaths | null>(null);
  const detected = useRef<BinaryPaths>({});
  const edits = useRef<BinaryPaths>({});
  const pending = useRef<Promise<unknown>>(Promise.resolve());

  const show = (): void => {
    const next: BinaryPaths = {};
    for (const kind of CLI_KINDS) {
      const path =
        edits.current[kind] ?? saved.current?.[kind] ?? detected.current[kind];
      if (path !== undefined) {
        next[kind] = path;
      }
    }
    shown.set(next);
  };

  const settle = async (kind: CliKind): Promise<'none' | 'same' | 'saved'> => {
    const typed = edits.current[kind];
    const before = saved.current;
    if (typed === undefined || before === null) {
      return 'none';
    }
    const path = typed.trim();
    const next = { ...before };
    if (
      path === '' ||
      (before[kind] === undefined && path === detected.current[kind])
    ) {
      delete next[kind];
    } else {
      next[kind] = path;
    }
    const changed = next[kind] !== before[kind];
    if (changed) {
      if (path !== '' && !path.startsWith('/')) {
        throw new Error('Enter the full path to the program, starting with /.');
      }
      await save(next);
      if (path === '' && detected.current[kind] === before[kind]) {
        delete detected.current[kind];
      }
      saved.current = next;
    }
    if (edits.current[kind] === typed) {
      delete edits.current[kind];
    }
    show();
    return changed ? 'saved' : 'same';
  };

  return {
    shown,
    load: useLatestCallback((paths: BinaryPaths): void => {
      saved.current = { ...paths };
      show();
    }, []),
    showDetected: useLatestCallback((clis: readonly CliDetection[]): void => {
      for (const { kind, found, path } of clis) {
        if (found && path && !detected.current[kind]) {
          detected.current[kind] = path;
        }
      }
      show();
    }, []),
    edit: useLatestCallback((kind: CliKind, path: string): void => {
      edits.current[kind] = path;
      show();
    }, []),
    commit: useLatestCallback(
      (kind: CliKind): Promise<'none' | 'same' | 'saved'> => {
        const run = pending.current.then(() => settle(kind));
        pending.current = run.catch(() => undefined);
        return run;
      },
      [],
    ),
  };
}
