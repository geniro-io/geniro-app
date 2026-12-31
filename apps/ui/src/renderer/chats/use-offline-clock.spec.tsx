// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeldSecondContext, useSecondNow } from '../components/use-second-tick';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function Clock({ name }: { name: string }): ReactElement {
  return <span data-clock={name}>{useSecondNow(true)}</span>;
}

const paint = (heldAt: number | null): void => {
  act(() => {
    root.render(
      <>
        <HeldSecondContext.Provider value={heldAt}>
          <Clock name="thread" />
        </HeldSecondContext.Provider>
        <Clock name="elsewhere" />
      </>,
    );
  });
};

const pass = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

const shown = (): number[] =>
  [...container.querySelectorAll('[data-clock]')].map((clock) =>
    Number(clock.textContent),
  );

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

describe('HeldSecondContext', () => {
  it('stands the silent thread’s clocks at its machine’s last word and no other, until it answers', () => {
    paint(null);
    pass(9_000);
    expect(shown()).toEqual([1_009_000, 1_009_000]);

    paint(1_003_400);
    pass(20_000);
    expect(shown()).toEqual([1_003_000, 1_029_000]);

    paint(null);
    expect(shown()).toEqual([1_029_000, 1_029_000]);
  });
});
