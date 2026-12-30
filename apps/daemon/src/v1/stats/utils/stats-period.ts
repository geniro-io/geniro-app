import { BadRequestException } from '@packages/common';

import type { UsageEvent } from '../entity/usage-event.entity';
import { isPolledSpendRow } from './polled-spend';
import { eachLocalDay, localDateKey } from './usage-fold';

/** A half-open period: `from` inclusive, `to` exclusive. */
export interface StatsPeriod {
  from: Date;
  to: Date;
}

/** Longer than this, a period is drawn by weeks. */
const DAILY_STEP_MAX_DAYS = 92;

const MONDAY = 1;

/** The bounds a caller sent, refused when one is no date or they stand the wrong way round. */
export function askedPeriod(
  fromIso: string | undefined,
  toIso: string | undefined,
): Partial<StatsPeriod> {
  const from = fromIso === undefined ? undefined : new Date(fromIso);
  const to = toIso === undefined ? undefined : new Date(toIso);
  for (const bound of [from, to]) {
    if (bound !== undefined && Number.isNaN(bound.getTime())) {
      throw new BadRequestException(
        'STATS_RANGE_INVALID',
        'the range bounds must be ISO-8601 timestamps',
      );
    }
  }
  if (from !== undefined && to !== undefined && from.getTime() > to.getTime()) {
    throw new BadRequestException(
      'STATS_RANGE_INVALID',
      'the start of the range must not be after its end',
    );
  }
  return {
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  };
}

/** The last `days` days by this machine's calendar, today among them; every day there is without a number. */
export function lastDays(
  days: number | undefined,
  now: Date,
): Partial<StatsPeriod> {
  return days === undefined ? {} : { from: midnight(now, 1 - days) };
}

function midnight(at: Date, plusDays = 0): Date {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() + plusDays);
}

/**
 * The period a ledger can answer for: never before its first row, which bounds
 * the columns a reply carries. A start past the end describes a period the
 * ledger does not hold, which is an empty one.
 */
export function clampedPeriod(
  from: Date | undefined,
  floor: Date,
  end: Date,
): StatsPeriod {
  const start =
    from === undefined || from.getTime() < floor.getTime() ? floor : from;
  return { from: start.getTime() > end.getTime() ? end : start, to: end };
}

/** Whether a moment is in the period; a bound left out holds nothing back. */
export function withinPeriod(
  period: Partial<StatsPeriod> | undefined,
): (at: Date) => boolean {
  const from = period?.from?.getTime() ?? Number.NEGATIVE_INFINITY;
  const to = period?.to?.getTime() ?? Number.POSITIVE_INFINITY;
  return (at) => at.getTime() >= from && at.getTime() < to;
}

/** Whether money or a turn is in the period. A bill is known by its day alone and dated at that day's noon, so it belongs to a period that holds any part of the day. */
export function usageWithin(
  period: Partial<StatsPeriod> | undefined,
): (row: Pick<UsageEvent, 'seq' | 'occurredAt'>) => boolean {
  const { from, to } = period ?? {};
  const within = withinPeriod(period);
  const onDays = withinPeriod({
    ...(from === undefined ? {} : { from: midnight(from) }),
    ...(to === undefined
      ? {}
      : { to: midnight(new Date(to.getTime() - 1), 1) }),
  });
  return (row) => (isPolledSpendRow(row) ? onDays : within)(row.occurredAt);
}

/** The period of the same length that ends where this one begins, moved by whole local days so a day begun is compared with as much of an earlier one. */
export function previousPeriod({ from, to }: StatsPeriod): StatsPeriod {
  const days = eachLocalDay(from, to).length;
  const back = (at: Date): Date => {
    const moved = new Date(at);
    moved.setDate(moved.getDate() - days);
    return moved;
  };
  return { from: back(from), to: back(to) };
}

/** The columns a period is drawn in, a quiet one included: its days, or its weeks from Monday once it is long or when `always` says so. */
export function periodSteps(
  { from, to }: StatsPeriod,
  always?: 'week',
): {
  step: 'day' | 'week';
  /** The first day of each column, oldest first. */
  keys: string[];
  /** The column a moment of the period falls in. */
  keyOf: (at: Date) => string;
} {
  const days = eachLocalDay(from, to);
  if (always !== 'week' && days.length <= DAILY_STEP_MAX_DAYS) {
    return { step: 'day', keys: days, keyOf: localDateKey };
  }
  const columnOf = new Map<string, string>();
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let column = days[0]!;
  for (const day of days) {
    if (cursor.getDay() === MONDAY) {
      column = day;
    }
    columnOf.set(day, column);
    cursor.setDate(cursor.getDate() + 1);
  }
  return {
    step: 'week',
    keys: [...new Set(columnOf.values())],
    keyOf: (at) => {
      const day = localDateKey(at);
      return columnOf.get(day) ?? day;
    },
  };
}
