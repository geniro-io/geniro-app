import { useEffect, useState } from 'react';

import type { SearchModelState } from '../../shared/contracts';
import { describeDaemonError } from '../daemon-api';

/** Megabytes as the copy says them: decimal, as the release page does. */
export function megabytes(bytes: number): number {
  return Math.round(bytes / 1_000_000);
}

/** Whether the switch reads as on: a download, its check, a ready model, or an update in progress. */
export function switchReadsOn(phase: SearchModelState['phase']): boolean {
  return (
    phase === 'downloading' ||
    phase === 'checking' ||
    phase === 'ready' ||
    phase === 'update-available' ||
    phase === 'updating'
  );
}

/** The switch row's line about the model: why it cannot run, or its one-time download while it is not on. */
export function searchModelLine(state: SearchModelState): string | null {
  if (state.phase === 'unsupported') {
    return `Needs macOS 14 or later. This Mac runs macOS ${state.systemVersion ?? ''} — search keeps matching words.`;
  }
  if (switchReadsOn(state.phase)) {
    return null;
  }
  return `A one-time download of the ${megabytes(state.totalBytes)} MB search model from Geniro’s releases. It runs on this Mac.`;
}

export function messageOf(err: unknown): string {
  return describeDaemonError(err);
}

/** The search model's state as main reports it, read once and then followed. */
export function useSearchModelState(): {
  state: SearchModelState | null;
  setState: (next: SearchModelState) => void;
  readError: string | null;
} {
  const [state, setState] = useState<SearchModelState | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    window.geniro.getSearchModelState().then(
      (next) => {
        if (mounted) {
          setState(next);
        }
      },
      (err: unknown) => {
        if (mounted) {
          setReadError(messageOf(err));
        }
      },
    );
    const off = window.geniro.onSearchModelState((next) => {
      if (mounted) {
        setState(next);
      }
    });
    return () => {
      mounted = false;
      off();
    };
  }, []);
  return { state, setState, readError };
}
