import { describe, expect, it } from 'vitest';

import {
  cacheHitRate,
  cacheWriteShare,
  dayRangeTitle,
  durationAxisTicks,
  formatCount,
  formatCountAxis,
  formatDayLabel,
  formatDayTitle,
  formatDuration,
  formatLineCount,
  formatPercent,
  formatPeriodDates,
  formatRate,
  formatTurns,
  formatUsdAxis,
} from './stats-format';
import { periodRange, STATS_PERIODS } from './use-stats';

describe('formatLineCount', () => {
  it('signs a count by the direction it was measured in, grouped like every count', () => {
    // The sign is the reading: a bare 56 beside a column of additions claims an
    // addition it does not make.
    expect(formatLineCount(1_234, 'added')).toBe('+1,234');
    expect(formatLineCount(56, 'removed')).toBe('−56');
    // A zero carries no direction: "−0 removed" reads as a malformed figure.
    expect(formatLineCount(0, 'removed')).toBe('0');
    expect(formatLineCount(0, 'added')).toBe('0');
  });
});

describe('formatPercent', () => {
  it('never rounds UP to a whole the rate did not reach', () => {
    // Measured: 16.6e9 cache reads against 155e3 input tokens is 99.999%, which
    // `Math.round` printed as `100%` — a claim that not one prompt token in the
    // period was ever a cache miss. A reader who knows that cannot be true stops
    // trusting the rest of the page.
    expect(formatPercent(99.999)).toBe('99.9%');
    expect(formatPercent(99.6)).toBe('99.9%');
    // A genuine whole still prints as one.
    expect(formatPercent(100)).toBe('100%');
  });

  it('never rounds a real rate DOWN to nothing', () => {
    // The mirror of the same error: a measured 0% and a rate too small to round
    // to one percent are different claims about the cache.
    expect(formatPercent(0.2)).toBe('<1%');
    expect(formatPercent(0)).toBe('0%');
  });
});

describe('formatDayLabel', () => {
  it('reads the key as a LOCAL calendar day', () => {
    // `new Date('2026-08-10')` is UTC midnight, which renders as the 9th for
    // everyone west of Greenwich — the label would then disagree with the
    // bucket the daemon put the turns in.
    expect(formatDayLabel('2026-08-10')).toBe(
      new Date(2026, 7, 10).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      }),
    );
  });

  it('hands back anything that is not a day key untouched', () => {
    expect(formatDayLabel('not-a-day')).toBe('not-a-day');
  });
});

describe('formatDuration', () => {
  it('says seconds under a minute', () => {
    expect(formatDuration(45_000)).toBe('45s');
  });

  it('says days and hours from a day on', () => {
    expect(formatDuration((1852 * 60 + 34) * 60_000)).toBe('77d 5h');
    expect(formatDuration((23 * 60 + 59) * 60_000)).toBe('23h 59m');
  });

  it('says whole days without an hour part', () => {
    expect(formatDuration(3 * 24 * 3_600_000)).toBe('3d');
  });
});

describe('formatUsdAxis', () => {
  it('drops the cents an axis tick cannot justify', () => {
    // The full formatter rendered ticks as `$2000.00`, a column of noise wider
    // than the plot it labels. The exact value still lives in the tooltip.
    expect(formatUsdAxis(0)).toBe('$0');
    expect(formatUsdAxis(500)).toBe('$500');
    expect(formatUsdAxis(12.5)).toBe('$13');
  });
});

describe('formatTurns', () => {
  it('pluralizes every other count, zero included', () => {
    expect(formatTurns(0)).toBe('0 turns');
    expect(formatTurns(2)).toBe('2 turns');
    expect(formatTurns(114)).toBe('114 turns');
  });
});

describe('cacheHitRate', () => {
  it('is the share of prompt tokens served from cache', () => {
    expect(cacheHitRate(750, 0, 250)).toBe(75);
  });

  it('counts cache writes in the prompt, so a session that rewrites its cache is not read as near 100%', () => {
    // 125.4e9 read, 1.96e9 written, 0.86e6 uncached: 98.46%, printed as 98%.
    // Without the write in the denominator this is 99.9993%, printed as 99.9%.
    const rate = cacheHitRate(125.4e9, 1.96e9, 0.86e6);
    expect(rate).toBeCloseTo(98.46, 2);
    expect(formatPercent(rate as number)).toBe('98%');
  });

  it('is null when the cache read figure was never reported', () => {
    // Not 0%: a CLI that reports no cache accounting has not told us its cache
    // was cold. cursor-agent and grok hard-null the read.
    expect(cacheHitRate(null, 0, 5_000)).toBeNull();
  });

  it('is null when the input figure was never reported', () => {
    expect(cacheHitRate(750, 0, null)).toBeNull();
  });

  it('counts a reported zero against a reported total', () => {
    // Cache read genuinely 0 with real input tokens IS a measured 0% — the one
    // case that must not collapse into "not measured".
    expect(cacheHitRate(0, 0, 500)).toBe(0);
  });
});

