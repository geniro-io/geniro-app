import type { ScheduleRepeat } from '../schedules.types';

/**
 * Why a repeat cannot be saved, or null when it can. Each kind names exactly
 * the fields it fires on; a Once in the past is refused, since it would never
 * fire.
 */
export function repeatProblem(
  repeat: ScheduleRepeat,
  firstFire: Date | null,
): string | null {
  switch (repeat.kind) {
    case 'manual':
      return null;
    case 'once':
      if (repeat.date === null || repeat.time === null) {
        return 'a one-off schedule needs a date and a time';
      }
      return firstFire === null ? 'that date and time is already past' : null;
    case 'daily':
    case 'weekdays':
      return repeat.time === null ? 'this schedule needs a time' : null;
    case 'weekly':
      return repeat.time === null || repeat.weekday === null
        ? 'a weekly schedule needs a day and a time'
        : null;
    case 'hourly':
      return repeat.time === null || repeat.everyHours === null
        ? 'an hourly schedule needs how many hours apart and a start time'
        : null;
  }
}

/** Only the fields a kind fires on survive, so a stale one cannot linger. */
export function normalizedRepeat(repeat: ScheduleRepeat): ScheduleRepeat {
  const none = { time: null, date: null, weekday: null, everyHours: null };
  switch (repeat.kind) {
    case 'manual':
      return { kind: 'manual', ...none };
    case 'once':
      return { ...none, kind: 'once', time: repeat.time, date: repeat.date };
    case 'daily':
    case 'weekdays':
      return { ...none, kind: repeat.kind, time: repeat.time };
    case 'weekly':
      return {
        ...none,
        kind: 'weekly',
        time: repeat.time,
        weekday: repeat.weekday,
      };
    case 'hourly':
      return {
        ...none,
        kind: 'hourly',
        time: repeat.time,
        everyHours: repeat.everyHours,
      };
  }
}
