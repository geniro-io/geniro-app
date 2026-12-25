import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  dueAfterZoneChange,
  missedFiresBetween,
  nextFireAfter,
} from './next-fire';

type Repeat = Parameters<typeof nextFireAfter>[0];

const repeat = (over: Partial<Repeat> & Pick<Repeat, 'kind'>): Repeat => ({
  time: null,
  date: null,
  weekday: null,
  everyHours: null,
  ...over,
});

const next = (r: Repeat, after: string): string | null =>
  nextFireAfter(r, new Date(after))?.toISOString() ?? null;

const originalTz = process.env.TZ;

describe('next-fire', () => {
  beforeEach(() => {
    process.env.TZ = 'UTC';
  });

  afterEach(() => {
    if (originalTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTz;
    }
  });

  describe('nextFireAfter', () => {
    it('manual never fires', () => {
      expect(
        next(repeat({ kind: 'manual' }), '2026-01-01T00:00:00Z'),
      ).toBeNull();
    });

    it('once fires at its date and time while still ahead', () => {
      const r = repeat({ kind: 'once', date: '2026-03-10', time: '14:30' });
      expect(next(r, '2026-03-01T00:00:00Z')).toBe('2026-03-10T14:30:00.000Z');
    });

    it('once is null when its instant is not strictly after', () => {
      const r = repeat({ kind: 'once', date: '2026-03-10', time: '14:30' });
      expect(next(r, '2026-03-10T14:30:00Z')).toBeNull();
      expect(next(r, '2026-04-01T00:00:00Z')).toBeNull();
    });

    it('once on Feb 29 of a leap year', () => {
      const r = repeat({ kind: 'once', date: '2028-02-29', time: '10:00' });
      expect(next(r, '2028-01-01T00:00:00Z')).toBe('2028-02-29T10:00:00.000Z');
    });

    it('daily fires today when ahead, tomorrow when not', () => {
      const r = repeat({ kind: 'daily', time: '09:00' });
      expect(next(r, '2026-01-10T08:00:00Z')).toBe('2026-01-10T09:00:00.000Z');
      expect(next(r, '2026-01-10T09:00:00Z')).toBe('2026-01-11T09:00:00.000Z');
    });

    it('daily crosses a month end and a year end', () => {
      const r = repeat({ kind: 'daily', time: '09:00' });
      expect(next(r, '2026-01-31T10:00:00Z')).toBe('2026-02-01T09:00:00.000Z');
      expect(next(r, '2026-12-31T10:00:00Z')).toBe('2027-01-01T09:00:00.000Z');
    });

    it('weekdays skips Saturday and Sunday: Friday evening goes to Monday', () => {
      const r = repeat({ kind: 'weekdays', time: '09:00' });
      expect(next(r, '2026-01-02T18:00:00Z')).toBe('2026-01-05T09:00:00.000Z');
      expect(next(r, '2026-01-03T12:00:00Z')).toBe('2026-01-05T09:00:00.000Z');
      expect(next(r, '2026-01-04T12:00:00Z')).toBe('2026-01-05T09:00:00.000Z');
      expect(next(r, '2026-01-05T10:00:00Z')).toBe('2026-01-06T09:00:00.000Z');
    });

    it('weekly fires on the given weekday only', () => {
      const r = repeat({ kind: 'weekly', weekday: 1, time: '09:00' });
      expect(next(r, '2026-01-05T08:00:00Z')).toBe('2026-01-05T09:00:00.000Z');
      expect(next(r, '2026-01-05T09:00:00Z')).toBe('2026-01-12T09:00:00.000Z');
    });

    it('weekly with Sunday as 0', () => {
      const r = repeat({ kind: 'weekly', weekday: 0, time: '09:00' });
      expect(next(r, '2026-01-05T08:00:00Z')).toBe('2026-01-11T09:00:00.000Z');
    });

    describe('hourly', () => {
      const everyFive = repeat({
        kind: 'hourly',
        date: '2026-01-01',
        time: '08:00',
        everyHours: 5,
      });

      it('first fires at its start time on its start day', () => {
        expect(next(everyFive, '2025-12-30T12:00:00Z')).toBe(
          '2026-01-01T08:00:00.000Z',
        );
        expect(next(everyFive, '2026-01-01T07:00:00Z')).toBe(
          '2026-01-01T08:00:00.000Z',
        );
      });

      it('steps from the start time within the day', () => {
        expect(next(everyFive, '2026-01-01T08:00:00Z')).toBe(
          '2026-01-01T13:00:00.000Z',
        );
        expect(next(everyFive, '2026-01-01T13:30:00Z')).toBe(
          '2026-01-01T18:00:00.000Z',
        );
      });

      it('keeps the step straight through midnight: 08, 13, 18, 23, 04, 09', () => {
        const fires: string[] = [];
        let at = '2026-01-01T07:00:00Z';
        for (let index = 0; index < 6; index += 1) {
          at = next(everyFive, at)!;
          fires.push(at);
        }
        expect(fires).toEqual([
          '2026-01-01T08:00:00.000Z',
          '2026-01-01T13:00:00.000Z',
          '2026-01-01T18:00:00.000Z',
          '2026-01-01T23:00:00.000Z',
          '2026-01-02T04:00:00.000Z',
          '2026-01-02T09:00:00.000Z',
        ]);
      });

      it('stays on the series days after its start', () => {
        expect(next(everyFive, '2026-01-10T00:30:00Z')).toBe(
          '2026-01-10T02:00:00.000Z',
        );
      });

      it('a step that divides 24 lands on midnight', () => {
        const r = repeat({
          kind: 'hourly',
          date: '2026-01-01',
          time: '00:00',
          everyHours: 6,
        });
        expect(next(r, '2026-01-01T18:00:00Z')).toBe(
          '2026-01-02T00:00:00.000Z',
        );
      });

      it('never fires without a start day', () => {
        const r = repeat({ kind: 'hourly', time: '08:00', everyHours: 5 });
        expect(next(r, '2026-01-01T07:00:00Z')).toBeNull();
      });
    });

    it('recomputes from the current zone after the zone changes', () => {
      const r = repeat({ kind: 'daily', time: '09:00' });
      const after = new Date('2026-05-31T23:00:00Z');
      expect(nextFireAfter(r, after)?.toISOString()).toBe(
        '2026-06-01T09:00:00.000Z',
      );
      process.env.TZ = 'Asia/Tokyo';
      expect(nextFireAfter(r, after)?.toISOString()).toBe(
        '2026-06-01T00:00:00.000Z',
      );
    });
  });

  describe('dueAfterZoneChange', () => {
    const daily = repeat({ kind: 'daily', time: '09:00' });
    const NINE_IN_NEW_YORK = '2026-06-01T13:00:00.000Z';
    const NINE_IN_BERLIN = '2026-06-01T07:00:00.000Z';
    const due = (r: Repeat, at: string, from: string, now: string) =>
      dueAfterZoneChange(r, new Date(at), from, new Date(now))?.toISOString() ??
      null;

    it.each([
      [
        'due while the Mac slept its way east',
        'Europe/Berlin',
        NINE_IN_NEW_YORK,
        'America/New_York',
        '2026-06-01T14:00:00Z',
        NINE_IN_NEW_YORK,
      ],
      [
        'whose time the new zone has already passed',
        'Europe/Berlin',
        NINE_IN_NEW_YORK,
        'America/New_York',
        '2026-06-01T08:00:00Z',
        NINE_IN_BERLIN,
      ],
      [
        'whose time is still ahead in the new zone',
        'America/New_York',
        NINE_IN_BERLIN,
        'Europe/Berlin',
        '2026-06-01T12:00:00Z',
        null,
      ],
    ])('a run %s', (_name, zone, at, from, now, expected) => {
      process.env.TZ = zone;
      expect(due(daily, at, from, now)).toBe(expected);
    });

    it('an every-N-hours run is due by elapsed time, wherever the clock went', () => {
      process.env.TZ = 'America/New_York';
      const hourly = repeat({ kind: 'hourly', time: '09:00', everyHours: 2 });
      expect(
        due(hourly, NINE_IN_BERLIN, 'Europe/Berlin', '2026-06-01T08:00:00Z'),
      ).toBe(NINE_IN_BERLIN);
      expect(
        due(hourly, NINE_IN_BERLIN, 'Europe/Berlin', '2026-06-01T06:00:00Z'),
      ).toBeNull();
    });
  });

  describe('daylight saving', () => {
    const daily = repeat({ kind: 'daily', time: '02:30' });

    it('Berlin: a time inside the spring gap fires at 03:00 local', () => {
      process.env.TZ = 'Europe/Berlin';
      expect(next(daily, '2026-03-28T12:00:00Z')).toBe(
        '2026-03-29T01:00:00.000Z',
      );
    });

    it('Berlin: a repeated time fires once, at its first occurrence', () => {
      process.env.TZ = 'Europe/Berlin';
      expect(next(daily, '2026-10-24T12:00:00Z')).toBe(
        '2026-10-25T00:30:00.000Z',
      );
      expect(next(daily, '2026-10-25T00:30:00Z')).toBe(
        '2026-10-26T01:30:00.000Z',
      );
    });

    it('hourly does not fire twice at the gap end', () => {
      process.env.TZ = 'Europe/Berlin';
      const r = repeat({
        kind: 'hourly',
        date: '2026-03-28',
        time: '00:00',
        everyHours: 1,
      });
      expect(next(r, '2026-03-29T00:30:00Z')).toBe('2026-03-29T01:00:00.000Z');
      expect(next(r, '2026-03-29T01:00:00Z')).toBe('2026-03-29T02:00:00.000Z');
    });

    it('Berlin: an hourly step across the spring change keeps its wall times', () => {
      process.env.TZ = 'Europe/Berlin';
      const r = repeat({
        kind: 'hourly',
        date: '2026-03-28',
        time: '22:00',
        everyHours: 5,
      });
      expect(next(r, '2026-03-28T20:00:00Z')).toBe('2026-03-28T21:00:00.000Z');
      expect(next(r, '2026-03-28T21:00:00Z')).toBe('2026-03-29T01:00:00.000Z');
      expect(next(r, '2026-03-29T01:00:00Z')).toBe('2026-03-29T06:00:00.000Z');
    });

    it('Berlin: an hourly run inside the spring gap fires at 03:00 local', () => {
      process.env.TZ = 'Europe/Berlin';
      const r = repeat({
        kind: 'hourly',
        date: '2026-03-28',
        time: '22:00',
        everyHours: 4,
      });
      expect(next(r, '2026-03-28T21:00:00Z')).toBe('2026-03-29T01:00:00.000Z');
      expect(next(r, '2026-03-29T01:00:00Z')).toBe('2026-03-29T04:00:00.000Z');
    });

    it('Berlin: an hourly run at a repeated time fires once, at its first occurrence', () => {
      process.env.TZ = 'Europe/Berlin';
      const r = repeat({
        kind: 'hourly',
        date: '2026-10-25',
        time: '00:00',
        everyHours: 2,
      });
      expect(next(r, '2026-10-24T22:00:00Z')).toBe('2026-10-25T00:00:00.000Z');
      expect(next(r, '2026-10-25T00:00:00Z')).toBe('2026-10-25T03:00:00.000Z');
    });

    it('Berlin: every 6 hours stays on 00, 06, 12, 18 after the change', () => {
      process.env.TZ = 'Europe/Berlin';
      const r = repeat({
        kind: 'hourly',
        date: '2026-03-27',
        time: '00:00',
        everyHours: 6,
      });
      expect(next(r, '2026-03-30T00:00:00Z')).toBe('2026-03-30T04:00:00.000Z');
    });
  });

  describe('missedFiresBetween', () => {
    const count = (r: Repeat, from: string, to: string, cap?: number): number =>
      missedFiresBetween(r, new Date(from), new Date(to), cap);

    it('counts daily fires over three days, excluding from and including to', () => {
      const r = repeat({ kind: 'daily', time: '09:00' });
      expect(count(r, '2026-01-01T09:00:00Z', '2026-01-04T09:00:00Z')).toBe(3);
      expect(count(r, '2026-01-01T08:59:00Z', '2026-01-04T08:59:00Z')).toBe(3);
      expect(count(r, '2026-01-01T09:00:00Z', '2026-01-04T08:59:00Z')).toBe(2);
    });

    it('honours the cap', () => {
      const r = repeat({ kind: 'daily', time: '09:00' });
      expect(count(r, '2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z', 5)).toBe(
        5,
      );
    });

    it('counts weekdays only', () => {
      const r = repeat({ kind: 'weekdays', time: '09:00' });
      expect(count(r, '2026-01-01T12:00:00Z', '2026-01-11T12:00:00Z')).toBe(6);
    });

    it('counts hourly fires across days', () => {
      const r = repeat({
        kind: 'hourly',
        date: '2026-01-01',
        time: '00:00',
        everyHours: 12,
      });
      expect(count(r, '2026-01-01T00:00:00Z', '2026-01-03T00:00:00Z')).toBe(4);
    });

    it('honours the cap for hourly', () => {
      const r = repeat({
        kind: 'hourly',
        date: '2026-01-01',
        time: '00:00',
        everyHours: 1,
      });
      expect(count(r, '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 7)).toBe(
        7,
      );
    });

    it('counts a once fire in range only', () => {
      const r = repeat({ kind: 'once', date: '2026-03-10', time: '14:30' });
      expect(count(r, '2026-03-01T00:00:00Z', '2026-03-11T00:00:00Z')).toBe(1);
      expect(count(r, '2026-03-11T00:00:00Z', '2026-03-12T00:00:00Z')).toBe(0);
    });

    it('manual counts nothing', () => {
      expect(
        count(
          repeat({ kind: 'manual' }),
          '2026-01-01T00:00:00Z',
          '2027-01-01T00:00:00Z',
        ),
      ).toBe(0);
    });
  });
});
