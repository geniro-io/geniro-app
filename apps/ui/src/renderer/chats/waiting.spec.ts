import { describe, expect, it } from 'vitest';

import type { RunStatusKind } from './run-status';
import {
  nextWaiting,
  owedCount,
  owedRunIds,
  rankByUrgency,
  waitCounts,
  type WaitReading,
  waitReadings,
  waitsOnUser,
  waitStateOf,
} from './waiting';

interface Row {
  id: string;
  status: RunStatusKind;
  attentionAt: string | null;
  lastActivityAt: string | null;
  updatedAt: string;
}

function row(
  id: string,
  status: RunStatusKind,
  attentionAt: string | null,
  updatedAt = '2026-01-01T00:00:00.000Z',
): Row {
  return { id, status, attentionAt, lastActivityAt: null, updatedAt };
}

function readings(rows: Row[], unseen: string[] = []): WaitReading[] {
  return waitReadings(rows, {
    statusOf: (run) => run.status,
    unseen: new Set(unseen),
  });
}

describe('waitStateOf', () => {
  it('reads an open card as asking, whatever the unread mark says', () => {
    expect(waitStateOf({ status: 'needs-input', unseen: false })).toBe(
      'asking',
    );
    expect(waitStateOf({ status: 'needs-input', unseen: true })).toBe('asking');
  });

  it('reads a failure as news only while it is unseen', () => {
    expect(waitStateOf({ status: 'failed', unseen: true })).toBe('failed');
    expect(waitStateOf({ status: 'failed', unseen: false })).toBeNull();
  });

  it('reads an unseen ending as an unseen reply, and a seen one as nothing', () => {
    expect(waitStateOf({ status: 'completed', unseen: true })).toBe('unseen');
    expect(waitStateOf({ status: 'completed', unseen: false })).toBeNull();
  });

  it('reads a thread that is working again as working, over an older unread reply', () => {
    expect(waitStateOf({ status: 'running', unseen: true })).toBe('working');
    expect(waitStateOf({ status: 'held', unseen: true })).toBe('working');
  });

  it('reads a standing flag as deciding over the work its thread left running, and a question over it', () => {
    for (const status of ['running', 'held', 'monitoring'] as const) {
      expect(
        waitStateOf({
          status,
          unseen: false,
          board: 'decision',
          flagged: true,
        }),
      ).toBe('deciding');
    }
    expect(
      waitStateOf({
        status: 'needs-input',
        unseen: false,
        board: 'decision',
        flagged: true,
      }),
    ).toBe('asking');
  });

  it('reads a decision with no flag standing as working once its thread works again', () => {
    expect(
      waitStateOf({ status: 'running', unseen: false, board: 'decision' }),
    ).toBe('working');
  });

  it('reads running and held as working, and pending as nothing', () => {
    expect(waitStateOf({ status: 'running', unseen: false })).toBe('working');
    expect(waitStateOf({ status: 'held', unseen: false })).toBe('working');
    expect(waitStateOf({ status: 'pending', unseen: false })).toBeNull();
  });
});

describe('waitReadings', () => {
  it('ranks asking > failed > unseen > working, oldest wait first within one', () => {
    const ranked = readings(
      [
        row('working', 'running', null, '2026-01-01T00:00:01.000Z'),
        row('unseen-new', 'completed', '2026-01-01T00:05:00.000Z'),
        row('unseen-old', 'completed', '2026-01-01T00:01:00.000Z'),
        row('failed', 'failed', '2026-01-01T00:09:00.000Z'),
        row('asking-new', 'needs-input', '2026-01-01T00:08:00.000Z'),
        row('asking-old', 'needs-input', '2026-01-01T00:02:00.000Z'),
        row('idle', 'completed', '2026-01-01T00:00:00.000Z'),
      ],
      ['unseen-new', 'unseen-old', 'failed'],
    );
    expect(ranked.map((reading) => reading.runId)).toEqual([
      'asking-old',
      'asking-new',
      'failed',
      'unseen-old',
      'unseen-new',
      'working',
    ]);
  });

  it.each([
    [
      'attentionAt',
      '2026-03-01T00:00:00.000Z',
      '2026-03-02T00:00:00.000Z',
      '2026-03-01T00:00:00.000Z',
    ],
    [
      'the last activity',
      null,
      '2026-03-02T00:00:00.000Z',
      '2026-03-02T00:00:00.000Z',
    ],
    ['the row update', null, null, '2026-03-03T00:00:00.000Z'],
  ] as const)(
    'dates a wait by %s when that is the first moment the row has',
    (_, attentionAt, lastActivityAt, expected) => {
      const [reading] = readings([
        {
          ...row('a', 'running', attentionAt, '2026-03-03T00:00:00.000Z'),
          lastActivityAt,
        },
      ]);
      expect(reading?.since).toBe(expected);
    },
  );
});

