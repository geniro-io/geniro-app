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
  /** The one window a card's Open chat shows its thread in, taking the next thread in its place; a window popped out from a card's ⋯ menu keeps its own. */
  shared: boolean;
}

interface ThreadWindowsState {
  /** In the order they opened, which is the order they stand in the page, so bringing one to the front never moves it there. */
  windows: readonly ThreadWindowEntry[];
  /** The open windows' threads in z-order: the last one stands in front. */
  stack: readonly string[];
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

/** `start` moved `step` cascade steps along an axis of `room`: forward while that fits, then back from `start`, then round again. */
function cascadeAlong(start: number, room: number, step: number): number {
  const ahead = Math.floor((room - start) / THREAD_WINDOW_CASCADE);
  const behind = Math.floor(start / THREAD_WINDOW_CASCADE);
  const at = step % (ahead + behind + 1);
  return at <= ahead
    ? start + at * THREAD_WINDOW_CASCADE
    : start - (at - ahead) * THREAD_WINDOW_CASCADE;
}

/** Where a thread window opens: the remembered rect, else centred in the area, kept inside the area and moved by its cascade step — down and right while the area has room, up and left from there once it has none. */
export function threadWindowRect(
  bounds: WindowBounds,
  remembered: WindowRect | null,
  cascade: number,
): WindowRect {
  const base = clampWindow(remembered ?? centredRect(bounds), bounds);
  return {
    ...base,
    x: cascadeAlong(base.x, bounds.width - base.width, cascade),
    y: cascadeAlong(base.y, bounds.height - base.height, cascade),
  };
}

function nextCascade(windows: readonly ThreadWindowEntry[]): number {
  return windows.length === 0
    ? 0
    : Math.max(...windows.map((entry) => entry.cascade)) + 1;
}

function raised(stack: readonly string[], runId: string): readonly string[] {
  return stack.at(-1) === runId
    ? stack
    : [...stack.filter((id) => id !== runId), runId];
}

function withWindow(
  current: ThreadWindowsState,
  runId: string,
  shared: boolean,
): ThreadWindowsState {
  return {
    ...current,
    stack: [...current.stack, runId],
    windows: [
      ...current.windows,
      {
        runId,
        cascade: nextCascade(current.windows),
        anchor: current.remembered,
        shared,
      },
    ],
  };
}

export interface ThreadWindows {
  /** The open windows in the order they opened. */
  windows: readonly ThreadWindowEntry[];
  /** The open windows' threads in z-order, the last in front. */
  stack: readonly string[];
  isOpen: (runId: string) => boolean;
  /** Opens the thread's window in front, or brings its open window to the front, keeping it as the thread's own. */
  open: (runId: string) => void;
  /** Shows the thread in the shared window, in front: its own window when it has one, else the shared one, opened when there is none. */
  reuse: (runId: string) => void;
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
    stack: [],
    remembered: readRememberedWindowRect(),
    resetSeq: 0,
  }));

  const isOpen = (runId: string): boolean =>
    state.windows.some((entry) => entry.runId === runId);
  const open = useLatestCallback(
    (runId: string): void =>
      setState((current) =>
        current.windows.some((entry) => entry.runId === runId)
          ? {
              ...current,
              windows: current.windows.map((entry) =>
                entry.runId === runId && entry.shared
                  ? { ...entry, shared: false }
                  : entry,
              ),
              stack: raised(current.stack, runId),
            }
          : withWindow(current, runId, false),
      ),
    [],
  );
  const reuse = useLatestCallback(
    (runId: string): void =>
      setState((current) => {
        if (current.windows.some((entry) => entry.runId === runId)) {
          return { ...current, stack: raised(current.stack, runId) };
        }
        const shared = current.windows.find((entry) => entry.shared);
        if (shared === undefined) {
          return withWindow(current, runId, true);
        }
        return {
          ...current,
          windows: current.windows.map((entry) =>
            entry === shared ? { ...entry, runId } : entry,
          ),
          stack: raised(
            current.stack.filter((id) => id !== shared.runId),
            runId,
          ),
        };
      }),
    [],
  );
  const close = useLatestCallback(
    (runId: string): void =>
      setState((current) =>
        current.windows.some((entry) => entry.runId === runId)
          ? {
              ...current,
              windows: current.windows.filter((entry) => entry.runId !== runId),
              stack: current.stack.filter((id) => id !== runId),
            }
          : current,
      ),
    [],
  );
  const front = useLatestCallback(
    (runId: string): void =>
      setState((current) =>
        current.windows.some((entry) => entry.runId === runId) &&
        current.stack.at(-1) !== runId
          ? { ...current, stack: raised(current.stack, runId) }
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
              stack: current.stack.filter((id) => runIds.has(id)),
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
      ...current,
      windows: current.windows.map((entry) => ({ ...entry, anchor: null })),
      remembered: null,
      resetSeq: current.resetSeq + 1,
    }));
  }, []);

  return {
    windows: state.windows,
    stack: state.stack,
    isOpen,
    open,
    reuse,
    close,
    front,
    keepOnly,
    remembered: state.remembered,
    remember,
    forget,
    resetSeq: state.resetSeq,
  };
}
