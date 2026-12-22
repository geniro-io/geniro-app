import { describe, expect, it } from 'vitest';

import type { DayPoint } from './chart-data';
import { dailyMetricOf, TOKENS_TABLE, tokensTip } from './daily-metrics';
import { NOT_MEASURED } from './stats-format';

function day(over: Partial<DayPoint> = {}): DayPoint {
  return {
    date: '2026-11-17',
    label: 'Nov 17',
    title: 'Tuesday, 17 November 2026',
    turns: 4,
    costUsd: 13.2,
    estimatedCostUsd: null,
    inputTokens: 1000,
    outputTokens: 500,
    totalTokens: 1500,
    cumulativeUsd: 13.2,
    cumulativeEstimatedUsd: null,
    threadsCreated: 5,
    pullRequests: 2,
    linesAdded: 120,
    linesRemoved: 30,
    linesPartial: false,
    workedMs: 3_600_000,
    avgWorkedMs: 720_000,
    ...over,
  };
}

const cells = (id: Parameters<typeof dailyMetricOf>[0], point: DayPoint) =>
  dailyMetricOf(id).table.map((column) => [column.header, column.cell(point)]);

describe('the per-day tooltip and table', () => {
  it('reads a day no CLI costed as not measured, never as zero', () => {
    const unpriced = day({ costUsd: null });

    expect(dailyMetricOf('cost').tip(unpriced)).toBe(
      `${NOT_MEASURED} · 5 threads`,
    );
    expect(cells('cost', unpriced)[0]).toEqual(['Spent', NOT_MEASURED]);
  });

  it('reads agent time nobody reported as not measured', () => {
    expect(dailyMetricOf('time').tip(day({ workedMs: null }))).toBe(
      `${NOT_MEASURED} · 5 threads`,
    );
  });

  it('draws lines added and removed with their sign, and a partial day as a lower bound', () => {
    expect(cells('lines', day())).toEqual([
      ['Added', '+120'],
      ['Removed', '−30'],
    ]);
    expect(cells('lines', day({ linesPartial: true }))).toEqual([
      ['Added', 'at least +120'],
      ['Removed', 'at least −30'],
    ]);
    expect(
      cells('lines', day({ linesAdded: null, linesRemoved: null })),
    ).toEqual([
      ['Added', NOT_MEASURED],
      ['Removed', NOT_MEASURED],
    ]);
  });

  it('draws the tokens of a day, a side nobody reported as not measured', () => {
    const point = day({ outputTokens: null });

    expect(TOKENS_TABLE.map((column) => column.cell(point))).toEqual([
      '1k',
      NOT_MEASURED,
    ]);
    expect(tokensTip(day())).toContain('1k');
  });
});
