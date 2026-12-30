import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { setTwelveHourClock } from '../clock';
import {
  formatAgo,
  formatDateTime,
  formatDayAndClock,
  formatRelativeTime,
  runDatesTitle,
} from './relative-time';

// The short-date fallback renders in the LOCAL zone; pin it so the expected
// strings hold on any machine. Must be set before the first Date formatting.
vi.stubEnv('TZ', 'UTC');

const NOW = Date.parse('2026-07-18T12:00:00Z');

function ago(ms: number): string {
  return new Date(NOW - ms).toISOString();
}

describe('formatRelativeTime', () => {
  it('uses minutes, hours, then days', () => {
    expect(formatRelativeTime(ago(60_000), NOW)).toBe('1m');
    expect(formatRelativeTime(ago(59 * 60_000), NOW)).toBe('59m');
    expect(formatRelativeTime(ago(60 * 60_000), NOW)).toBe('1h');
    expect(formatRelativeTime(ago(23 * 3_600_000), NOW)).toBe('23h');
    expect(formatRelativeTime(ago(24 * 3_600_000), NOW)).toBe('1d');
    expect(formatRelativeTime(ago(6 * 86_400_000), NOW)).toBe('6d');
  });

  it('falls back to a short date at a week, adding the year across years', () => {
    expect(formatRelativeTime('2026-07-01T12:00:00Z', NOW)).toBe('Jul 1');
    expect(formatRelativeTime('2025-12-31T12:00:00Z', NOW)).toBe(
      'Dec 31, 2025',
    );
  });

  it('returns an empty label for an unparseable timestamp', () => {
    expect(formatRelativeTime('not-a-date', NOW)).toBe('');
  });
});

describe('formatAgo', () => {
  it('reads a recent moment as ago, and keeps "just now" and dates as they are', () => {
    expect(formatAgo(ago(5 * 60_000), NOW)).toBe('5m ago');
    expect(formatAgo(ago(3 * 3_600_000), NOW)).toBe('3h ago');
    expect(formatAgo(ago(2 * 86_400_000), NOW)).toBe('2d ago');
    expect(formatAgo(ago(10_000), NOW)).toBe('just now');
    expect(formatAgo('2026-07-01T12:00:00Z', NOW)).toBe('Jul 1');
    expect(formatAgo('not-a-date', NOW)).toBe('');
  });
});

describe('formatDayAndClock', () => {
  it('names the day only when it is not today', () => {
    expect(formatDayAndClock('2026-07-18T09:05:00Z', NOW)).toBe('09:05');
    expect(formatDayAndClock('2026-07-17T23:59:00Z', NOW)).toBe(
      'Jul 17, 23:59',
    );
    expect(formatDayAndClock('', NOW)).toBe('');
  });

  it('reads a time in the zone it is given, its day included', () => {
    const at = (iso: string, zone: string): string =>
      formatDayAndClock(iso, NOW, zone);
    expect(at('2026-07-17T21:30:00Z', 'Asia/Tbilisi')).toBe('01:30');
    expect(at('2026-07-18T09:05:00Z', 'Pacific/Honolulu')).toBe(
      'Jul 17, 23:05',
    );
    expect(at('2025-12-31T20:00:00Z', 'Asia/Tbilisi')).toBe('Jan 1, 00:00');
    expect(at('2026-07-18T09:05:00Z', 'Not/AZone')).toBe('09:05');
    expect(at('', 'Asia/Tbilisi')).toBe('');
    setTwelveHourClock(true);
    onTestFinished(() => setTwelveHourClock(false));
    expect(at('2026-07-17T21:30:00Z', 'Asia/Tbilisi')).toBe('1:30 AM');
  });

  it('follows a 12-hour Mac, like every other time in a chat', () => {
    setTwelveHourClock(true);
    onTestFinished(() => setTwelveHourClock(false));

    expect(formatDayAndClock('2026-07-17T23:59:00Z', NOW)).toBe(
      'Jul 17, 11:59 PM',
    );
    expect(formatDateTime('2026-07-18T00:05:00Z')).toBe(
      'Jul 18, 2026, 12:05 AM',
    );
  });
});

describe('runDatesTitle', () => {
  it('states when a thread was last active, created and archived, one per line', () => {
    expect(
      runDatesTitle({
        lastActivityAt: '2026-09-20T14:07:00Z',
        createdAt: '2026-09-01T09:30:00Z',
        archivedAt: '2026-09-22T18:00:00Z',
      }),
    ).toBe(
      [
        'Last activity: Sep 20, 2026, 14:07',
        'Created: Sep 1, 2026, 09:30',
        'Archived: Sep 22, 2026, 18:00',
      ].join('\n'),
    );
  });
});
