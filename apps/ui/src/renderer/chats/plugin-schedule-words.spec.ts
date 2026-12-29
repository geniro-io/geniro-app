import { describe, expect, it } from 'vitest';

import {
  nextFreeTime,
  scheduleProblem,
  scheduleWords,
} from './plugin-schedule-words';

describe('scheduleProblem', () => {
  it('refuses what the daemon would: no day, and times closer than an hour', () => {
    expect(scheduleProblem({ days: [], times: ['08:30'] })).not.toBeNull();
    expect(
      scheduleProblem({ days: ['mon'], times: ['09:00', '08:30'] }),
    ).not.toBeNull();
    expect(
      scheduleProblem({ days: ['tue', 'sat'], times: ['17:00', '08:30'] }),
    ).toBeNull();
  });
});

describe('nextFreeTime', () => {
  it('offers a time that can be saved beside the others, past midnight too', () => {
    for (const times of [['08:30'], ['23:30'], ['00:15', '23:30']]) {
      const added = nextFreeTime(times);
      expect(added).not.toBeNull();
      expect(
        scheduleProblem({ days: ['mon'], times: [...times, added!] }),
      ).toBeNull();
    }
  });
});

describe('scheduleWords', () => {
  it('names the days as the user picked them', () => {
    expect(
      scheduleWords({
        days: ['fri', 'mon', 'tue', 'wed', 'thu'],
        times: ['08:30'],
      }),
    ).toBe('Weekdays at 08:30');
    expect(
      scheduleWords({ days: ['sat', 'tue'], times: ['17:00', '08:30'] }),
    ).toBe('Tue, Sat at 08:30, 17:00');
    expect(
      scheduleWords({ days: ['wed', 'mon', 'tue'], times: ['08:30'] }),
    ).toBe('Mon–Wed at 08:30');
  });
});
