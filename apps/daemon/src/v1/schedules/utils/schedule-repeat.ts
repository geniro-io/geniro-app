import type { ScheduleRepeat } from '../schedules.types';
import { localCalendarDate } from './schedule-names';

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

/**
 * Only the fields a kind fires on survive, so a stale one cannot linger. An
 * hourly series starts on the day it names, else keeps the day it started on
 * while its time and step stay as they were, else starts today.
 */
export function normalizedRepeat(
  repeat: ScheduleRepeat,
  previous: ScheduleRepeat | null,
  now: Date,
): ScheduleRepeat {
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
        date:
          repeat.date ??
          keptStartDay(repeat, previous) ??
          localCalendarDate(now),
        everyHours: repeat.everyHours,
      };
  }
}

function keptStartDay(
  repeat: ScheduleRepeat,
  previous: ScheduleRepeat | null,
): string | null {
  return previous?.kind === 'hourly' &&
    previous.time === repeat.time &&
    previous.everyHours === repeat.everyHours
    ? previous.date
    : null;
}
