import { describe, expect, it } from 'vitest';

import type { RunStatusEvent } from '../daemon-client';
import { runStatusRowFields } from './run-status-row';

const announce = (patch: Partial<RunStatusEvent> = {}): RunStatusEvent => ({
  runId: 'run-1',
  status: null,
  ...patch,
});

describe('runStatusRowFields', () => {
  it('asserts nothing for an announce that carries none of its fields', () => {
    expect(runStatusRowFields(announce())).toEqual({});
  });

  it('keeps the row status on a null status, and sets it otherwise', () => {
    expect(runStatusRowFields(announce({ status: null }))).not.toHaveProperty(
      'status',
    );
    expect(runStatusRowFields(announce({ status: 'completed' }))).toEqual({
      status: 'completed',
      holdingFor: 0,
      holdingUnit: null,
    });
  });

  it('clears awaiting on null, and leaves it alone when absent', () => {
    expect(runStatusRowFields(announce())).not.toHaveProperty('awaiting');
    expect(runStatusRowFields(announce({ awaiting: null }))).toEqual({
      awaiting: null,
    });
  });

  it('writes a zero holding count, which says the hold is over', () => {
    expect(runStatusRowFields(announce({ holdingFor: 0 }))).toEqual({
      holdingFor: 0,
      holdingUnit: null,
    });
  });

  it('writes no hold for a running announce that names no count', () => {
    expect(runStatusRowFields(announce({ status: 'running' }))).toEqual({
      status: 'running',
    });
  });

  it('writes the count and the unit a hold names', () => {
    expect(
      runStatusRowFields(announce({ holdingFor: 1, holdingUnit: 'subagent' })),
    ).toEqual({ holdingFor: 1, holdingUnit: 'subagent' });
  });

  it('writes both clocks from the one timestamp', () => {
    expect(
      runStatusRowFields(announce({ at: '2026-10-09T10:00:00.000Z' })),
    ).toEqual({
      updatedAt: '2026-10-09T10:00:00.000Z',
      lastActivityAt: '2026-10-09T10:00:00.000Z',
    });
  });

  it('moves only the activity clock to a written row’s time, and never back', () => {
    const later = '2026-10-09T10:00:05.000Z';
    const earlier = '2026-10-09T10:00:01.000Z';
    expect(runStatusRowFields(announce({ activityAt: later }))).toEqual({
      lastActivityAt: later,
    });
    expect(
      runStatusRowFields(announce({ activityAt: later }), {
        lastActivityAt: earlier,
      }),
    ).toEqual({ lastActivityAt: later });
    expect(
      runStatusRowFields(announce({ activityAt: earlier }), {
        lastActivityAt: later,
      }),
    ).toEqual({});
  });

  it('moves the place in a list to a later bump only, and never for plain activity', () => {
    const later = '2026-10-09T10:00:05.000Z';
    const earlier = '2026-10-09T10:00:01.000Z';
    expect(
      runStatusRowFields(announce({ bumpedAt: later }), {
        lastActivityAt: null,
        bumpedAt: earlier,
      }),
    ).toEqual({ bumpedAt: later });
    expect(
      runStatusRowFields(announce({ bumpedAt: earlier }), {
        lastActivityAt: null,
        bumpedAt: later,
      }),
    ).toEqual({});
    expect(
      runStatusRowFields(announce({ activityAt: later }), {
        lastActivityAt: null,
        bumpedAt: earlier,
      }),
    ).not.toHaveProperty('bumpedAt');
  });

  it('writes an empty task list, and leaves the list alone when absent', () => {
    expect(runStatusRowFields(announce({ taskList: [] }))).toEqual({
      taskList: [],
    });
    expect(runStatusRowFields(announce())).not.toHaveProperty('taskList');
  });

  it('writes the stage progress whole, and leaves it alone when absent', () => {
    const stages = {
      rev: 1,
      current: 'build',
      position: { index: 1, total: 2 },
      stages: [],
    };
    expect(runStatusRowFields(announce({ stages }))).toEqual({ stages });
    expect(runStatusRowFields(announce())).not.toHaveProperty('stages');
  });

  it('writes the goals whole and the outcome, a null included, and leaves both alone when absent', () => {
    const goals = [
      {
        id: 'g1',
        text: 'ship',
        source: 'user' as const,
        status: 'open' as const,
        evidence: null,
        memberId: null,
        createdAt: '2026-11-01T00:00:00.000Z',
        closedAt: null,
      },
    ];
    expect(runStatusRowFields(announce({ goals, outcome: null }))).toEqual({
      goals,
      outcome: null,
    });
    expect(runStatusRowFields(announce())).not.toHaveProperty('goals');
    expect(runStatusRowFields(announce())).not.toHaveProperty('outcome');
  });

  it('raises the flag an announce carries, lowers it on null and leaves it when absent', () => {
    const flag = {
      message: 'Approve the plan page',
      seq: 12,
      at: '2026-12-11T10:00:00.000Z',
      memberId: null,
    };
    expect(runStatusRowFields(announce({ flag }))).toEqual({ flag });
    expect(runStatusRowFields(announce({ flag: null }))).toEqual({
      flag: null,
    });
    expect(runStatusRowFields(announce())).not.toHaveProperty('flag');
  });
});
