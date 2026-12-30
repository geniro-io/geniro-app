// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WHOLE_SECOND } from '../__tests__/whole-second';
import { StandingFacts } from './agent-standing-mark';
import { ThinkingRow, WorkingRow } from './live-row';
import { StalledCallStrip } from './stalled-call-strip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

Element.prototype.scrollTo = vi.fn();

const realMatchMedia = window.matchMedia;

let root: Root;
let container: HTMLDivElement;
let base = 0;

/** The counters one team thread shows at once, each started at its own moment. */
function Screen({ tick }: { tick: number }): React.JSX.Element {
  const now = base;
  return (
    <div data-tick={tick}>
      <div data-counter="thinking">
        <ThinkingRow since={now - 3_700} tokens={tick} />
      </div>
      <div data-counter="working">
        <WorkingRow since={now - 9_250} />
      </div>
      <div data-counter="standing">
        <StandingFacts
          standing={{
            status: 'running',
            words: 'Waiting',
            waiting: true,
            what: null,
            since: now - 1_100,
          }}
        />
      </div>
      <div data-counter="stalled">
        <StalledCallStrip
          callId="c1"
          calleeMemberId={null}
          callee="Builder"
          caller={null}
          stall={{
            since: new Date(now - 6_600).toISOString(),
            doing: 'running pnpm test',
          }}
        />
      </div>
    </div>
  );
}

const COUNTERS = ['thinking', 'working', 'standing', 'stalled'] as const;

function secondsOf(name: (typeof COUNTERS)[number]): number {
  const text =
    container.querySelector(`[data-counter="${name}"]`)?.textContent ?? '';
  const match = /(?:(\d+)m )?(\d+)s/.exec(text);
  return match === null ? NaN : Number(match[1] ?? 0) * 60 + Number(match[2]);
}

function readAll(): Record<(typeof COUNTERS)[number], number> {
  return {
    thinking: secondsOf('thinking'),
    working: secondsOf('working'),
    standing: secondsOf('standing'),
    stalled: secondsOf('stalled'),
  };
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
  window.matchMedia = (query: string) =>
    ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
  vi.useFakeTimers({ now: WHOLE_SECOND + 400 });
  base = Date.now();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Screen tick={0} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setVisibility('visible');
  window.matchMedia = realMatchMedia;
  vi.useRealTimers();
});

describe('the seconds counters of a team thread', () => {
  it('count one digit at a time, every one on a whole second of the wall clock, however often the screen draws', () => {
    const seen: { at: number; counter: string; seconds: number }[] = [];
    let last = readAll();
    for (let step = 0; step < 240; step += 1) {
      act(() => {
        vi.advanceTimersByTime(50);
      });
      act(() => root.render(<Screen tick={step + 1} />));
      const now = readAll();
      for (const name of COUNTERS) {
        if (now[name] !== last[name]) {
          seen.push({
            at: Date.now() % 1_000,
            counter: name,
            seconds: now[name] - last[name],
          });
        }
      }
      last = now;
    }

    expect(seen.length).toBeGreaterThanOrEqual(COUNTERS.length * 11);
    expect(seen.filter((change) => change.seconds !== 1)).toEqual([]);
    expect(seen.filter((change) => change.at !== 0)).toEqual([]);
  });

  it('share one timer, so a screen of counters does not own an interval each', () => {
    expect(vi.getTimerCount()).toBe(1);
  });

  it('hold no timer while the window is hidden and are right when it is shown again', () => {
    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);

    const before = readAll();
    vi.setSystemTime(Date.now() + 61_000);
    setVisibility('visible');
    act(() => root.render(<Screen tick={1} />));

    const after = readAll();
    expect(after.working).toBeGreaterThanOrEqual(before.working + 60);
    expect(after.working).toBeLessThanOrEqual(before.working + 62);
    expect(vi.getTimerCount()).toBe(1);
  });
});
