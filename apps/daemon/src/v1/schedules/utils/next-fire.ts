interface ScheduleRepeatLike {
  kind: 'once' | 'daily' | 'weekdays' | 'weekly' | 'hourly' | 'manual';
  time: string | null;
  date: string | null;
  weekday: number | null;
  everyHours: number | null;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const SEARCH_DAYS = 10;

export function nextFireAfter(
  repeat: ScheduleRepeatLike,
  after: Date,
): Date | null {
  if (repeat.kind === 'manual') {
    return null;
  }
  if (repeat.kind === 'hourly') {
    const found = hourlyFiresAfter(repeat, after.getTime()).next();
    return found.done === true ? null : new Date(found.value);
  }
  const start = localDay(after);
  const lastDay = repeat.kind === 'once' ? 0 : SEARCH_DAYS;
  if (repeat.kind === 'once') {
    const fire = firesOn(repeat, localDayOf(repeat.date))[0];
    return fire !== undefined && fire > after.getTime() ? new Date(fire) : null;
  }
  for (let offset = -1; offset <= lastDay; offset += 1) {
    const found = firesOn(repeat, shiftDay(start, offset)).find(
      (fire) => fire > after.getTime(),
    );
    if (found !== undefined) {
      return new Date(found);
    }
  }
  return null;
}

/**
 * The instant a fire computed in `zone` came due, once the Mac moved to
 * another time zone; null while it is still ahead. A wall-clock fire moves
 * with the clock, so one whose time the new zone has not reached yet runs then
 * and one it has passed is due. Every N hours counts elapsed time instead.
 */
export function dueAfterZoneChange(
  repeat: ScheduleRepeatLike,
  due: Date,
  zone: string,
  now: Date,
): Date | null {
  if (repeat.kind === 'hourly') {
    return due <= now ? due : null;
  }
  const moved = new Date(wallToInstant(wallIn(zone, due)));
  if (moved > now) {
    return null;
  }
  return due <= now && due > moved ? due : moved;
}

/** An instant's wall time in a named zone, written as UTC milliseconds. */
function wallIn(zone: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  );
  return Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
  );
}

export function missedFiresBetween(
  repeat: ScheduleRepeatLike,
  from: Date,
  to: Date,
  cap = 10000,
): number {
  if (repeat.kind === 'manual') {
    return 0;
  }
  if (repeat.kind === 'hourly') {
    let count = 0;
    for (const fire of hourlyFiresAfter(repeat, from.getTime())) {
      if (fire > to.getTime() || count >= cap) {
        break;
      }
      count += 1;
    }
    return count;
  }
  const first = repeat.kind === 'once' ? localDayOf(repeat.date) : null;
  let day = first ?? shiftDay(localDay(from), -1);
  const lastDay = first ?? shiftDay(localDay(to), 1);
  let count = 0;
  while (dayKey(day) <= dayKey(lastDay)) {
    for (const fire of firesOn(repeat, day)) {
      if (fire > from.getTime() && fire <= to.getTime()) {
        count += 1;
        if (count >= cap) {
          return cap;
        }
      }
    }
    day = shiftDay(day, 1);
  }
  return count;
}

interface Day {
  year: number;
  month: number;
  day: number;
}

function localDay(at: Date): Day {
  return { year: at.getFullYear(), month: at.getMonth(), day: at.getDate() };
}

function localDayOf(date: string | null): Day {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!match) {
    return { year: NaN, month: NaN, day: NaN };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
}

function shiftDay(day: Day, by: number): Day {
  const moved = new Date(Date.UTC(day.year, day.month, day.day + by));
  return {
    year: moved.getUTCFullYear(),
    month: moved.getUTCMonth(),
    day: moved.getUTCDate(),
  };
}

function dayKey(day: Day): number {
  return Date.UTC(day.year, day.month, day.day);
}

function minutesOf(time: string | null): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour > 23 || minute > 59 ? null : hour * 60 + minute;
}

/** Ascending, distinct fire instants that fall on one local calendar day. */
function firesOn(repeat: ScheduleRepeatLike, day: Day): number[] {
  if (Number.isNaN(dayKey(day))) {
    return [];
  }
  const start = minutesOf(repeat.time);
  if (start === null) {
    return [];
  }
  const weekday = new Date(dayKey(day)).getUTCDay();
  const slots: number[] = [];
  switch (repeat.kind) {
    case 'once':
    case 'daily':
      slots.push(start);
      break;
    case 'weekdays':
      if (weekday >= 1 && weekday <= 5) {
        slots.push(start);
      }
      break;
    case 'weekly':
      if (weekday === repeat.weekday) {
        slots.push(start);
      }
      break;
    case 'hourly':
    case 'manual':
      break;
  }
  const instants: number[] = [];
  for (const slot of slots) {
    const instant = wallToInstant(dayKey(day) + slot * MINUTE_MS);
    if (instants.length === 0 || instant > instants[instants.length - 1]!) {
      instants.push(instant);
    }
  }
  return instants;
}

/**
 * An hourly series, strictly ascending from the first fire after `after`: the
 * start's wall time on its start day plus whole steps of wall time, straight
 * through midnight, so a step that divides 24 stays on the same clock times
 * across a daylight-saving change.
 */
function* hourlyFiresAfter(
  repeat: ScheduleRepeatLike,
  after: number,
): Generator<number> {
  const day = localDayOf(repeat.date);
  const minutes = minutesOf(repeat.time);
  const step = (repeat.everyHours ?? 0) * HOUR_MS;
  if (Number.isNaN(dayKey(day)) || minutes === null || step <= 0) {
    return;
  }
  const startWall = dayKey(day) + minutes * MINUTE_MS;
  // Two steps back: daylight saving moves an instant's wall time by up to an hour.
  let index = Math.max(0, Math.floor((wallOf(after) - startWall) / step) - 2);
  let last = after;
  while (true) {
    const instant = wallToInstant(startWall + index * step);
    if (instant > last) {
      last = instant;
      yield instant;
    }
    index += 1;
  }
}

/**
 * A local wall time, written as UTC milliseconds, as an instant. A wall time
 * inside a spring-forward gap does not exist: it fires at the gap's end. A
 * repeated wall time resolves to its first occurrence, which is what the Date
 * constructor picks.
 */
function wallToInstant(target: number): number {
  const wall = new Date(target);
  let instant = new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
  ).getTime();
  while (wallOf(instant - MINUTE_MS) >= target) {
    instant -= MINUTE_MS;
  }
  return instant;
}

function wallOf(instant: number): number {
  const at = new Date(instant);
  return Date.UTC(
    at.getFullYear(),
    at.getMonth(),
    at.getDate(),
    at.getHours(),
    at.getMinutes(),
  );
}
