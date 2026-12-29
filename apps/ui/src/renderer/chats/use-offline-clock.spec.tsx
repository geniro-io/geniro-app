// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSecondNow } from '../components/use-second-tick';
import { useHeldClock } from './use-offline-clock';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function Clock({ held }: { held: boolean }): ReactElement {
  useHeldClock(held);
  return <span>{useSecondNow(true)}</span>;
}

const paint = (held: boolean): void => {
  act(() => {
    root.render(<Clock held={held} />);
  });
};

const pass = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

const shown = (): number => Number(container.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  vi.useRealTimers();
});

describe('useHeldClock', () => {
  it('stops counting while the machine is silent and shows the real time once it answers', () => {
    paint(false);
    pass(3_000);
    expect(shown()).toBe(1_003_000);

    paint(true);
    pass(20_000);
    expect(shown()).toBe(1_003_000);

    paint(false);
    expect(shown()).toBe(1_023_000);
  });
});
