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

  it('takes the region where the system has no such switch', () => {
    expect(usesTwelveHourClock(undefined, 'en-US')).toBe(true);
  });
});
