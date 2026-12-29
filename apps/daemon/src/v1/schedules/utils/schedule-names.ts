/** The longest slug a branch takes from a schedule's name. */
const SLUG_MAX_CHARS = 40;

/** A schedule's name as a ref-safe slug: `[a-z0-9]` runs joined by `-`. */
export function scheduleSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_CHARS)
    .replace(/-+$/g, '');
  return slug === '' ? 'run' : slug;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * The branch a fire's worktree is cut on, stamped with the Mac's local time
 * of the fire. Main adds a suffix when the name is taken.
 */
export function scheduleBranchName(name: string, dueAt: Date): string {
  const stamp = `${dueAt.getFullYear()}${pad(dueAt.getMonth() + 1)}${pad(dueAt.getDate())}-${pad(dueAt.getHours())}${pad(dueAt.getMinutes())}`;
  return `geniro/sched-${scheduleSlug(name)}-${stamp}`;
}

/** The Mac's local calendar day of an instant, as YYYY-MM-DD. */
export function localCalendarDate(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** The fire's local time as a chat title and its first row read it: "Dec 28, 3:18 AM" or "Dec 28, 03:18". */
export function scheduleTimeLabel(at: Date, twelveHour: boolean): string {
  return at
    .toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: twelveHour ? 'numeric' : '2-digit',
      minute: '2-digit',
      hourCycle: twelveHour ? 'h12' : 'h23',
    })
    .replace('\u202f', ' ');
}

/** The Mac's current time zone, which a fire's wall time is read in. */
export function currentTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
