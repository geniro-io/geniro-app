// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import {
  MANAGER_NOT_STARTED,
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

  it('reads a finished turn with monitors still running as the chat header does, not Idle', () => {
    expect(managerStatusOf(run({ monitorsOpen: 2 }))).toEqual({
      state: 'waiting',
      kind: 'monitoring',
      text: 'On 2 monitors',
    });
    expect(managerStatusOf(run({ monitorsOpen: 1 })).text).toBe('On a monitor');
  });

  it('reads a finished turn with background commands still running as waiting on them', () => {
    const status = managerStatusOf(run({ shellsOpen: 3 }));

    expect(status.state).toBe('waiting');
    expect(status.kind).toBe('held');
    expect(status.text).toBe('Waiting on 3 commands');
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
  it('reads Working in sky with the stepped spinner while the manager works', () => {
    const chip = draw(managerStatusOf(run({ status: 'running' })));

    expect(chip.dataset.state).toBe('working');
    expect(chip.textContent).toBe('Working');
    expect(chip.className).toContain('bg-info-soft');
    expect(
      chip.querySelector('.spinner-frames')!.getAttribute('class'),
    ).toContain('text-info');
  });

  it('shows a monitor wait with its still glyph and no spinner', () => {
    const chip = draw(managerStatusOf(run({ monitorsOpen: 2 })));

    expect(chip.dataset.state).toBe('waiting');
    expect(chip.dataset.status).toBe('monitoring');
    expect(chip.textContent).toBe('On 2 monitors');
    expect(chip.querySelector('[data-status="monitoring"]')).not.toBeNull();
    expect(chip.querySelector('.spinner-frames')).toBeNull();
  });

  it('reads Idle in the neutral tone, with no glyph, when nothing runs', () => {
    const chip = draw(managerStatusOf(run()));

    expect(chip.dataset.state).toBe('idle');
    expect(chip.textContent).toBe('Idle');
    expect(chip.className).not.toContain('bg-info-soft');
    expect(chip.querySelector('svg, .spinner-frames')).toBeNull();
  });

  it('reads Not started before the manager’s chat exists', () => {
    expect(draw(MANAGER_NOT_STARTED).textContent).toBe('Not started');
  });
});