describe('cacheWriteShare', () => {
  it('is null when the write figure was never reported', () => {
    expect(cacheWriteShare(750, null, 250)).toBeNull();
  });

  it('is null when the read or input figure was never reported', () => {
    expect(cacheWriteShare(null, 100, 250)).toBeNull();
    expect(cacheWriteShare(750, 100, null)).toBeNull();
  });
});

describe('dayRangeTitle', () => {
  it('states a one-day span ONCE instead of dashing a date to itself', () => {
    // "Thursday, August 20, 2026 – Thursday, August 20, 2026" is a range that
    // is not one, and the dash invites reading its halves as two different
    // days. Reachable on every period, not only Today: the daemon clamps a
    // request to what its ledger holds, so a first-day install answers
    // "90 days" with one.
    // Built from LOCAL midnight, which is what the Today period actually sends
    // — see the timezone test below for why that matters.
    const midnight = new Date(2026, 7, 20);
    const afternoon = new Date(2026, 7, 20, 14, 30);
    const oneDay = dayRangeTitle(
      midnight.toISOString(),
      afternoon.toISOString(),
    );

    expect(oneDay).toBe(formatDayTitle('2026-08-20'));
    expect(oneDay).not.toContain('\u2013');
  });

  it('names the LOCAL calendar day, never the UTC one the ISO string spells', () => {
    // The daemon buckets by local day (`usage-fold.ts` `localDateKey`), so the
    // span has to read the same calendar its columns do. Slicing the ISO string
    // reads UTC instead, and the two disagree in BOTH directions — this is one
    // bug with two faces, and each zone can only see one of them:
    //
    //   east of Greenwich, a local MIDNIGHT is the previous UTC day. Measured
    //   at UTC+5 on the Today period: "August 20 – August 21" over a chart
    //   holding one column, labelled Aug 21.
    //
    //   west of it — this suite's own zone — a local EVENING is the next UTC
    //   day. `to` is always now, so every period opened after about 16:00 local
    //   claimed to run a day past its last column.
    //
    // The second is what this asserts, because it is the one this suite's
    // timezone can actually tell apart.
    const from = new Date(2026, 7, 21).toISOString();
    const lateEvening = new Date(2026, 7, 21, 23, 30).toISOString();

    expect(dayRangeTitle(from, lateEvening)).toBe(formatDayTitle('2026-08-21'));
  });
});

describe('periodRange', () => {
  const now = new Date(2026, 7, 16, 14, 30);

  it('starts a fixed period at a local midnight', () => {
    const range = periodRange('7d', now);

    // Mid-afternoon would make the oldest column a part-day, drawing a short
    // bar that means nothing.
    const from = new Date(range.from!);
    expect(from.getHours()).toBe(0);
    expect(from.getMinutes()).toBe(0);
  });

  it('reads Today as the calendar day, not the last 24 hours', () => {
    // The distinction is the whole point of the period: a rolling window slides
    // into yesterday as the afternoon wears on, so the same page would report a
    // different "today" every time it was opened.
    const range = periodRange('today', now);
    const from = new Date(range.from!);

    expect(from.getDate()).toBe(16);
    expect(from.getHours()).toBe(0);
    expect(new Date(range.to).getDate()).toBe(16);
  });
});

describe('durationAxisTicks', () => {
  it('ticks whole seconds under a minute, so no two ticks print the same label', () => {
    const ticks = durationAxisTicks(45_000)!;
    expect(ticks).toEqual([0, 15_000, 30_000, 45_000]);
    expect(ticks.map(formatDuration)).toEqual(['0s', '15s', '30s', '45s']);
  });

  it('has nothing to scale when nothing was measured', () => {
    expect(durationAxisTicks(0)).toBeUndefined();
  });
});

describe('formatPeriodDates', () => {
  const at = (y: number, m: number, d: number): string =>
    new Date(y, m - 1, d, 12).toISOString();

  it('names the two days across months, the range inside a month once', () => {
    expect(formatPeriodDates(at(2026, 10, 31), at(2026, 11, 29), false)).toBe(
      'Oct 31 – Nov 29',
    );
    expect(formatPeriodDates(at(2026, 11, 23), at(2026, 11, 29), false)).toBe(
      'Nov 23 – 29',
    );
  });

  it('adds the year only when the two ends are in different years', () => {
    expect(formatPeriodDates(at(2025, 12, 30), at(2026, 1, 5), false)).toBe(
      'Dec 30, 2025 – Jan 5, 2026',
    );
  });
});

