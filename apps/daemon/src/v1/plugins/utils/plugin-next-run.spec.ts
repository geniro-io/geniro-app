import { describe, expect, it } from 'vitest';

import { nextPluginRun, plannedRun, planFrom } from './plugin-next-run';

const at = (day: number, hour: number, minute = 0): Date =>
  new Date(2027, 0, day, hour, minute);

describe('nextPluginRun', () => {
  it('runs exactly four times a week for Tuesday and Saturday at 8:30 and 17:00', () => {
    const schedule = {
      days: ['tue', 'sat'],
      times: ['17:00', '08:30'],
    } as const;
    const fires: Date[] = [];
    let from = at(3, 0);
    for (let run = 0; run < 5; run += 1) {
      from = nextPluginRun(
        { days: [...schedule.days], times: [...schedule.times] },
        from,
      );
      fires.push(from);
    }

    expect(fires).toEqual([
      at(5, 8, 30),
      at(5, 17),
      at(9, 8, 30),
      at(9, 17),
      at(12, 8, 30),
    ]);
  });
});

describe('plannedRun', () => {
  const morning = {
    days: ['mon', 'tue', 'wed', 'thu', 'fri'] as (
      'mon' | 'tue' | 'wed' | 'thu' | 'fri'
    )[],
    times: ['08:30'],
  };

  it('counts new times from now, so a time already past today waits for the next day', () => {
    const planned = planFrom(morning, at(4, 7));

    const moved = plannedRun(
      { ...morning, times: ['09:15'] },
      planned,
      at(4, 10),
    );

    expect(planned.nextRunAt).toEqual(at(4, 8, 30));
    expect(moved?.nextRunAt).toEqual(at(5, 9, 15));
    expect(plannedRun(morning, planned, at(4, 10))).toBeNull();
  });

  it('keeps a morning owed when only the time zone moved', () => {
    const planned = planFrom(morning, at(4, 7));
    const elsewhere = {
      ...planned,
      plannedFrom: planned.plannedFrom.replace(
        /"zone":"[^"]*"/,
        '"zone":"Pacific/Kiritimati"',
      ),
    };

    expect(plannedRun(morning, elsewhere, at(4, 10))?.nextRunAt).toEqual(
      at(4, 8, 30),
    );
  });
});
