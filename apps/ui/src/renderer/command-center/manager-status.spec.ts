import { describe, expect, it } from 'vitest';

import { type ManagerRunReading, managerStatusOf } from './manager-status';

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
      kind: 'running',
      text: 'Working',
    });
  });

  it('reads a card waiting on the user as the header says it', () => {
    expect(
      managerStatusOf(run({ awaiting: 'approval', monitorsOpen: 1 })),
    ).toEqual({ kind: 'needs-input', text: 'Needs your approval' });
  });

  it('goes back to Idle once nothing runs: finished, stopped, failed or its monitor stopped', () => {
    for (const row of [
      run(),
      run({ status: 'cancelled', monitorsOpen: 1 }),
      run({ status: 'failed' }),
      run({ monitorsStopped: 1 }),
    ]) {
      expect(managerStatusOf(row)).toEqual({ kind: null, text: 'Idle' });
    }
  });
});
