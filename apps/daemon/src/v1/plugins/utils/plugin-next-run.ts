import { nextFireAfter } from '../../schedules/utils/next-fire';
import { currentTimeZone } from '../../schedules/utils/schedule-names';
import {
  PLUGIN_WEEKDAYS,
  type PluginScheduleFile,
  type PluginWeekday,
} from '../plugins.types';

type Times = Pick<PluginScheduleFile, 'days' | 'times'>;

/** `Date.getDay()`'s number of a weekday. */
const dayNumber = (day: PluginWeekday): number =>
  (PLUGIN_WEEKDAYS.indexOf(day) + 1) % 7;

/** The first of a schedule's times past `after`, on the Mac's own clock. */
export function nextPluginRun({ days, times }: Times, after: Date): Date {
  const fires = days.flatMap((day) =>
    times.flatMap((time) => {
      const fire = nextFireAfter(
        {
          kind: 'weekly',
          time,
          date: null,
          weekday: dayNumber(day),
          everyHours: null,
        },
        after,
      );
      return fire === null ? [] : [fire.getTime()];
    }),
  );
  return new Date(Math.min(...fires));
}

/** What a planned run was worked out from. */
interface Plan {
  times: string;
  zone: string;
  /** The instant it looked ahead from: the run before it, or when the times were set. */
  since: string;
}

function readPlan(text: string | null): Plan | null {
  return text === null ? null : (JSON.parse(text) as Plan);
}

/**
 * The run ahead of a place, planned anew when the times or the Mac's time zone
 * moved. Times the user changed count from now; a new zone counts from the run
 * before it, so a morning the new clock has already passed is still owed.
 */
export function plannedRun(
  schedule: Times,
  planned: { nextRunAt: Date | null; plannedFrom: string | null },
  now: Date,
): { nextRunAt: Date; plannedFrom: string } | null {
  const times = JSON.stringify([
    [...schedule.days].sort(),
    [...schedule.times].sort(),
  ]);
  const zone = currentTimeZone();
  const before = readPlan(planned.plannedFrom);
  if (
    planned.nextRunAt !== null &&
    before?.times === times &&
    before.zone === zone
  ) {
    return null;
  }
  const since =
    planned.nextRunAt !== null && before?.times === times
      ? new Date(before.since)
      : now;
  return planFrom(schedule, since);
}

/** The plan after a run that came due at `since`. */
export function planFrom(
  schedule: Times,
  since: Date,
): { nextRunAt: Date; plannedFrom: string } {
  const plan: Plan = {
    times: JSON.stringify([
      [...schedule.days].sort(),
      [...schedule.times].sort(),
    ]),
    zone: currentTimeZone(),
    since: since.toISOString(),
  };
  return {
    nextRunAt: nextPluginRun(schedule, since),
    plannedFrom: JSON.stringify(plan),
  };
}

/** An instant on the Mac's own clock, with its weekday when it is not today's. */
export function clockTime(at: Date, now: Date): string {
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return sameLocalDay(at, now)
    ? time
    : `${at.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
}

export function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
