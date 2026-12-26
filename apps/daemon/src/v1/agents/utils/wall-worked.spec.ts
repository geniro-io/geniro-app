import { describe, expect, it } from 'vitest';

import {
  cliTurnDurationMs,
  servedWorkedMs,
  type WallClockRow,
  wallMeasuredTurns,
} from './wall-worked';

let seq = 0;

/** One row of member `a` (or `nodeId`) at `at` ms, in the order written. */
function row(
  kind: string,
  at: number,
  payload: Record<string, unknown> = {},
  memberId: string | null = 'a',
): WallClockRow {
  seq += 1;
  return {
    seq,
    kind,
    memberId,
    role: null,
    createdAt: new Date(at),
    payload: JSON.stringify(payload),
  };
}

const running = (at: number, extra: Record<string, unknown> = {}) =>
  row('status', at, { status: 'running', ...extra });
const settle = (at: number, extra: Record<string, unknown> = {}) =>
  row('turn_complete', at, { usage: null, stopReason: 'end_turn', ...extra });

describe("wallMeasuredTurns — a team's members", () => {
  const nodes = (rows: WallClockRow[]) => wallMeasuredTurns(rows, 'nodes');

  it('measures a turn from its running row to its settle', () => {
    const end = settle(9_000);
    expect(nodes([running(1_000), end])).toEqual([
      { seq: end.seq, memberId: 'a', ms: 8_000 },
    ]);
  });

  it('measures work a callee does by itself inside its open call once, from its off-turn row', () => {
    const first = settle(10_000, { callId: 'call-1' });
    const stretch = settle(55_000, { callId: 'call-1' });
    const rows = [
      running(0, { callId: 'call-1' }),
      first,
      running(40_000, { callId: 'call-1', offTurn: true }),
      stretch,
    ];
    expect(nodes(rows)).toEqual([
      { seq: first.seq, memberId: 'a', ms: 10_000 },
      { seq: stretch.seq, memberId: 'a', ms: 15_000 },
    ]);
  });

  it('subtracts the stretch an approval card parked the turn', () => {
    const end = settle(10_000);
    const rows = [
      running(0),
      row('approval_request', 2_000, { id: 'card-1' }),
      row('approval_verdict', 5_000, { id: 'card-1', allow: true }),
      end,
    ];
    expect(nodes(rows)).toEqual([{ seq: end.seq, memberId: 'a', ms: 7_000 }]);
  });

  it('pairs a verdict that carries no callId with its call conversation card', () => {
    // The executor writes a callee's verdict with no `callId`; keyed by the
    // conversation alone it would never close, and the turn would read as
    // parked from the card to the settle.
    const end = settle(10_000, { callId: 'call-1' });
    const rows = [
      running(0, { callId: 'call-1' }),
      row('approval_request', 2_000, { id: 'card-1', callId: 'call-1' }),
      row('unanswerable', 3_000, { id: 'card-1' }),
      end,
    ];
    expect(nodes(rows)).toEqual([{ seq: end.seq, memberId: 'a', ms: 9_000 }]);
  });

  it('parks a card still open at the settle up to the settle', () => {
    const end = settle(10_000);
    const rows = [
      running(0),
      row('approval_request', 4_000, { id: 'card-1' }),
      end,
    ];
    expect(nodes(rows)).toEqual([{ seq: end.seq, memberId: 'a', ms: 4_000 }]);
  });

  it('leaves a turn its CLI timed to the CLI figure', () => {
    expect(
      nodes([running(0), settle(9_000, { usage: { durationMs: 5_000 } })]),
    ).toEqual([]);
  });

  it('measures two calls of one member interleaved as two turns', () => {
    // Keyed by the member alone, call-2's turn would be measured from call-1's
    // start (0) and read 12s.
    const one = settle(10_000, { callId: 'call-1' });
    const two = settle(12_000, { callId: 'call-2' });
    const rows = [
      running(0, { callId: 'call-1' }),
      running(6_000, { callId: 'call-2' }),
      one,
      two,
    ];
    expect(nodes(rows)).toEqual([
      { seq: one.seq, memberId: 'a', ms: 10_000 },
      { seq: two.seq, memberId: 'a', ms: 6_000 },
    ]);
  });

  it.each(['error', 'turn_cancelled'])(
    'does not measure a turn that ended in %s, and the next turn starts afresh',
    (kind) => {
      const next = settle(30_000);
      const rows = [
        running(0),
        row(kind, 5_000, { message: 'boom' }),
        running(20_000),
        next,
      ];
      expect(nodes(rows)).toEqual([
        { seq: next.seq, memberId: 'a', ms: 10_000 },
      ]);
    },
  );

  it("closes an off-turn stretch on the ending status, so the next turn is not measured from the stretch's start", () => {
    // On ACP the executor answers an off-turn `running` with a `completed`
    // status only when the next turn starts — read through, the next turn
    // would count the idle gap between them (here 60s).
    const end = settle(70_000);
    const rows = [
      running(0, { offTurn: true }),
      row('status', 60_000, { status: 'completed' }),
      running(60_000),
      end,
    ];
    expect(nodes(rows)).toEqual([{ seq: end.seq, memberId: 'a', ms: 10_000 }]);
  });

  it('measures the open turn from a timed continuation inside it, and no second turn for a settle it answered', () => {
    const rows = [
      running(0),
      settle(4_000, { insideTurn: true, usage: { durationMs: 3_000 } }),
      settle(9_000, { answeredByContinuation: true }),
    ];
    expect(nodes(rows)).toEqual([]);
    const later = settle(9_000);
    expect(
      nodes([
        running(0),
        settle(4_000, { insideTurn: true, usage: { durationMs: 3_000 } }),
        later,
      ]),
    ).toEqual([{ seq: later.seq, memberId: 'a', ms: 5_000 }]);
  });

  it('measures a turn a killed daemon left open up to the stop, less its open card, and never one closed by a row dated by the boot', () => {
    const closed = row('status', 60_000, {
      status: 'cancelled',
      continues: true,
      datedByStop: true,
    });
    const rows = [
      running(0),
      row('approval_request', 50_000, { id: 'card-1' }),
      closed,
    ];
    expect(nodes(rows)).toEqual([
      { seq: closed.seq, memberId: 'a', ms: 50_000 },
    ]);
    expect(
      nodes([running(0), row('status', 86_400_000, { status: 'failed' })]),
    ).toEqual([]);
  });

  it('measures nothing for a settle with no start, or a run-level row', () => {
    expect(nodes([settle(9_000)])).toEqual([]);
    expect(
      nodes([
        row('status', 0, { status: 'running' }, null),
        row('turn_complete', 9_000, {}, null),
      ]),
    ).toEqual([]);
  });
});

