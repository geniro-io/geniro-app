import { describe, expect, it } from 'vitest';

import { usesTwelveHourClock } from './system-clock';

const switched = (on: string | null) =>
  ({ getUserDefault: (key: string) => key === on }) as Parameters<
    typeof usesTwelveHourClock
  >[0];

describe('usesTwelveHourClock', () => {
  it.each([
    ['the region’s 12 hours', null, 'en-US', true],
    ['the region’s 24 hours', null, 'de-DE', false],
    [
      '24 hours switched on over the region',
      'AppleICUForce24HourTime',
      'en-US',
      false,
    ],
    [
      '12 hours switched on over the region',
      'AppleICUForce12HourTime',
      'de-DE',
      true,
    ],
  ])('takes %s', (_case, on, locale, twelve) => {
    expect(usesTwelveHourClock(switched(on), locale)).toBe(twelve);
  });

  it.each([
    ['a region set apart from the language', 'en-US@rg=eszzzz', false],
    [
      'the language’s region under another keyword',
      'en_US@calendar=gregorian',
      true,
    ],
    ['a region that is a UN M.49 area', 'en-US@rg=150zzzz', false],
    [
      'the region among several keywords',
      'en-US@calendar=gregorian;rg=eszzzz',
      false,
    ],
  ])('reads macOS’s locale with %s', (_case, locale, twelve) => {
    expect(usesTwelveHourClock(switched(null), locale)).toBe(twelve);
  });

  it('falls back to the runtime’s locale on one it cannot read', () => {
    expect(usesTwelveHourClock(switched(null), 'not a locale')).toBe(
      new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions()
        .hour12,
    );
  });

  it('takes the region where the system has no such switch', () => {
    expect(usesTwelveHourClock(undefined, 'en-US')).toBe(true);
  });
});
