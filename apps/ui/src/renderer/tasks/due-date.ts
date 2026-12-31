import { formatAgo } from '../chats/relative-time';

/**
 * How a due date reads on a card, and whether it is late.
 *
 * Compared as CALENDAR DAYS in the reader's own zone, never as instants: a task
 * due today is not overdue at 23:00, and `Date.parse('2026-09-30')` is UTC
 * midnight, which is already yesterday for anyone west of Greenwich. Both sides
 * are reduced to a local Y-M-D before they meet.
 */
export interface DueDateView {
  label: string;
  overdue: boolean;
  dueToday: boolean;
}

function localToday(now: Date): string {
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** `finished` is a card in Done: its day is shown and is never late. */
export function dueDateView(
  dueDate: string | null,
  now: Date = new Date(),
  finished = false,
): DueDateView | null {
  if (dueDate === null) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return null;
  }
  const today = localToday(now);
  // String comparison, not date arithmetic: `YYYY-MM-DD` sorts
  // lexicographically in calendar order, so this is the whole comparison and it
  // cannot drift by a zone.
  const overdue = !finished && dueDate < today;
  const dueToday = dueDate === today;

  if (dueToday) {
    return { label: 'Today', overdue: false, dueToday: true };
  }
  return { label: monthDay(dueDate, today), overdue, dueToday: false };
}

function monthDay(date: string, today: string): string {
  const [year, month, day] = date.split('-');
  const words = `${MONTHS[Number(month) - 1] ?? month} ${Number(day)}`;
  return year === today.slice(0, 4) ? words : `${words}, ${year}`;
}

/** The local day of a moment as a column of dates reads it, today too: "Dec 3". */
export function shortDay(iso: string, now: Date = new Date()): string | null {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? null
    : monthDay(localToday(at), localToday(now));
}

/** The local day of a moment, as a due date reads: "Dec 3", or "today". */
export function dayLabel(iso: string, now: Date = new Date()): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) {
    return null;
  }
  const day = dueDateView(localToday(at), now, true);
  return day === null ? null : day.dueToday ? 'today' : day.label;
}

/**
 * A moment in words that read after "Created" or "updated": "just now",
 * "18h ago", then "on Nov 20" once it is a week old. Empty when unparseable.
 */
export function ageWords(iso: string, now: number = Date.now()): string {
  const words = formatAgo(iso, now);
  return words === '' || words === 'just now' || words.endsWith(' ago')
    ? words
    : `on ${words}`;
}
