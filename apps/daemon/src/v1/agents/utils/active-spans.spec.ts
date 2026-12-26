import { describe, expect, it } from 'vitest';

import type { ActiveSpan } from '../chat.types';
import {
  mergeSpans,
  type SpanRow,
  subtractSpans,
  teamClockFrom,
} from './active-spans';

const activeSpansFrom = (rows: readonly SpanRow[]): ActiveSpan[] =>
  teamClockFrom(rows).activeSpans;

const T0 = Date.UTC(2026, 8, 27, 10, 0, 0);
const at = (seconds: number): Date => new Date(T0 + seconds * 1000);

const status = (memberId: string, s: number, value: string): SpanRow => ({
  kind: 'status',
  memberId,
  createdAt: at(s),
  payload: JSON.stringify({ nodeId: memberId, status: value }),
});
const done = (memberId: string, s: number, durationMs?: number): SpanRow => ({
  kind: 'turn_complete',
  memberId,
  createdAt: at(s),
  payload: JSON.stringify(
    durationMs === undefined ? { usage: {} } : { usage: { durationMs } },
  ),
});
const row = (
  kind: string,
  memberId: string,
  s: number,
  payload: Record<string, unknown>,
): SpanRow => ({
  kind,
  memberId,
  createdAt: at(s),
  payload: JSON.stringify(payload),
});
const asked = (memberId: string, s: number, id: string): SpanRow =>
  row('approval_request', memberId, s, { id, toolName: 'ask_user_question' });
const answered = (memberId: string, s: number, id: string): SpanRow =>
  row('approval_verdict', memberId, s, { id, allow: true });
const called = (
  callId: string,
  caller: string,
  callee: string,
  s: number,
  extra: Record<string, unknown> = {},
): SpanRow =>
  row('call_started', caller, s, {
    callId,
    callerNodeId: caller,
    calleeNodeId: callee,
    ...extra,
  });
/** One row of a callee's own turn, under the call it answers. */
const under = (
  callId: string,
  callee: string,
  s: number,
  kind: string,
  payload: Record<string, unknown> = {},
): SpanRow => row(kind, callee, s, { ...payload, callId });
/** A Manager awaiting its Engineer, who asks the user at 20s and is answered at 80s. */
const parkedCall = (between: SpanRow[] = []): SpanRow[] => [
  status('manager', 0, 'running'),
  called('c1', 'manager', 'engineer', 10),
  under('c1', 'engineer', 10, 'status', { status: 'running' }),
  under('c1', 'engineer', 20, 'approval_request', { id: 'q1' }),
  ...between,
  answered('engineer', 80, 'q1'),
  under('c1', 'engineer', 90, 'turn_complete', {
    usage: { durationMs: 30_000 },
  }),
  under('c1', 'engineer', 90, 'status', { status: 'completed' }),
  done('manager', 100, 100_000),
];