describe('rankByUrgency', () => {
  it('keeps the incoming order inside a state when nothing dates the items', () => {
    const nodes = [
      { id: 'done', status: 'completed' as const },
      { id: 'run-1', status: 'running' as const },
      { id: 'ask', status: 'needs-input' as const },
      { id: 'run-2', status: 'running' as const },
    ];
    expect(
      rankByUrgency(nodes, (node) =>
        waitStateOf({ status: node.status, unseen: false }),
      ).map((node) => node.id),
    ).toEqual(['ask', 'run-1', 'run-2', 'done']);
  });
});

describe('nextWaiting', () => {
  const ranked = readings(
    [
      row('approval', 'needs-input', '2026-01-01T00:01:00.000Z'),
      row('reply', 'completed', '2026-01-01T00:02:00.000Z'),
      row('busy', 'running', null),
    ],
    ['reply'],
  );
  const at = (runId: string): WaitReading =>
    ranked.find((reading) => reading.runId === runId)!;

  it('opens the longest wait first when nothing was jumped to', () => {
    expect(nextWaiting(ranked, null)?.runId).toBe('approval');
  });

  it('moves to the next wait on each press and wraps round', () => {
    expect(nextWaiting(ranked, at('approval'))?.runId).toBe('reply');
    expect(nextWaiting(ranked, at('reply'))?.runId).toBe('approval');
  });

  it('goes on past a reply that opening it took out of the queue', () => {
    // Asking A, then unread B and C. Opening B sees it, so B is gone from the
    // next reading: the cycle must continue to C, not start again at A.
    const before = readings(
      [
        row('a', 'needs-input', '2026-01-01T00:01:00.000Z'),
        row('b', 'completed', '2026-01-01T00:02:00.000Z'),
        row('c', 'completed', '2026-01-01T00:03:00.000Z'),
      ],
      ['b', 'c'],
    );
    const opened = before.find((reading) => reading.runId === 'b')!;
    const after = readings(
      [
        row('a', 'needs-input', '2026-01-01T00:01:00.000Z'),
        row('b', 'completed', '2026-01-01T00:02:00.000Z'),
        row('c', 'completed', '2026-01-01T00:03:00.000Z'),
      ],
      ['c'],
    );
    expect(nextWaiting(after, opened)?.runId).toBe('c');
  });

  it('goes on to a reply whose wait began at the same moment as the last one', () => {
    const same = '2026-01-01T00:02:00.000Z';
    const before = readings(
      [
        row('a', 'needs-input', '2026-01-01T00:01:00.000Z'),
        row('b', 'completed', same),
        row('c', 'completed', same),
      ],
      ['b', 'c'],
    );
    const opened = before.find((reading) => reading.runId === 'b')!;
    const after = before.filter((reading) => reading.runId !== 'b');
    expect(before.map((reading) => reading.runId)).toEqual(['a', 'b', 'c']);
    expect(nextWaiting(after, opened)?.runId).toBe('c');
  });

  it('wraps to the head when nothing is ranked after the last jump', () => {
    const gone: WaitReading = {
      runId: 'seen',
      state: 'unseen',
      since: '2026-01-01T09:00:00.000Z',
    };
    expect(nextWaiting(ranked, gone)?.runId).toBe('approval');
  });

  it('never lands on a thread that is only working', () => {
    const working = readings([row('busy', 'running', null)]);
    expect(nextWaiting(working, null)).toBeNull();
  });
});

describe('waitCounts', () => {
  it('counts each wait on the user and leaves working out', () => {
    expect(
      waitCounts(
        readings(
          [
            row('a', 'needs-input', '2026-01-01T00:00:00.000Z'),
            row('b', 'failed', '2026-01-01T00:00:00.000Z'),
            row('c', 'completed', '2026-01-01T00:00:00.000Z'),
            row('d', 'completed', '2026-01-01T00:00:00.000Z'),
            row('e', 'running', null),
          ],
          ['b', 'c', 'd'],
        ),
      ),
    ).toEqual({ asking: 1, deciding: 0, failed: 1, unseen: 2 });
  });
});

