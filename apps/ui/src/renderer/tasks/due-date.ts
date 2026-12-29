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
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (parts === null) {
    return null;
  }
  const today = localToday(now);
  const [, year, month, day] = parts;
  // String comparison, not date arithmetic: `YYYY-MM-DD` sorts
  // lexicographically in calendar order, so this is the whole comparison and it
  // cannot drift by a zone.
  const overdue = !finished && dueDate < today;
  const dueToday = dueDate === today;

  if (dueToday) {
    return { label: 'Today', overdue: false, dueToday: true };
  }
  const monthName = MONTHS[Number(month) - 1] ?? month;
  const sameYear = year === today.slice(0, 4);
  const label = sameYear
    ? `${monthName} ${Number(day)}`
    : `${monthName} ${Number(day)}, ${year}`;
  return { label, overdue, dueToday: false };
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