describe('teamClockFrom — the working stretches', () => {
  it('merges two agents working at once into ONE stretch — a clock, not a sum', () => {
    // The reported case: a Manager's turn stays open while its Engineer works,
    // so summing the two ran the header's clock at 2 s/s.
    const spans = activeSpansFrom([
      status('manager', 0, 'running'),
      status('engineer', 10, 'running'),
      done('engineer', 70, 60_000),
      done('manager', 100, 100_000),
    ]);

    expect(spans).toEqual([{ startMs: T0, endMs: T0 + 100_000 }]);
  });

  it('counts an open call through the waits between its turns, up to the status that ends it', () => {
    const inCall = (s: number, value: string, extra = {}): SpanRow =>
      row('status', 'engineer', s, {
        nodeId: 'engineer',
        status: value,
        callId: 'call-1',
        ...extra,
      });
    const ended = (s: number): SpanRow =>
      row('turn_complete', 'engineer', s, { usage: null, callId: 'call-1' });

    const spans = activeSpansFrom([
      inCall(0, 'running'),
      ended(10),
      inCall(40, 'running', { offTurn: true }),
      ended(55),
      inCall(80, 'running'),
      ended(90),
      inCall(91, 'completed'),
    ]);

    expect(spans).toEqual([{ startMs: T0, endMs: T0 + 91_000 }]);
  });

  it('measures a turn with no CLI timing from its member’s running row', () => {
    // cursor reports no duration over ACP; without the fallback its stretch
    // would be missing from the clock altogether.
    const spans = activeSpansFrom([status('qa', 5, 'running'), done('qa', 35)]);

    expect(spans).toEqual([{ startMs: T0 + 5000, endMs: T0 + 35_000 }]);
  });

  it('does not lend a FAILED turn’s start to the member’s next turn', () => {
    const spans = activeSpansFrom([
      status('qa', 0, 'running'),
      status('qa', 10, 'failed'),
      status('qa', 100, 'running'),
      done('qa', 130),
    ]);

    expect(spans).toEqual([{ startMs: T0 + 100_000, endMs: T0 + 130_000 }]);
  });

  it.each(['turn_cancelled', 'error'])(
    'counts a turn that ended in %s up to its ending',
    (kind) => {
      const inCall = (k: string, s: number, extra = {}): SpanRow =>
        row(k, 'builder', s, { callId: 'call-1', ...extra });
      const spans = activeSpansFrom([
        inCall('status', 0, { status: 'running' }),
        inCall(kind, 840),
        inCall('status', 840, {
          status: kind === 'error' ? 'failed' : 'cancelled',
        }),
        status('lead', 840, 'running'),
        done('lead', 842, 2000),
      ]);

      expect(spans).toEqual([{ startMs: T0, endMs: T0 + 842_000 }]);
    },
  );

  it('counts what a resumed call had worked before the turn it goes on in ends', () => {
    const resumed = [
      status('builder', 0, 'running'),
      row('turn_cancelled', 'builder', 600, { continues: true }),
      status('builder', 605, 'running'),
    ];
    expect(activeSpansFrom(resumed)).toEqual([
      { startMs: T0, endMs: T0 + 600_000 },
    ]);
    expect(activeSpansFrom([...resumed, done('builder', 630)])).toEqual([
      { startMs: T0, endMs: T0 + 600_000 },
      { startMs: T0 + 605_000, endMs: T0 + 630_000 },
    ]);
  });

  it('leaves out a turn the next boot closed, whose row is dated by the boot', () => {
    expect(
      activeSpansFrom([
        status('builder', 0, 'running'),
        { ...row('error', '', 86_400, { interrupted: true }), memberId: null },
        status('builder', 86_400, 'failed'),
      ]),
    ).toEqual([]);
  });

  it('reaches back by the CLI’s own duration for a turn with no running row', () => {
    expect(activeSpansFrom([done('qa', 100, 30_000)])).toEqual([
      { startMs: T0 + 70_000, endMs: T0 + 100_000 },
    ]);
  });

  it('does not lend an off-turn stretch’s start to the member’s next turn', () => {
    // An off-turn badge (`running`) restored to `completed` writes no
    // `turn_complete`; measured from it, the next turn would cover the idle hour.
    const spans = activeSpansFrom([
      status('engineer', 0, 'running'),
      status('engineer', 30, 'completed'),
      status('engineer', 3600, 'running'),
      done('engineer', 3660, 60_000),
    ]);

    expect(spans).toEqual([{ startMs: T0 + 3_600_000, endMs: T0 + 3_660_000 }]);
  });

  it('keeps each parallel call’s own start when another call of the member ends', () => {
    // One member, two calls at once; the first call's `completed` must not erase
    // the second's start, or the second (no CLI timing) drops off the clock.
    const call = (s: number, kind: string, callId: string, extra = {}) =>
      row(kind, 'qa', s, { memberId: 'qa', callId, ...extra });
    expect(
      activeSpansFrom([
        call(0, 'status', 'c1', { status: 'running' }),
        call(10, 'status', 'c3', { status: 'running' }),
        call(20, 'turn_complete', 'c1', { usage: {} }),
        call(21, 'status', 'c1', { status: 'completed' }),
        call(50, 'turn_complete', 'c3', { usage: {} }),
      ]),
    ).toEqual([{ startMs: T0, endMs: T0 + 50_000 }]);
  });

  it('leaves out a turn nothing measured rather than inventing a stretch', () => {
    expect(activeSpansFrom([done('qa', 30)])).toEqual([]);
  });
});

