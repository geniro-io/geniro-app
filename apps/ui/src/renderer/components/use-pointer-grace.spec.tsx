// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  POINTER_GRACE_MS,
  type PointerGrace,
  type RowHoverGrace,
  usePointerGrace,
  useRowHoverGrace,
} from './use-pointer-grace';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let panel: HTMLDivElement;
let inPanel: HTMLSpanElement;
let trigger: HTMLButtonElement;
let grace: PointerGrace;
let rows: RowHoverGrace;

function Probe(): null {
  grace = usePointerGrace();
  rows = useRowHoverGrace();
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  panel = document.createElement('div');
  panel.getBoundingClientRect = () =>
    ({
      left: 100,
      right: 300,
      top: 50,
      bottom: 250,
      width: 200,
      height: 200,
    }) as DOMRect;
  inPanel = document.createElement('span');
  panel.appendChild(inPanel);
  trigger = document.createElement('button');
  document.body.append(panel, trigger);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<Probe />);
  });
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  panel.remove();
  trigger.remove();
  root = null;
  container = null;
  vi.useRealTimers();
});

const leave = (
  target: EventTarget,
  x: number,
  y: number,
): { clientX: number; clientY: number; target: EventTarget } => ({
  clientX: x,
  clientY: y,
  target,
});

const moveTo = (x: number, y: number): void => {
  document.dispatchEvent(
    new MouseEvent('mousemove', { clientX: x, clientY: y }),
  );
};

describe('usePointerGrace', () => {
  it('holds while the pointer heads for the panel, and lapses once the time is up', () => {
    const onLapse = vi.fn();
    grace.start(leave(trigger, 90, 20), panel, onLapse);

    moveTo(150, 40);
    vi.advanceTimersByTime(POINTER_GRACE_MS - 1);
    expect(onLapse).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onLapse).toHaveBeenCalledTimes(1);
  });

  it('lapses at once when the pointer strays from the way to the panel', () => {
    const onLapse = vi.fn();
    grace.start(leave(trigger, 90, 20), panel, onLapse);

    moveTo(20, 20);

    expect(onLapse).toHaveBeenCalledTimes(1);
  });

  it('ends without lapsing once the pointer reaches the panel', () => {
    const onLapse = vi.fn();
    grace.start(leave(trigger, 90, 20), panel, onLapse);

    moveTo(150, 60);
    vi.advanceTimersByTime(POINTER_GRACE_MS * 2);
    moveTo(20, 20);

    expect(onLapse).not.toHaveBeenCalled();
  });

  it('leaves no timer and no listener behind on unmount', () => {
    const onLapse = vi.fn();
    grace.start(leave(trigger, 90, 20), panel, onLapse);

    act(() => {
      root!.unmount();
    });
    root = null;
    moveTo(20, 20);

    expect(vi.getTimerCount()).toBe(0);
    expect(onLapse).not.toHaveBeenCalled();
  });
});

describe('useRowHoverGrace — a row carried from under a resting mouse', () => {
  const at = { x: 90, y: 20 };
  const move = (target: EventTarget, x: number, y: number): void => {
    target.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }),
    );
  };
  const rest = (): void => move(trigger, at.x, at.y);
  const leaveOpenRow = (onLapse: () => void, x = at.x): void =>
    rows.leaveRow(
      leave(trigger, x, at.y),
      trigger,
      'open',
      'open',
      panel,
      onLapse,
    );

  beforeEach(() => {
    document.dispatchEvent(new WheelEvent('wheel'));
  });

  it('keeps the open level until the mouse moves, then lets it lapse outside', () => {
    const onLapse = vi.fn();
    rest();
    leaveOpenRow(onLapse);

    vi.advanceTimersByTime(POINTER_GRACE_MS * 2);
    expect(onLapse).not.toHaveBeenCalled();

    move(document, 20, 20);
    vi.advanceTimersByTime(POINTER_GRACE_MS);
    expect(onLapse).toHaveBeenCalledTimes(1);
  });

  it('keeps the level when the first move lands in it', () => {
    const onLapse = vi.fn();
    rest();
    leaveOpenRow(onLapse);

    move(inPanel, 150, 60);
    vi.advanceTimersByTime(POINTER_GRACE_MS * 2);
    move(document, 20, 20);

    expect(onLapse).not.toHaveBeenCalled();
  });

  it('holds another row brought under the mouse until the mouse moves on it', () => {
    const other = document.createElement('button');
    document.body.appendChild(other);
    const activate = vi.fn();
    rest();

    rows.enterRow(at, other, 'other', 'open', activate);
    expect(activate).not.toHaveBeenCalled();

    move(other, 91, 20);
    expect(activate).toHaveBeenCalledTimes(1);
    other.remove();
  });

  it('takes a row a wheel brought under the mouse at once', () => {
    const activate = vi.fn();
    rest();
    document.dispatchEvent(new WheelEvent('wheel'));

    rows.enterRow(at, trigger, 'other', 'open', activate);

    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('starts the grace at once when the mouse itself left', () => {
    const onLapse = vi.fn();
    rest();
    leaveOpenRow(onLapse, at.x + 1);

    vi.advanceTimersByTime(POINTER_GRACE_MS);
    expect(onLapse).toHaveBeenCalledTimes(1);
  });
});
