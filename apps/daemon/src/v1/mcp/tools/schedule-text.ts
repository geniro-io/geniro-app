import type {
  ScheduleRepeat,
  ScheduleTarget,
} from '../../schedules/schedules.types';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** A repeat in words, in the Mac's local time. */
export function repeatSummary(repeat: ScheduleRepeat): string {
  switch (repeat.kind) {
    case 'manual':
      return 'only when the user presses Run now';
    case 'once':
      return `once, on ${repeat.date} at ${repeat.time}`;
    case 'daily':
      return `every day at ${repeat.time}`;
    case 'weekdays':
      return `every weekday (Monday to Friday) at ${repeat.time}`;
    case 'weekly':
      return `every ${WEEKDAYS[repeat.weekday ?? 0]} at ${repeat.time}`;
    case 'hourly':
      return `every ${repeat.everyHours} hour(s) from ${repeat.date} at ${repeat.time}, straight through midnight`;
  }
}

/** Who runs a schedule, in words. */
export function runsAsSummary(target: ScheduleTarget): string {
  if (target.teamSlug !== null) {
    return `team ${target.teamSlug}`;
  }
  if (target.agentId !== null) {
    return `saved agent ${target.agentId}`;
  }
  return target.agentKind === null
    ? "the project's default"
    : `agent ${target.agentKind}`;
}
