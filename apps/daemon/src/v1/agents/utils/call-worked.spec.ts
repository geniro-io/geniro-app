import { describe, expect, it } from 'vitest';

import { callWorkedMsByStart } from './call-worked';

function start(seq: number, callId: string) {
  return { seq, kind: 'call_started', payload: JSON.stringify({ callId }) };
}

function usage(seq: number, callId: string, durationMs: number | null) {
  return {
    seq,
    kind: 'turn_complete',
    payload: JSON.stringify({
      callId,
      usage: durationMs === null ? null : { durationMs },
    }),
  };
}

describe('callWorkedMsByStart', () => {
  it("drops a turn's card hold from the call's worked time", () => {
    const worked = callWorkedMsByStart(
      [start(1, 'call-1')],
      [usage(3, 'call-1', 10_000)],
      new Map(),
      10,
      new Map([[3, { heldMs: 4_000 }]]),
    );

    expect(worked.get(1)).toBe(6_000);
  });

  it('counts the CLI duration whole when no card held the turn', () => {
    const worked = callWorkedMsByStart(
      [start(1, 'call-1')],
      [usage(3, 'call-1', 10_000)],
      new Map(),
      10,
    );

    expect(worked.get(1)).toBe(10_000);
  });

  it('takes a hold only from the turn it belongs to', () => {
    const worked = callWorkedMsByStart(
      [start(1, 'call-1')],
      [usage(3, 'call-1', 10_000), usage(5, 'call-1', 6_000)],
      new Map(),
      10,
      new Map([[3, { heldMs: 4_000 }]]),
    );

    expect(worked.get(1)).toBe(12_000);
  });

  it('keeps the call at zero, never negative, when its holds exceed its CLI time', () => {
    const worked = callWorkedMsByStart(
      [start(1, 'call-1')],
      [usage(3, 'call-1', 1_000)],
      new Map(),
      10,
      new Map([[3, { heldMs: 4_000 }]]),
    );

    expect(worked.get(1)).toBe(0);
  });

  it('leaves a turn the CLI did not time at its wall time, whatever the hold', () => {
    const worked = callWorkedMsByStart(
      [start(1, 'call-1')],
      [usage(3, 'call-1', null)],
      new Map([[3, 2_000]]),
      10,
      new Map([[3, { heldMs: 4_000 }]]),
    );

    expect(worked.get(1)).toBe(2_000);
  });
});