describe('teamClockFrom — since when the team works', () => {
  const inCall = (
    callId: string,
    s: number,
    kind: string,
    payload: Record<string, unknown> = {},
  ): SpanRow => row(kind, 'engineer', s, { ...payload, callId });
  const running = (callId: string, s: number): SpanRow =>
    inCall(callId, s, 'status', { status: 'running' });
  const settled = (callId: string, s: number): SpanRow[] => [
    inCall(callId, s, 'turn_complete', { usage: { durationMs: 1000 } }),
    inCall(callId, s, 'status', { status: 'completed' }),
  ];

  it('goes on from a member’s other call when one of two parallel calls ends', () => {
    const rows = [
      status('manager', 0, 'running'),
      running('c1', 10),
      running('c2', 20),
      done('manager', 30, 30_000),
      ...settled('c1', 60),
    ];

    expect(teamClockFrom(rows).workingSince).toBe(T0 + 20_000);
    expect(
      teamClockFrom([...rows, ...settled('c2', 90)]).workingSince,
    ).toBeNull();
  });

  it('goes on while an open call waits between its turns, as on a monitor', () => {
    const waiting = [
      running('c1', 0),
      inCall('c1', 40, 'turn_complete', { usage: { durationMs: 40_000 } }),
    ];

    expect(teamClockFrom(waiting)).toEqual({
      activeSpans: [{ startMs: T0, endMs: T0 + 40_000 }],
      pausedSpans: [],
      workingSince: T0 + 40_000,
    });
    expect(
      teamClockFrom([
        ...waiting,
        inCall('c1', 100, 'status', { status: 'completed' }),
      ]),
    ).toEqual({
      activeSpans: [{ startMs: T0, endMs: T0 + 100_000 }],
      pausedSpans: [],
      workingSince: null,
    });
  });

  it('stands once a member’s own turn is over, whatever it left running', () => {
    expect(
      teamClockFrom([
        status('manager', 0, 'running'),
        row('shell_open', 'manager', 5, { id: 'bash_1' }),
        done('manager', 30, 30_000),
      ]).workingSince,
    ).toBeNull();
  });

  it.each([
    ['failed', {}],
    ['cancelled', { continues: true }],
  ])(
    'leaves the downtime out of a waiting call a boot closed as %s',
    (value, extra) => {
      expect(
        teamClockFrom([
          running('c1', 0),
          inCall('c1', 40, 'turn_complete', { usage: null }),
          inCall('c1', 86_400, 'status', { status: value, ...extra }),
        ]),
      ).toEqual({
        activeSpans: [{ startMs: T0, endMs: T0 + 40_000 }],
        pausedSpans: [],
        workingSince: null,
      });
    },
  );

  it('keeps what a call and a turn worked until a daemon was killed, not the downtime, through a second kill', () => {
    const stopped = { datedByStop: true };
    const rows = [
      status('manager', 0, 'running'),
      running('c1', 10),
      inCall('c1', 60, 'status', {
        status: 'cancelled',
        continues: true,
        ...stopped,
      }),
      row('status', 'manager', 60, {
        status: 'cancelled',
        continues: true,
        ...stopped,
      }),
      running('c1', 3_600),
      inCall('c1', 3_630, 'status', { status: 'failed', ...stopped }),
    ];

    expect(teamClockFrom(rows)).toEqual({
      activeSpans: [
        { startMs: T0, endMs: T0 + 60_000 },
        { startMs: T0 + 3_600_000, endMs: T0 + 3_630_000 },
      ],
      pausedSpans: [],
      workingSince: null,
    });
  });

  it('keeps the turn open through a continuation that ends inside it', () => {
    expect(
      teamClockFrom([
        status('manager', 0, 'running'),
        row('turn_complete', 'manager', 30, {
          insideTurn: true,
          usage: { durationMs: 30_000 },
        }),
      ]).workingSince,
    ).toBe(T0 + 30_000);
  });
});

