import { describe, expect, it } from 'vitest';

import { sortRunsForSidebar } from './run-order';
import type { RunStatusKind } from './run-status';

interface Row {
  id: string;
  status: RunStatusKind;
  updatedAt: string;
  lastActivityAt: string | null;
  createdAt: string;
}

function run(
  id: string,
  status: RunStatusKind,
  updatedAt: string,
  createdAt = '2026-01-01T00:00:00.000Z',
  lastActivityAt: string | null = null,
): Row {
  return { id, status, updatedAt, lastActivityAt, createdAt };
}

const statusOf = (row: Row): RunStatusKind => row.status;

function order(rows: Row[]): string[] {
  return sortRunsForSidebar(rows, { statusOf }).map((row) => row.id);
}

describe('sortRunsForSidebar', () => {
  it('orders by LAST ACTIVITY, not by when the row was last written', () => {
    // REPORTED against the archive: every row read "just now", because the
    // pull-request capture pass had re-dated each ROW it scanned. The
    // transcript's own newest row is what says when a thread was worked in.
    const rescannedLongAgo = run(
      'rescanned',
      'completed',
      '2026-09-24T12:00:00.000Z',
      '2026-01-01T00:00:00.000Z',
      '2026-08-01T00:00:00.000Z',
    );
    const workedYesterday = run(
      'yesterday',
      'completed',
      '2026-09-23T12:00:00.000Z',
      '2026-01-01T00:00:00.000Z',
      '2026-09-23T12:00:00.000Z',
    );

    expect(order([rescannedLongAgo, workedYesterday])).toEqual([
      'yesterday',
      'rescanned',
    ]);
  });

  it('puts a thread waiting on an answer above everything, however old', () => {
    // The oldest activity in the list, and still first: the tier outranks
    // recency, which is the whole point of having tiers.
    const rows = [
      run('fresh', 'completed', '2026-03-01T00:00:00.000Z'),
      run('asking', 'needs-input', '2020-01-01T00:00:00.000Z'),
      run('running', 'running', '2026-02-01T00:00:00.000Z'),
    ];
    expect(order(rows)).toEqual(['asking', 'fresh', 'running']);
  });

  it('breaks an activity tie by creation time, never by arrival order', () => {
    const same = '2026-05-01T00:00:00.000Z';
    const rows = [
      run('older', 'completed', same, '2026-01-01T00:00:00.000Z'),
      run('newer', 'completed', same, '2026-02-01T00:00:00.000Z'),
    ];
    expect(order(rows)).toEqual(['newer', 'older']);
    // Reversing the input must not reverse the answer, or the sidebar's order
    // depends on which fetch happened to resolve first.
    expect(order([...rows].reverse())).toEqual(['newer', 'older']);
  });
});
