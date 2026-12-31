import { describe, expect, it } from 'vitest';

import { type MachineState, machineWire } from './machine-state';

const state = (isGone: boolean): MachineState => ({
  machine: { id: 'dev', name: 'Dev server', geniroId: 'g' },
  wire: {
    title: 'Renamed there',
    status: 'running',
    awaiting: 'approval',
    holdingFor: 2,
    activity: 'Reading',
    shellsOpen: 1,
  },
  heardAt: new Date(0).toISOString(),
  gone: isGone,
  source: null,
  brought: null,
  unattended: [],
  loweredFlag: null,
  ended: null,
  held: null,
  tables: {},
});
const own = {
  title: 'Old name',
  status: 'cancelled',
  awaiting: null,
  holdingFor: 0,
  activity: null,
  shellsOpen: 0,
};

describe('the row of a copied chat', () => {
  it('says nothing is live in a chat deleted on its machine, whatever that machine said last', () => {
    expect(machineWire(own, state(true))).toMatchObject({
      ...own,
      title: 'Renamed there',
    });
  });

  it('is the word of a machine that still has the chat', () => {
    expect(machineWire(own, state(false))).toMatchObject(state(false).wire);
  });
});
