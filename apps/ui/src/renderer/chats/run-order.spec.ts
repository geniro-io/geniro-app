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

  it('keeps a working thread where its last bump put it, however new its output', () => {
    const asked = {
      ...run(
        'asked',
        'running',
        '',
        '2026-01-01T00:00:00.000Z',
        '2026-09-01T00:00:09.000Z',
      ),
      bumpedAt: '2026-09-01T00:00:05.000Z',
    };
    const chattering = {
      ...run(
        'chattering',
        'running',
        '',
        '2026-01-01T00:00:00.000Z',
        '2026-09-01T00:00:10.000Z',
      ),
      bumpedAt: '2026-09-01T00:00:01.000Z',
    };

    expect(order([chattering, asked])).toEqual(['asked', 'chattering']);
  });

  it('falls back to the row\u2019s own time for a run with no transcript yet', () => {
    expect(
      order([
        run('older', 'completed', '2026-09-01T00:00:00.000Z'),
        run('newer', 'completed', '2026-09-02T00:00:00.000Z'),
      ]),
    ).toEqual(['newer', 'older']);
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

  it('orders by last activity inside a tier — a thread just written in leads', () => {
    // `updatedAt` is the daemon's own write to the run row, and writing a
    // message flips that row to `running`, so this is what brings a thread up.
    const rows = [
      run('stale', 'completed', '2026-01-01T00:00:00.000Z'),
      run('just-wrote', 'running', '2026-05-01T00:00:00.000Z'),
      run('yesterday', 'completed', '2026-04-30T00:00:00.000Z'),
    ];
    expect(order(rows)).toEqual(['just-wrote', 'yesterday', 'stale']);
  });

  it('does NOT float a running thread — it rises on activity like any other', () => {
    // Running is not "needs attention": nothing is being asked of the user. A
    // tier for it would pin every background job above the conversation the
    // user is actually reading.
    const rows = [
      run('running-old', 'running', '2026-01-01T00:00:00.000Z'),
      run('done-new', 'completed', '2026-05-01T00:00:00.000Z'),
    ];
    expect(order(rows)).toEqual(['done-new', 'running-old']);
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

  it('does not mutate the array it was given', () => {
    const rows = [
      run('a', 'completed', '2026-01-01T00:00:00.000Z'),
      run('b', 'needs-input', '2026-02-01T00:00:00.000Z'),
    ];
    sortRunsForSidebar(rows, { statusOf });
    expect(rows.map((row) => row.id)).toEqual(['a', 'b']);
  });
});
