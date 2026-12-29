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

function Clock({ since }: { since: string | null }): ReactElement {
  useHeldClock(since);
  return <span>{useSecondNow(true)}</span>;
}

const paint = (since: string | null): void => {
  act(() => {
    root.render(<Clock since={since} />);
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
  it('shows the time the machine was last heard while it is silent, and the real time once it answers', () => {
    paint(null);
    pass(9_000);
    expect(shown()).toBe(1_009_000);

    paint(new Date(1_003_400).toISOString());
    pass(20_000);
    expect(shown()).toBe(1_003_000);

    paint(null);
    expect(shown()).toBe(1_029_000);
  });
});
