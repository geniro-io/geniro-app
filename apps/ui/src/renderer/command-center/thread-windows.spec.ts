// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WindowRect } from '../components/floating-window';
import {
  readRememberedWindowRect,
  THREAD_WINDOW_MAX_WIDTH,
  THREAD_WINDOW_RECT_KEY,
  threadWindowRect,
  type ThreadWindows,
  useThreadWindows,
} from './thread-windows';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const RECT: WindowRect = { x: 30, y: 40, width: 500, height: 360 };

let latest: ThreadWindows;
let root: Root;
let container: HTMLDivElement;

function Probe(): null {
  latest = useThreadWindows();
  return null;
}

function mount(): void {
  act(() => {
    root.render(createElement(Probe));
  });
}

function openIds(): string[] {
  return latest.windows.map((entry) => entry.runId);
}

function stack(): readonly string[] {
  return latest.stack;
}

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('threadWindowRect — where a thread window opens', () => {
  it('opens at 88% of the area, centred, on a desktop', () => {
    const rect = threadWindowRect({ width: 1440, height: 900 }, null, 0);
    expect(rect.width).toBeCloseTo(1040);
    expect(rect.height).toBeCloseTo(792);
    expect(rect.x).toBeCloseTo(200);
    expect(rect.y).toBeCloseTo(54);
  });

  it('opens at 88% of a narrow area, with no cap reached', () => {
    const rect = threadWindowRect({ width: 800, height: 600 }, null, 0);
    expect(rect.width).toBeCloseTo(704);
    expect(rect.height).toBeCloseTo(528);
    expect(rect.x).toBeCloseTo(48);
    expect(rect.y).toBeCloseTo(36);
  });

  it('never opens wider than the readable column with its gutters', () => {
    const rect = threadWindowRect({ width: 2560, height: 1440 }, null, 0);
    expect(rect.width).toBe(THREAD_WINDOW_MAX_WIDTH);
    expect(THREAD_WINDOW_MAX_WIDTH).toBe(1040);
  });

  it('steps each window 24px down and to the right of the one before', () => {
    const first = threadWindowRect({ width: 1440, height: 900 }, null, 0);
    const second = threadWindowRect({ width: 1440, height: 900 }, null, 2);
    expect(second.x - first.x).toBeCloseTo(48);
    expect(second.y - first.y).toBeCloseTo(48);
  });

  it('keeps a cascaded window inside a small area, stepping back once the area has no room ahead', () => {
    const second = threadWindowRect({ width: 400, height: 300 }, null, 1);
    const third = threadWindowRect({ width: 400, height: 300 }, null, 2);
    expect(second.x).toBeCloseTo(48);
    expect(third.x).toBeCloseTo(0);
    for (const rect of [second, third]) {
      expect(rect.x + rect.width).toBeLessThanOrEqual(400);
      expect(rect.y + rect.height).toBeLessThanOrEqual(300);
    }
  });

  it('steps up and to the left from a remembered rect in the area’s bottom-right corner, so no two windows share a rect', () => {
    const bounds = { width: 1000, height: 700 };
    const corner = { x: 600, y: 300, width: 400, height: 400 };
    const rects = Array.from({ length: 12 }, (_, step) =>
      threadWindowRect(bounds, corner, step),
    );
    expect(rects[0]).toEqual(corner);
    expect(rects[1]).toEqual({ x: 576, y: 276, width: 400, height: 400 });
    expect(new Set(rects.map((rect) => `${rect.x},${rect.y}`)).size).toBe(
      rects.length,
    );
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(bounds.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.height);
    }
  });

  it('cascades from a remembered rect clamped into the corner of an area it no longer fits', () => {
    const rect = threadWindowRect(
      { width: 1000, height: 700 },
      { x: 900, y: 600, width: 500, height: 400 },
      1,
    );
    expect(rect).toEqual({ x: 476, y: 276, width: 500, height: 400 });
  });

  it('opens at the remembered rect, and keeps it when it fits the area', () => {
    const rect = threadWindowRect({ width: 1000, height: 700 }, RECT, 1);
    expect(rect).toEqual({ x: 54, y: 64, width: 500, height: 360 });
  });

  it('clamps a remembered rect that no longer fits the area', () => {
    const rect = threadWindowRect(
      { width: 1000, height: 700 },
      { x: 900, y: 600, width: 500, height: 400 },
      0,
    );
    expect(rect).toEqual({ x: 500, y: 300, width: 500, height: 400 });
  });
});