describe('teamClockFrom — waiting on the user', () => {
  it('stops the clock while a card waits on the user and nothing runs in the background', () => {
    // A Manager in `await_agent` and an Engineer parked on a question are two
    // open turns and no work.
    expect(activeSpansFrom(parkedCall())).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  it('keeps counting through a card while a background shell runs', () => {
    expect(
      activeSpansFrom(
        parkedCall([
          row('shell_open', 'engineer', 30, { id: 'call-7', workId: 'b1' }),
          row('shell_info', 'engineer', 50, { id: null, workId: 'b1' }),
        ]),
      ),
    ).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 30_000, endMs: T0 + 50_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  it('closes a shell by its launching call when the settle names no work id', () => {
    expect(
      activeSpansFrom(
        parkedCall([
          row('shell_open', 'engineer', 30, { id: 'call-7', workId: 'b1' }),
          row('shell_info', 'engineer', 50, { id: 'call-7' }),
        ]),
      ),
    ).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 30_000, endMs: T0 + 50_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  it('keeps counting through a card while a background delegate is out', () => {
    expect(
      activeSpansFrom(
        parkedCall([
          row('subagent_info', 'engineer', 25, {
            id: 'd1',
            backgroundOpen: true,
          }),
          row('subagent_info', 'engineer', 40, { id: 'd1', label: 'review' }),
          row('subagent_info', 'engineer', 60, {
            id: 'd1',
            backgroundOpen: true,
            backgroundOutcome: 'completed',
          }),
        ]),
      ),
    ).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 25_000, endMs: T0 + 60_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  it('closes a delegate whose row says `backgroundOpen: false`', () => {
    expect(
      activeSpansFrom(
        parkedCall([
          row('subagent_info', 'engineer', 25, {
            id: 'd1',
            backgroundOpen: true,
          }),
          row('subagent_info', 'engineer', 60, {
            id: 'd1',
            backgroundOpen: false,
          }),
        ]),
      ),
    ).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 25_000, endMs: T0 + 60_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  it('times a re-announced card from its first request', () => {
    expect(
      activeSpansFrom([
        status('qa', 0, 'running'),
        asked('qa', 10, 'q1'),
        asked('qa', 30, 'q1'),
        answered('qa', 40, 'q1'),
        done('qa', 50),
      ]),
    ).toEqual([
      { startMs: T0, endMs: T0 + 10_000 },
      { startMs: T0 + 40_000, endMs: T0 + 50_000 },
    ]);
  });

  it('keeps two members’ cards apart when their per-process ids collide', () => {
    // ACP and codex number requests per process, so two agents can both have
    // card `n:0` open; answering one must not end the other's wait.
    expect(
      activeSpansFrom([
        status('qa', 0, 'running'),
        status('engineer', 0, 'running'),
        asked('qa', 10, 'n:0'),
        asked('engineer', 20, 'n:0'),
        answered('qa', 30, 'n:0'),
        done('qa', 40),
        answered('engineer', 60, 'n:0'),
        done('engineer', 80),
      ]),
    ).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 30_000, endMs: T0 + 40_000 },
      { startMs: T0 + 60_000, endMs: T0 + 80_000 },
    ]);
  });

  it.each([
    [
      'shell',
      row('shell_open', 'engineer', 30, { id: 'call-7', workId: 'b1' }),
    ],
    [
      'delegate',
      row('subagent_info', 'engineer', 30, { id: 'd1', backgroundOpen: true }),
    ],
  ])(
    'keeps counting through a card while a background %s is still out',
    (_, opened) => {
      expect(activeSpansFrom(parkedCall([opened]))).toEqual([
        { startMs: T0, endMs: T0 + 20_000 },
        { startMs: T0 + 30_000, endMs: T0 + 100_000 },
      ]);
    },
  );

  it('ends a card that lost its close at its conversation’s next turn', () => {
    // A verdict delivered after the turn settled writes no row; left open, the
    // card would cut every later stretch of the run.
    expect(
      activeSpansFrom([
        status('qa', 0, 'running'),
        asked('qa', 10, 'q1'),
        done('qa', 20),
        row('status', 'qa', 100, { memberId: 'qa', status: 'running' }),
        done('qa', 160),
      ]),
    ).toEqual([
      { startMs: T0, endMs: T0 + 10_000 },
      { startMs: T0 + 100_000, endMs: T0 + 160_000 },
    ]);
  });

  it('leaves a card open on an off-turn badge of the same conversation', () => {
    expect(
      activeSpansFrom(
        parkedCall([
          under('c1', 'engineer', 40, 'status', {
            status: 'running',
            offTurn: true,
          }),
        ]),
      ),
    ).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  it.each([
    [
      'another member',
      [
        called('c2', 'manager', 'qa', 40),
        under('c2', 'qa', 40, 'status', { status: 'running' }),
        under('c2', 'qa', 60, 'turn_complete', { usage: null }),
        under('c2', 'qa', 60, 'status', { status: 'completed' }),
      ],
    ],
    [
      'another call of the same member',
      [
        called('c2', 'manager', 'engineer', 40),
        under('c2', 'engineer', 40, 'status', { status: 'running' }),
        under('c2', 'engineer', 60, 'turn_complete', { usage: null }),
        under('c2', 'engineer', 60, 'status', { status: 'completed' }),
      ],
    ],
    [
      'another call that waits on its own monitor',
      [
        called('c2', 'manager', 'qa', 40),
        under('c2', 'qa', 40, 'status', { status: 'running' }),
        under('c2', 'qa', 41, 'turn_complete', { usage: null }),
        under('c2', 'qa', 60, 'status', { status: 'completed' }),
      ],
    ],
  ])('counts through a card while %s is under way', (_, working) => {
    expect(activeSpansFrom(parkedCall(working))).toEqual([
      { startMs: T0, endMs: T0 + 20_000 },
      { startMs: T0 + 40_000, endMs: T0 + 60_000 },
      { startMs: T0 + 80_000, endMs: T0 + 100_000 },
    ]);
  });

  describe('a callee’s question the lead puts to the user', () => {
    const relayed = [
      called('c1', 'manager', 'engineer', 0),
      under('c1', 'engineer', 0, 'status', { status: 'running' }),
      row('call_question', 'manager', 10, { callId: 'c1' }),
      status('manager', 12, 'running'),
      asked('manager', 20, 'card'),
    ];
    const other = under('c2', 'engineer', 5, 'status', { status: 'running' });

    it('stands while every member waits for the answer', () => {
      expect(teamClockFrom(relayed).pausedSpans).toEqual([
        { startMs: T0 + 20_000, endMs: Number.POSITIVE_INFINITY },
      ]);
    });

    it('goes on while the callee’s other call works', () => {
      expect(
        teamClockFrom([
          called('c2', 'manager', 'engineer', 0),
          other,
          ...relayed,
        ]).pausedSpans,
      ).toEqual([]);
    });

    it('goes on from the answer to the callee, whatever card is still open', () => {
      expect(
        teamClockFrom([
          ...relayed,
          row('call_answer', 'manager', 25, {
            callId: 'c1',
            message: 'any news?',
            outcome: 'message',
          }),
          row('call_answer', 'manager', 30, {
            callId: 'c1',
            answer: 'CSV',
            outcome: 'answered',
          }),
        ]).pausedSpans,
      ).toEqual([{ startMs: T0 + 20_000, endMs: T0 + 30_000 }]);
    });
  });

  it('stands through a chain of calls when its last callee waits on the user', () => {
    // c3 continues c1's conversation, so the call c4 it makes names c1.
    const chain = [
      status('manager', 0, 'running'),
      called('c1', 'manager', 'engineer', 0),
      under('c1', 'engineer', 0, 'status', { status: 'running' }),
      under('c1', 'engineer', 5, 'turn_complete', { usage: null }),
      under('c1', 'engineer', 5, 'status', { status: 'completed' }),
      called('c3', 'manager', 'engineer', 10, { thread: 'c1' }),
      under('c3', 'engineer', 10, 'status', { status: 'running' }),
      called('c4', 'engineer', 'qa', 15, { callerConversationId: 'c1' }),
      under('c4', 'qa', 15, 'status', { status: 'running' }),
      under('c4', 'qa', 20, 'approval_request', { id: 'q1' }),
    ];

    expect(teamClockFrom(chain).pausedSpans).toEqual([
      { startMs: T0 + 20_000, endMs: Number.POSITIVE_INFINITY },
    ]);
  });

  it('closes a card on `unanswerable` as on a verdict', () => {
    expect(
      activeSpansFrom([
        status('qa', 0, 'running'),
        asked('qa', 10, 'q1'),
        row('unanswerable', 'qa', 40, { id: 'q1' }),
        done('qa', 50),
      ]),
    ).toEqual([
      { startMs: T0, endMs: T0 + 10_000 },
      { startMs: T0 + 40_000, endMs: T0 + 50_000 },
    ]);
  });

  it('stops at a card nobody answered before the turn ended', () => {
    expect(
      activeSpansFrom([
        status('qa', 0, 'running'),
        asked('qa', 10, 'q1'),
        done('qa', 50),
      ]),
    ).toEqual([{ startMs: T0, endMs: T0 + 10_000 }]);
  });

  it('measures from the running row, so a CLI figure that already left out its own card is not cut twice', () => {
    // claude's `durationMs` excludes its own parked stretch; reaching back by
    // it from the end would place the span over the wrong 70 seconds.
    expect(
      activeSpansFrom([
        status('engineer', 0, 'running'),
        asked('engineer', 10, 'q1'),
        answered('engineer', 40, 'q1'),
        done('engineer', 100, 70_000),
      ]),
    ).toEqual([
      { startMs: T0, endMs: T0 + 10_000 },
      { startMs: T0 + 40_000, endMs: T0 + 100_000 },
    ]);
  });
});

describe('subtractSpans', () => {
  it('cuts each stretch out, splitting a span it lands inside', () => {
    expect(
      subtractSpans(
        [
          { startMs: 0, endMs: 100 },
          { startMs: 200, endMs: 300 },
        ],
        [
          { startMs: 20, endMs: 30 },
          { startMs: 90, endMs: 210 },
          { startMs: 250, endMs: Number.POSITIVE_INFINITY },
        ],
      ),
    ).toEqual([
      { startMs: 0, endMs: 20 },
      { startMs: 30, endMs: 90 },
      { startMs: 210, endMs: 250 },
    ]);
  });
});

describe('mergeSpans', () => {
  it('keeps disjoint stretches apart and joins touching ones', () => {
    expect(
      mergeSpans([
        { startMs: 50, endMs: 60 },
        { startMs: 0, endMs: 10 },
        { startMs: 10, endMs: 20 },
      ]),
    ).toEqual([
      { startMs: 0, endMs: 20 },
      { startMs: 50, endMs: 60 },
    ]);
  });
});