describe('owedCount', () => {
  const mixed = (): WaitReading[] =>
    readings(
      [
        row('ask', 'needs-input', '2026-01-01T00:00:00.000Z'),
        row('failed', 'failed', '2026-01-01T00:00:00.000Z'),
        row('reply', 'completed', '2026-01-01T00:00:00.000Z'),
        row('busy', 'running', null),
        row('seen', 'completed', '2026-01-01T00:00:00.000Z'),
      ],
      ['failed', 'reply'],
    );

  it('counts every wait on the user and leaves working and seen threads out', () => {
    expect(owedCount(mixed())).toBe(3);
  });

  it('is the figure the title bar’s per-state counts add up to', () => {
    const counts = waitCounts(mixed());
    expect(owedCount(mixed())).toBe(
      Object.values(counts).reduce((sum, count) => sum + count, 0),
    );
  });

  it('is zero when nothing waits on the user', () => {
    expect(owedCount(readings([row('busy', 'running', null)]))).toBe(0);
  });
});

describe('a thread the user owes something to', () => {
  const owesUser = (reading: {
    status: RunStatusKind;
    unseen: boolean;
  }): boolean => {
    const state = waitStateOf(reading);
    return state !== null && waitsOnUser(state);
  };

  it('is true for a thread with a question or approval card open, read or not', () => {
    expect(owesUser({ status: 'needs-input', unseen: false })).toBe(true);
    expect(owesUser({ status: 'needs-input', unseen: true })).toBe(true);
  });

  it('is false for a working thread, even one with an unread reply', () => {
    expect(owesUser({ status: 'running', unseen: true })).toBe(false);
    expect(owesUser({ status: 'held', unseen: true })).toBe(false);
  });

  it('is true for a failure only while nobody has seen it', () => {
    expect(owesUser({ status: 'failed', unseen: true })).toBe(true);
    expect(owesUser({ status: 'failed', unseen: false })).toBe(false);
  });

  it('is true for an unread ending and false for a seen one', () => {
    expect(owesUser({ status: 'completed', unseen: true })).toBe(true);
    expect(owesUser({ status: 'completed', unseen: false })).toBe(false);
  });

  it('is false for a thread with nothing pending', () => {
    expect(owesUser({ status: 'pending', unseen: false })).toBe(false);
  });
});

describe('owedRunIds', () => {
  it('holds the ids of the threads that wait on the user, and no working one', () => {
    const ranked = readings(
      [
        row('ask', 'needs-input', '2026-01-01T00:00:00.000Z'),
        row('failed', 'failed', '2026-01-01T00:00:00.000Z'),
        row('reply', 'completed', '2026-01-01T00:00:00.000Z'),
        row('seen', 'completed', '2026-01-01T00:00:00.000Z'),
        row('busy', 'running', null),
        row('busy-unread', 'running', null),
      ],
      ['failed', 'reply', 'busy-unread'],
    );
    expect(owedRunIds(ranked)).toEqual(new Set(['ask', 'failed', 'reply']));
  });

  it('is empty when nothing waits on the user', () => {
    expect(owedRunIds(readings([row('busy', 'running', null)]))).toEqual(
      new Set(),
    );
  });
});

describe('a thread its Inbox card waits on', () => {
  const rows = [
    row('decide', 'completed', '2026-01-01T00:02:00.000Z'),
    row('broke', 'failed', '2026-01-01T00:03:00.000Z'),
    row('asks', 'needs-input', '2026-01-01T00:01:00.000Z'),
    row('again', 'running', '2026-01-01T00:04:00.000Z'),
  ];
  const boardWaits = new Map([
    ['decide', 'decision'],
    ['broke', 'failed'],
    ['again', 'decision'],
  ] as const);

  it('waits on the user while its decision is open, and on a seen failure until it is retried or archived', () => {
    const ranked = waitReadings(rows, {
      statusOf: (run) => run.status,
      unseen: new Set(),
      boardWaits,
    });

    expect(ranked.map(({ runId, state }) => [runId, state])).toEqual([
      ['asks', 'asking'],
      ['decide', 'deciding'],
      ['broke', 'failed'],
      ['again', 'working'],
    ]);
    expect([...owedRunIds(ranked)].sort()).toEqual(['asks', 'broke', 'decide']);
    expect(waitCounts(ranked)).toEqual({
      asking: 1,
      deciding: 1,
      failed: 1,
      unseen: 0,
    });
  });

  it('waits on nothing once its card no longer waits', () => {
    const ranked = waitReadings(rows.slice(0, 2), {
      statusOf: (run) => run.status,
      unseen: new Set(),
    });

    expect(owedCount(ranked)).toBe(0);
  });
});
