import { clockOf, clockWord } from '../clock';

/**
 * Compact "last activity" label for the chat list: "just now", "5m", "3h",
 * "6d", then a short date ("Jul 12" / "Jul 12, 2025" across years). Pure —
 * `now` is injectable so specs pin exact thresholds.
 */
export function formatRelativeTime(
  iso: string,
  now: number = Date.now(),
  timeZone?: string,
): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) {
    return '';
  }
  const elapsedMs = now - then;
  if (elapsedMs < 60_000) {
    return 'just now';
  }
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days}d`;
  }
  return formatShortDate(iso, now, timeZone);
}

export function formatAgo(
  iso: string,
  now: number = Date.now(),
  timeZone?: string,
): string {
  const relative = formatRelativeTime(iso, now, timeZone);
  return /^\d+[mhd]$/.test(relative) ? `${relative} ago` : relative;
}

function lazyFormatter(
  options: Intl.DateTimeFormatOptions,
): () => Intl.DateTimeFormat {
  let formatter: Intl.DateTimeFormat | undefined;
  return () => (formatter ??= new Intl.DateTimeFormat('en-US', options));
}

const shortDate = lazyFormatter({ month: 'short', day: 'numeric' });
const shortDateWithYear = lazyFormatter({
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** Reads a time in another machine's zone; one this browser does not know is read in its own. */
function inZone(
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    return new Intl.DateTimeFormat('en-US', options);
  }
}

/**
 * A day as "Jul 12", with its year when it is not this one: "Jul 12, 2025".
 * Empty when unparseable. In `timeZone` when given, else in this machine's.
 */
export function formatShortDate(
  iso: string,
  now: number = Date.now(),
  timeZone?: string,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  if (timeZone !== undefined) {
    const year = inZone(timeZone, { year: 'numeric' });
    return inZone(timeZone, {
      month: 'short',
      day: 'numeric',
      ...(year.format(date) === year.format(now) ? {} : { year: 'numeric' }),
    }).format(date);
  }
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return (sameYear ? shortDate() : shortDateWithYear()).format(date);
}

/**
 * A full, unambiguous moment for a hover — "Sep 24, 2026, 14:07" — for where a
 * relative label ("3h", "just now") has to be pinned to the time it stands
 * for. Empty when unparseable, like its siblings here.
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${shortDateWithYear().format(date)}, ${clockOf(date)}`;
}

/** A day and a time without the year, on the Mac's clock: "Aug 10, 14:07". */
export function formatDayTime(date: Date): string {
  return `${shortDate().format(date)}, ${clockOf(date)}`;
}

/**
 * The three dates a sidebar row stands for, one per line — the hover on its
 * relative time. REPORTED against the archive: every row read "just now" and
 * nothing anywhere said when a thread was made, last worked in, or shelved.
 * A line is left out for a date the row does not have.
 */
export function runDatesTitle({
  lastActivityAt,
  createdAt,
  archivedAt,
}: {
  lastActivityAt: string;
  createdAt: string;
  archivedAt: string | null;
}): string {
  const dates: [string, string | null][] = [
    ['Last activity', lastActivityAt],
    ['Created', createdAt],
    ['Archived', archivedAt],
  ];
  const lines: string[] = [];
  for (const [label, iso] of dates) {
    const text = iso === null ? '' : formatDateTime(iso);
    if (text !== '') {
      lines.push(`${label}: ${text}`);
    }
  }
  return lines.join('\n');
}

/** A message's clock-time metadata line on the Mac's own clock: "14:07" or "2:07 PM". Empty when unparseable. */
export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : clockOf(date);
}

/** "14:07" today, "Dec 24, 14:07" on another day. Empty when unparseable. In `timeZone` when given. */
export function formatDayAndClock(
  iso: string,
  now: number = Date.now(),
  timeZone?: string,
): string {
  if (timeZone !== undefined && !Number.isNaN(Date.parse(iso))) {
    const time = inZone(timeZone, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const day = formatShortDate(iso, now, timeZone);
    const today = formatShortDate(new Date(now).toISOString(), now, timeZone);
    const words = clockWord(time.format(new Date(iso)));
    return day === today ? words : `${day}, ${words}`;
  }
  const clock = formatClockTime(iso);
  return clock === '' ||
    new Date(iso).toDateString() === new Date(now).toDateString()
    ? clock
    : `${formatShortDate(iso, now)}, ${clock}`;
}
