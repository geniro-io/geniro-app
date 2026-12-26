// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { threadStatusChipVariants } from '../components/thread-labels';
import {
  type ManagerRunReading,
  ManagerStateChip,
  type ManagerStatus,
  managerStatusOf,
} from './manager-state-chip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function draw(status: ManagerStatus): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<ManagerStateChip status={status} />);
  });
  return container.querySelector<HTMLElement>('[data-slot="manager-state"]')!;
}

function run(over: Partial<ManagerRunReading> = {}): ManagerRunReading {
  return {
    status: 'completed',
    awaiting: null,
    holdingFor: 0,
    shellsOpen: 0,
    subagentsOut: 0,
    monitorsOpen: 0,
    callsWaiting: null,
    monitorsStopped: 0,
    outcome: null,
    holdingUnit: null,
    activity: null,
    ...over,
  };
}

describe('managerStatusOf', () => {
  it('reads a manager with a turn running as Working', () => {
    expect(managerStatusOf(run({ status: 'running' }))).toEqual({
      state: 'working',
      kind: 'running',
      text: 'Working',
    });
  });

  it('reads a card waiting on the user as the header says it', () => {
    expect(
      managerStatusOf(run({ awaiting: 'approval', monitorsOpen: 1 })),
    ).toEqual({
      state: 'waiting',
      kind: 'needs-input',
      text: 'Needs your approval',
    });
  });

  it('goes back to Idle once nothing runs: finished, stopped, failed or its monitor stopped', () => {
    for (const row of [
      run(),
      run({ status: 'cancelled', monitorsOpen: 1 }),
      run({ status: 'failed' }),
      run({ monitorsStopped: 1 }),
    ]) {
      expect(managerStatusOf(row)).toEqual({
        state: 'idle',
        kind: null,
        text: 'Idle',
      });
    }
  });
});

describe('ManagerStateChip', () => {
  it.each([
    ['works', run({ status: 'running' })],
    ['waits on a monitor', run({ monitorsOpen: 1 })],
    ['waits on a command', run({ shellsOpen: 1 })],
  ])('stands on the ground a thread’s card does while it %s', (_name, row) => {
    const ground = threadStatusChipVariants({ attention: 'working' })
      .split(' ')
      .find((name) => name.startsWith('bg-'))!;
    expect(draw(managerStatusOf(row)).className.split(' ')).toContain(ground);
  });

  it('reads Working in sky with the stepped spinner while the manager works', () => {
    const chip = draw(managerStatusOf(run({ status: 'running' })));

    expect(chip.dataset.state).toBe('working');
    expect(chip.textContent).toBe('Working');
    expect(chip.className).toContain('bg-info-soft');
    expect(
      chip.querySelector('.spinner-frames')!.getAttribute('class'),
    ).toContain('text-info');
  });
});