describe("wallMeasuredTurns — a 1:1 chat's agent", () => {
  const chat = (rows: WallClockRow[]) => wallMeasuredTurns(rows, 'chat');
  /** A chat row: no member, and a role on a message. */
  const chatRow = (
    kind: string,
    at: number,
    payload: Record<string, unknown> = {},
    role: string | null = null,
  ): WallClockRow => ({ ...row(kind, at, payload, null), role });
  const said = (at: number) => chatRow('message', at, {}, 'user');
  const chatSettle = (at: number, extra: Record<string, unknown> = {}) =>
    chatRow('turn_complete', at, { usage: null, ...extra });

  it("measures a turn from the user's message to its settle", () => {
    const end = chatSettle(9_000);
    expect(chat([said(1_000), end])).toEqual([
      { seq: end.seq, memberId: null, ms: 8_000 },
    ]);
  });

  it('does not restart the clock for a message delivered into a running turn', () => {
    const end = chatSettle(10_000);
    expect(chat([said(0), said(6_000), end])).toEqual([
      { seq: end.seq, memberId: null, ms: 10_000 },
    ]);
  });

  it("opens no turn on the agent's own message", () => {
    expect(
      chat([chatRow('message', 0, {}, 'assistant'), chatSettle(9_000)]),
    ).toEqual([]);
  });

  it('subtracts a parked card and leaves a CLI-timed turn to the CLI', () => {
    const end = chatSettle(10_000);
    expect(
      chat([
        said(0),
        chatRow('approval_request', 2_000, { id: 'card-1' }),
        chatRow('approval_verdict', 5_000, { id: 'card-1' }),
        end,
        said(20_000),
        chatSettle(29_000, { usage: { durationMs: 4_000 } }),
      ]),
    ).toEqual([{ seq: end.seq, memberId: null, ms: 7_000 }]);
  });

  it('measures a turn a killed daemon cut off up to the stop its row is dated by', () => {
    const cut = chatRow('error', 45_000, {
      interrupted: true,
      datedByStop: true,
    });
    const next = chatSettle(4_010_000);
    expect(chat([said(0), cut, said(4_000_000), next])).toEqual([
      { seq: cut.seq, memberId: null, ms: 45_000 },
      { seq: next.seq, memberId: null, ms: 10_000 },
    ]);
  });

  it('does not measure a turn that ended in error, one closed by a row dated by the boot included', () => {
    const next = chatSettle(40_000);
    expect(
      chat([
        said(0),
        chatRow('error', 5_000, { interrupted: true }),
        said(30_000),
        next,
      ]),
    ).toEqual([{ seq: next.seq, memberId: null, ms: 10_000 }]);
  });

  it("reads no team member's rows, and the member fold reads no chat rows", () => {
    const rows = [running(0), settle(9_000)];
    expect(chat(rows)).toEqual([]);
    expect(wallMeasuredTurns([said(0), chatSettle(9_000)], 'nodes')).toEqual(
      [],
    );
  });
});

