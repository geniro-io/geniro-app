// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLiveValue, type LiveValue } from '../components/live-value';
import {
  CLOCK_TICK_MS,
  CLOCK_WAITS_FOR_TYPING_MS,
  useMinuteClock,
} from './use-minute-clock';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let renders = 0;

function Probe({
  active,
  typing,
}: {
  active: boolean;
  typing: LiveValue<string>;
}): null {
  renders += 1;
  useMinuteClock(active, typing);
  return null;
}

async function paint(
  active: boolean,
  typing: LiveValue<string>,
): Promise<void> {
  await act(async () => {
    root.render(<Probe active={active} typing={typing} />);
  });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  renders = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

describe('useMinuteClock', () => {
  it('redraws its caller once a minute while active', async () => {
    await paint(true, createLiveValue(''));
    const before = renders;

    advance(CLOCK_TICK_MS - 1);
    expect(renders).toBe(before);
    advance(1);
    expect(renders).toBe(before + 1);
    advance(CLOCK_TICK_MS);
    expect(renders).toBe(before + 2);
  });

  it('holds a minute that falls while the user types, and redraws once typing has paused', async () => {
    const typing = createLiveValue('');
    await paint(true, typing);
    const before = renders;

    advance(CLOCK_TICK_MS - 1_000);
    typing.set('r');
    advance(1_000);
    typing.set('re');
    advance(CLOCK_WAITS_FOR_TYPING_MS - 1);
    expect(renders).toBe(before);

    advance(1);
    expect(renders).toBe(before + 1);
  });

  it('never ticks while inactive', async () => {
    await paint(false, createLiveValue(''));
    const before = renders;

    advance(CLOCK_TICK_MS * 3);
    expect(renders).toBe(before);
  });
});
