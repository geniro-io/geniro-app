import { describe, expect, it } from 'vitest';

import {
  firstRowWithin,
  laneOf,
  type LaneRow,
  lastRowBefore,
} from './lane-rows';

function row(seq: number, at: number, inCall: string | null = ''): LaneRow {
  return { seq, at, inCall };
}

describe('firstRowWithin', () => {
  it('takes the first row of the conversation inside the stretch, both ends included', () => {
    const lane = laneOf([
      row(1, 10),
      row(2, 20, 'call-1'),
      row(3, 20),
      row(4, 30),
    ]);

    expect(firstRowWithin(lane, 20, 30, '')?.seq).toBe(3);
    expect(firstRowWithin(lane, 20, 30, 'call-1')?.seq).toBe(2);
    expect(firstRowWithin(lane, 30, 30, '')?.seq).toBe(4);
    expect(firstRowWithin(lane, 11, 19, '')).toBeNull();
    expect(firstRowWithin(laneOf([]), 0, 99, '')).toBeNull();
  });

  it('counts a row not stamped with its call yet', () => {
    const lane = laneOf([row(1, 10, null)]);

    expect(firstRowWithin(lane, 0, 20, 'call-1')?.seq).toBe(1);
  });

  it('answers as a walk over every row does when rows are out of the order of their times', () => {
    // Deterministic, and dense enough that most stretches hold a misplaced row.
    const at = (index: number) => index * 3 + ((index * 7919) % 23) - 11;
    const rows = Array.from({ length: 300 }, (_, index) =>
      row(index, at(index), index % 4 === 0 ? 'call-1' : ''),
    );
    const lane = laneOf(rows);

    for (let start = -20; start < 920; start += 7) {
      for (const length of [0, 5, 40, 900]) {
        const end = start + length;
        for (const inCall of ['', 'call-1', 'call-2']) {
          expect(firstRowWithin(lane, start, end, inCall)).toBe(
            rows.find(
              (held) =>
                held.at >= start && held.at <= end && held.inCall === inCall,
            ) ?? null,
          );
        }
      }
      const next = rows.findIndex((held) => held.at >= start);
      expect(lastRowBefore(lane, start)).toBe(
        rows[(next === -1 ? rows.length : next) - 1] ?? null,
      );
    }
  });
});

describe('lastRowBefore', () => {
  it('takes the row just ahead of the first one written at the moment or later', () => {
    const lane = laneOf([row(1, 10), row(2, 20), row(3, 20), row(4, 30)]);

    expect(lastRowBefore(lane, 20)?.seq).toBe(1);
    expect(lastRowBefore(lane, 99)?.seq).toBe(4);
    expect(lastRowBefore(lane, 10)).toBeNull();
  });
});