describe('servedWorkedMs', () => {
  it('adds the wall sum to the CLI total, and stays null when neither measured', () => {
    expect(servedWorkedMs(5_000, 3_000)).toBe(8_000);
    expect(servedWorkedMs(null, 3_000)).toBe(3_000);
    expect(servedWorkedMs(5_000, undefined)).toBe(5_000);
    expect(servedWorkedMs(null, null)).toBeNull();
  });

  it('takes the card time out of the CLI total before adding the wall sum', () => {
    expect(servedWorkedMs(5_000, 3_000, { heldMs: 2_000 })).toBe(6_000);
    expect(servedWorkedMs(5_000, undefined, { heldMs: 2_000 })).toBe(3_000);
    expect(servedWorkedMs(null, 3_000, { heldMs: 2_000 })).toBe(3_000);
  });

  it('never goes below zero when the card time exceeds the CLI total', () => {
    expect(servedWorkedMs(1_000, undefined, { heldMs: 4_000 })).toBe(0);
    expect(servedWorkedMs(1_000, 500, { heldMs: 4_000 })).toBe(500);
  });

  it('is unchanged when no card time is given', () => {
    expect(servedWorkedMs(5_000, 3_000)).toBe(8_000);
    expect(servedWorkedMs(5_000, 3_000, { heldMs: null })).toBe(8_000);
    expect(servedWorkedMs(null, null, { heldMs: 2_000 })).toBeNull();
  });

  it("adds a failed or stopped turn's own time, less what cards held of it", () => {
    expect(
      servedWorkedMs(5_000, 1_000, { unfinishedMs: 2_000, heldMs: 500 }),
    ).toBe(7_500);
    expect(servedWorkedMs(null, null, { unfinishedMs: 2_000 })).toBe(2_000);
    expect(servedWorkedMs(null, null, { unfinishedMs: 0 })).toBeNull();
  });
});

describe('cliTurnDurationMs', () => {
  it('takes a finite non-negative figure, zero included, and nothing else', () => {
    expect(cliTurnDurationMs({ usage: { durationMs: 0 } })).toBe(0);
    expect(cliTurnDurationMs({ usage: { durationMs: 1_500 } })).toBe(1_500);
    expect(cliTurnDurationMs({ usage: { durationMs: -1 } })).toBeNull();
    expect(cliTurnDurationMs({ usage: { durationMs: '5' } })).toBeNull();
    expect(cliTurnDurationMs({ usage: null })).toBeNull();
  });
});
