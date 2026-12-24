import { firstIndexWhere } from './first-index-where';

/** One row a lane wrote: when, its seq, and the call it is drawn in, null when not stamped yet. */
export interface LaneRow {
  at: number;
  seq: number;
  inCall: string | null;
}

/**
 * One lane's rows in seq order, searched by time. Two writers can store rows
 * out of the order of their times, so a search goes by the running bounds:
 * `latest` is the greatest time up to a row, `earliest` the least from it on.
 */
export interface Lane {
  rows: readonly LaneRow[];
  latest: readonly number[];
  earliest: readonly number[];
}

export function laneOf(rows: readonly LaneRow[]): Lane {
  const times = rows.map((row) => row.at);
  const latest: number[] = [];
  let most = Number.NEGATIVE_INFINITY;
  for (const at of times) {
    most = Math.max(most, at);
    latest.push(most);
  }
  const earliest = new Array<number>(times.length);
  let least = Number.POSITIVE_INFINITY;
  for (let index = times.length - 1; index >= 0; index -= 1) {
    least = Math.min(least, times[index]!);
    earliest[index] = least;
  }
  return { rows, latest, earliest };
}

function firstIndexFrom({ latest }: Lane, atMs: number): number {
  return firstIndexWhere(latest.length, (index) => latest[index]! >= atMs);
}

/** The row just ahead of the lane's first one written at `atMs` or later, or null when none is. */
export function lastRowBefore(lane: Lane, atMs: number): LaneRow | null {
  return lane.rows[firstIndexFrom(lane, atMs) - 1] ?? null;
}

/**
 * The lane's first row written inside `[startMs, endMs]` in the conversation
 * `inCall` (`''` for the member's own flow), or null when none is. A row not
 * stamped with its call yet counts.
 */
export function firstRowWithin(
  lane: Lane,
  startMs: number,
  endMs: number,
  inCall: string,
): LaneRow | null {
  const { rows, earliest } = lane;
  for (
    let index = firstIndexFrom(lane, startMs);
    index < rows.length && earliest[index]! <= endMs;
    index += 1
  ) {
    const row = rows[index]!;
    if (
      row.at >= startMs &&
      row.at <= endMs &&
      (row.inCall === null || row.inCall === inCall)
    ) {
      return row;
    }
  }
  return null;
}
