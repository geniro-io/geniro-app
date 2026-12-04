import { useState } from 'react';

import { CHAT_COLUMN_PX } from '../chats/chat-column';
import {
  clampWindow,
  type WindowBounds,
  type WindowRect,
} from '../components/floating-window';
import { useLatestCallback } from '../components/use-latest-callback';
import { hasFiniteNumbers } from './run-records';

export const THREAD_WINDOW_RECT_KEY = 'commandCenter.threadWindowRect';

/** The chat column with a gutter on each side: a thread window never grows wider. */
export const THREAD_WINDOW_MAX_WIDTH = CHAT_COLUMN_PX + 80;

/** The share of the graph area a thread window first opens at, in each direction. */
export const THREAD_WINDOW_SHARE = 0.88;

/** How far, in pixels, each thread window opens down and to the right of the one before. */
export const THREAD_WINDOW_CASCADE = 24;

export interface ThreadWindowEntry {
  runId: string;
  /** The step of the cascade this window opened at. */
  cascade: number;
  /** The rect remembered when this window opened; null once Reset size forgets it. */
  anchor: WindowRect | null;
}

interface ThreadWindowsState {
  /** In z-order: the last one stands in front. */
  windows: readonly ThreadWindowEntry[];
  remembered: WindowRect | null;
  /** Bumped by every forget, so an open window puts itself back at its default. */
  resetSeq: number;
}

function isWindowRect(value: unknown): value is WindowRect {
  return hasFiniteNumbers(value, ['x', 'y', 'width', 'height']);
}

/** The thread windows' rect this device remembers; null when none or unreadable. */
export function readRememberedWindowRect(): WindowRect | null {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(THREAD_WINDOW_RECT_KEY) ?? 'null',
    );
    return isWindowRect(stored) ? stored : null;
  } catch {
    return null;
  }
}

function centredRect(bounds: WindowBounds): WindowRect {
  const width = Math.min(
    bounds.width * THREAD_WINDOW_SHARE,
    THREAD_WINDOW_MAX_WIDTH,
  );
  const height = bounds.height * THREAD_WINDOW_SHARE;
  return {
    x: (bounds.width - width) / 2,
    y: (bounds.height - height) / 2,
    width,
    height,
  };
}

/** Where a thread window opens: the remembered rect, else centred in the area, moved down and right by its cascade step, and kept inside the area. */
export function threadWindowRect(
  bounds: WindowBounds,
  remembered: WindowRect | null,
  cascade: number,
): WindowRect {
  const base = remembered ?? centredRect(bounds);
  return clampWindow(
    {
      x: base.x + cascade * THREAD_WINDOW_CASCADE,
      y: base.y + cascade * THREAD_WINDOW_CASCADE,
      width: base.width,
      height: base.height,
    },
    bounds,
  );
}

function nextCascade(windows: readonly ThreadWindowEntry[]): number {
  return windows.length === 0
    ? 0
    : Math.max(...windows.map((entry) => entry.cascade)) + 1;
}

function raised(
  windows: readonly ThreadWindowEntry[],
  runId: string,
): readonly ThreadWindowEntry[] {
  const kept = windows.find((entry) => entry.runId === runId);
  return kept === undefined
    ? windows
    : [...windows.filter((entry) => entry !== kept), kept];
}

export interface ThreadWindows {
  /** The open windows in z-order, the last in front. */
  windows: readonly ThreadWindowEntry[];
  isOpen: (runId: string) => boolean;
  /** Opens the thread's window in front, or brings its open window to the front. */
  open: (runId: string) => void;
  close: (runId: string) => void;
  front: (runId: string) => void;
  /** Close every window whose thread is not in `runIds`. */
  keepOnly: (runIds: ReadonlySet<string>) => void;
  /** The rect the user last moved or resized a window to, on this device. */
  remembered: WindowRect | null;
  remember: (rect: WindowRect) => void;
  /** Forget the remembered rect and put every open window back at its default. */
  forget: () => void;
  resetSeq: number;
}

/** The thread windows open over the command center's page, and the one rect remembered for them all. */
export function useThreadWindows(): ThreadWindows {
  const [state, setState] = useState<ThreadWindowsState>(() => ({
    windows: [],
    remembered: readRememberedWindowRect(),
    resetSeq: 0,
  }));

  const isOpen = (runId: string): boolean =>
    state.windows.some((entry) => entry.runId === runId);
  const open = useLatestCallback(
    (runId: string): void =>
      setState((current) =>
        current.windows.some((entry) => entry.runId === runId)
          ? { ...current, windows: raised(current.windows, runId) }
          : {
              ...current,
              windows: [
                ...current.windows,
                {
                  runId,
                  cascade: nextCascade(current.windows),
                  anchor: current.remembered,
                },
              ],
            },
      ),
    [],
  );
  const close = useLatestCallback(
    (runId: string): void =>
      setState((current) =>
        current.windows.some((entry) => entry.runId === runId)
          ? {
              ...current,
              windows: current.windows.filter((entry) => entry.runId !== runId),
            }
          : current,
      ),
    [],
  );
  const front = useLatestCallback(
    (runId: string): void =>
      setState((current) =>
        current.windows.some((entry) => entry.runId === runId) &&
        current.windows.at(-1)?.runId !== runId
          ? { ...current, windows: raised(current.windows, runId) }
          : current,
      ),
    [],
  );
  const keepOnly = useLatestCallback(
    (runIds: ReadonlySet<string>): void =>
      setState((current) =>
        current.windows.every((entry) => runIds.has(entry.runId))
          ? current
          : {
              ...current,
              windows: current.windows.filter((entry) =>
                runIds.has(entry.runId),
              ),
            },
      ),
    [],
  );
  const remember = useLatestCallback((rect: WindowRect): void => {
    try {
      localStorage.setItem(THREAD_WINDOW_RECT_KEY, JSON.stringify(rect));
    } catch {
      // The rect still holds for this session when the device refuses storage.
    }
    setState((current) => ({ ...current, remembered: rect }));
  }, []);
  const forget = useLatestCallback((): void => {
    localStorage.removeItem(THREAD_WINDOW_RECT_KEY);
    setState((current) => ({
      windows: current.windows.map((entry) => ({ ...entry, anchor: null })),
      remembered: null,
      resetSeq: current.resetSeq + 1,
    }));
  }, []);

  return {
    windows: state.windows,
    isOpen,
    open,
    close,
    front,
    keepOnly,
    remembered: state.remembered,
    remember,
    forget,
    resetSeq: state.resetSeq,
  };
}
