// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openTurnWorkedMs } from '../chats/turn-duration';
import { useSecondClock, useSecondNow } from './use-second-tick';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const START = Date.parse('2026-12-14T10:00:00.400Z');

const roots: { root: Root; host: HTMLElement }[] = [];

function mount(node: React.ReactNode): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push({ root, host });
  act(() => root.render(node));
  return host;
}

function rerender(host: HTMLElement, node: React.ReactNode): void {
  const entry = roots.find((each) => each.host === host);
  act(() => entry?.root.render(node));
}

function passMs(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function seconds(since: number, now: number): string {
  return `${Math.max(0, Math.floor((now - since) / 1_000))}s`;
}

function Counter({
  since,
  active = true,
  tick = 0,
}: {
  since: number;
  active?: boolean;
  tick?: number;
}): React.JSX.Element {
  const text = useSecondClock(active, (now) => seconds(since, now));
  return (
    <span data-tick={tick} data-slot="counter">
      {text}
    </span>
  );
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
  setVisibility('visible');
  vi.useRealTimers();
});

describe('the shared second clock', () => {
  it('changes every counter on the same whole second, whatever second it started on', () => {
    const first = mount(<Counter since={START} />);
    const second = mount(<Counter since={START + 500} />);
    expect([first.textContent, second.textContent]).toEqual(['0s', '0s']);

    passMs(600);
    expect([first.textContent, second.textContent]).toEqual(['0s', '0s']);

    passMs(1_000);
    expect([first.textContent, second.textContent]).toEqual(['1s', '1s']);

    passMs(999);
    expect([first.textContent, second.textContent]).toEqual(['1s', '1s']);

    passMs(1);
    expect([first.textContent, second.textContent]).toEqual(['2s', '2s']);
  });

  it('does not move a digit for a render between two ticks', () => {
    const since = START + 300;
    const host = mount(<Counter since={since} />);
    passMs(4_000 + 100 - 400);
    expect(Date.now() % 1_000).toBe(100);
    expect(host.textContent).toBe('3s');

    vi.setSystemTime(Math.floor(Date.now() / 1_000) * 1_000 + 800);
    rerender(host, <Counter since={since} tick={1} />);
    expect(host.textContent).toBe('3s');
  });

  it('counts the seconds of a late tick and keeps its next tick on the whole second', () => {
    const host = mount(<Counter since={Math.floor(START / 1_000) * 1_000} />);
    vi.setSystemTime(START + 1_500);
    passMs(600);
    expect(host.textContent).toBe('2s');

    const changes: number[] = [];
    let last = host.textContent;
    for (let step = 0; step < 4_000; step += 1) {
      passMs(1);
      if (host.textContent !== last) {
        last = host.textContent;
        changes.push(Date.now() % 1_000);
      }
    }
    expect(changes).toEqual([0, 0, 0, 0]);
  });

  it('arms one timer for any number of counters and none once they are gone', () => {
    for (let index = 0; index < 40; index += 1) {
      mount(<Counter since={START - index * 137} />);
    }
    expect(vi.getTimerCount()).toBe(1);

    for (const { root, host } of roots.splice(0)) {
      act(() => root.unmount());
      host.remove();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('arms nothing for a counter that is not running', () => {
    const host = mount(<Counter since={START - 5_000} active={false} />);
    expect(vi.getTimerCount()).toBe(0);
    passMs(3_000);
    expect(host.textContent).toBe('4s');
  });

  it('holds no timer while the window is hidden and shows the right time, once, when it is shown again', () => {
    const host = mount(<Counter since={START} />);
    expect(vi.getTimerCount()).toBe(1);

    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);

    vi.setSystemTime(START + 125_000);
    expect(host.textContent).toBe('0s');

    setVisibility('visible');
    expect(host.textContent).toBe('124s');
    expect(vi.getTimerCount()).toBe(1);

    passMs(1_000);
    expect(host.textContent).toBe('125s');
  });

  it('arms nothing when it is mounted while the window is hidden', () => {
    setVisibility('hidden');
    mount(<Counter since={START} />);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('adds exactly two seconds a tick for an agent with two turns open', () => {
    const whole = Math.floor(START / 1_000) * 1_000 + 1_000;
    vi.setSystemTime(whole);
    const turns = [
      { agentKey: 'a', startedAt: whole, parkedMs: 0, openSince: [] },
      { agentKey: 'a', startedAt: whole, parkedMs: 0, openSince: [] },
    ];
    function Worked(): React.JSX.Element {
      const now = useSecondNow(true);
      return <span>{openTurnWorkedMs(turns, now) / 1_000}</span>;
    }
    const host = mount(<Worked />);
    const shown: (string | null)[] = [host.textContent];
    for (let tick = 0; tick < 3; tick += 1) {
      passMs(1_000);
      shown.push(host.textContent);
    }
    expect(shown).toEqual(['0', '2', '4', '6']);
  });
});