describe('useThreadWindows — the open windows and the remembered rect', () => {
  it('opens windows in order, and a window opened again comes to the front without moving in that order', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.open('b'));
    expect(openIds()).toEqual(['a', 'b']);
    expect(stack()).toEqual(['a', 'b']);
    expect(latest.isOpen('a')).toBe(true);

    act(() => latest.open('a'));
    expect(openIds()).toEqual(['a', 'b']);
    expect(stack()).toEqual(['b', 'a']);
  });

  it('brings a window to the front, and leaves the order alone when it is already in front', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.open('b'));
    act(() => latest.front('a'));
    expect(stack()).toEqual(['b', 'a']);
    expect(openIds()).toEqual(['a', 'b']);

    const before = latest.stack;
    act(() => latest.front('a'));
    expect(latest.stack).toBe(before);
  });

  it('closes a window', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.open('b'));
    act(() => latest.close('a'));
    expect(openIds()).toEqual(['b']);
    expect(stack()).toEqual(['b']);
    expect(latest.isOpen('a')).toBe(false);
  });

  it('keeps only the windows whose threads are still listed', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.open('b'));
    act(() => latest.open('c'));
    act(() => latest.keepOnly(new Set(['a', 'c'])));
    expect(openIds()).toEqual(['a', 'c']);
    expect(stack()).toEqual(['a', 'c']);

    const before = latest.windows;
    act(() => latest.keepOnly(new Set(['a', 'c', 'z'])));
    expect(latest.windows).toBe(before);
  });

  it('steps each new window one cascade further than the deepest one open', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.open('b'));
    act(() => latest.close('a'));
    act(() => latest.open('c'));
    expect(latest.windows.map((entry) => [entry.runId, entry.cascade])).toEqual(
      [
        ['b', 1],
        ['c', 2],
      ],
    );
  });

  it('gives a window opened after a remembered rect the rect as its anchor, and leaves earlier windows where they open', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.remember(RECT));
    act(() => latest.open('b'));
    expect(latest.windows.map((entry) => entry.anchor)).toEqual([null, RECT]);
  });

  it('remembers a rect on this device and reads it back when the page mounts', () => {
    mount();
    act(() => latest.remember(RECT));
    expect(latest.remembered).toEqual(RECT);
    expect(JSON.parse(localStorage.getItem(THREAD_WINDOW_RECT_KEY)!)).toEqual(
      RECT,
    );

    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    mount();
    expect(latest.remembered).toEqual(RECT);
  });

  it('keeps the rect for this session when the device refuses to store it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    mount();
    act(() => latest.remember(RECT));
    expect(latest.remembered).toEqual(RECT);
  });

  it('forgets the remembered rect and sends every open window back to its default', () => {
    mount();
    act(() => latest.remember(RECT));
    act(() => latest.open('a'));
    const before = latest.resetSeq;

    act(() => latest.forget());

    expect(latest.remembered).toBeNull();
    expect(localStorage.getItem(THREAD_WINDOW_RECT_KEY)).toBeNull();
    expect(latest.resetSeq).toBe(before + 1);
    expect(latest.windows.map((entry) => entry.anchor)).toEqual([null]);
  });

  it('reads no remembered rect from storage that is not one', () => {
    localStorage.setItem(THREAD_WINDOW_RECT_KEY, 'not json');
    expect(readRememberedWindowRect()).toBeNull();

    localStorage.setItem(THREAD_WINDOW_RECT_KEY, JSON.stringify({ x: 1 }));
    mount();
    expect(latest.remembered).toBeNull();
  });
});

describe('useThreadWindows — the shared window that Open chat reuses', () => {
  it('opens the shared window for a thread with no window, in front', () => {
    mount();
    act(() => latest.reuse('a'));
    expect(openIds()).toEqual(['a']);
    expect(latest.windows.map((entry) => entry.shared)).toEqual([true]);
    expect(stack()).toEqual(['a']);
  });

  it('shows another thread in the shared window, keeping its cascade and anchor, and the thread it leaves stands out of the stack', () => {
    mount();
    act(() => latest.remember(RECT));
    act(() => latest.reuse('a'));
    act(() => latest.open('b'));
    act(() => latest.reuse('c'));
    expect(openIds()).toEqual(['c', 'b']);
    expect(
      latest.windows.map((entry) => [
        entry.cascade,
        entry.anchor,
        entry.shared,
      ]),
    ).toEqual([
      [0, RECT, true],
      [1, RECT, false],
    ]);
    expect(stack()).toEqual(['b', 'c']);
  });

  it('raises a thread that already has a window, opening none', () => {
    mount();
    act(() => latest.open('a'));
    act(() => latest.open('b'));
    act(() => latest.reuse('a'));
    expect(openIds()).toEqual(['a', 'b']);
    expect(stack()).toEqual(['b', 'a']);
    expect(latest.windows.map((entry) => entry.shared)).toEqual([false, false]);
  });

  it('makes the shared window’s thread its own when opened, so the next reuse opens a new shared window', () => {
    mount();
    act(() => latest.reuse('a'));
    act(() => latest.open('a'));
    expect(latest.windows.map((entry) => entry.shared)).toEqual([false]);

    act(() => latest.reuse('b'));
    expect(latest.windows.map((entry) => [entry.runId, entry.shared])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(stack()).toEqual(['a', 'b']);
  });
});
