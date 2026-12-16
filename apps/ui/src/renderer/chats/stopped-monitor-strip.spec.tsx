// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonitorEventCard } from './agent-event-card';
import { readMonitorNotice } from './monitor-payload';
import {
  type StoppedMonitors,
  StoppedMonitorsContext,
} from './stopped-monitor-strip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

/** The card of the end row the daemon writes for the user's Stop on `m1`. */
function draw(
  stopped: StoppedMonitors | null,
  end: Record<string, unknown> = { kind: 'stopped', by: 'user' },
): HTMLElement {
  const entry = readMonitorNotice({
    woke: false,
    monitors: [
      {
        id: 'm1',
        description: 'CI on #42',
        event: 'end',
        end,
        lines: ['2 checks pending'],
        omitted: 0,
      },
    ],
  })!.monitors[0]!;
  if (container === null) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  act(() =>
    root!.render(
      <StoppedMonitorsContext.Provider value={stopped}>
        <MonitorEventCard
          entry={entry}
          woke={false}
          agent={null}
          memoryKey="stopped-monitor-test"
        />
      </StoppedMonitorsContext.Provider>,
    ),
  );
  return container;
}

const owed = (telling = false) => [{ id: 'm1', memberId: null, telling }];
const strip = (el: HTMLElement) =>
  el.querySelector('[data-slot="stopped-monitor"]');
const button = (el: HTMLElement) =>
  [...el.querySelectorAll('button')].find(
    (each) => each.textContent === 'Tell the agent now',
  );

describe('a monitor the user stopped', () => {
  it('says who stopped it and offers to tell the agent, until a turn has told it', async () => {
    const tell = vi.fn(async () => undefined);
    const el = draw({ owed: owed(), tell });
    expect(
      el.querySelector('[data-slot="monitor-event-status"]')?.textContent,
    ).toBe('stopped by you');
    expect(strip(el)?.textContent).toContain('The agent was not woken.');

    await act(async () => button(el)!.click());
    expect(tell).toHaveBeenCalledWith('m1');

    draw({ owed: owed(true), tell });
    expect(button(el)).toBeUndefined();
    expect(strip(el)?.textContent).toContain('as soon as it is free');

    draw({ owed: [], tell });
    expect(strip(el)).toBeNull();
    expect(
      el.querySelector('[data-slot="monitor-event-status"]')?.textContent,
    ).toBe('stopped by you');
  });

  it('keeps the button and says why when the agent could not be told', async () => {
    const el = draw({
      owed: owed(),
      tell: () => Promise.reject(new Error('The daemon is not answering.')),
    });
    await act(async () => button(el)!.click());
    expect(strip(el)?.textContent).toContain('The daemon is not answering.');
    expect(button(el)?.disabled).toBe(false);
  });

  it('offers nothing for a stop that was not the user’s, or another monitor’s', () => {
    const tell = async (): Promise<void> => undefined;
    const el = draw({ owed: owed(), tell }, { kind: 'stopped' });
    expect(strip(el)).toBeNull();
    expect(
      el.querySelector('[data-slot="monitor-event-status"]')?.textContent,
    ).toBe('stopped');
    draw({ owed: [{ id: 'm2', memberId: null, telling: false }], tell });
    expect(strip(el)).toBeNull();
  });
});
