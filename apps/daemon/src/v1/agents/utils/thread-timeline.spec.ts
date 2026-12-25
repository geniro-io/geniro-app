import { describe, expect, it } from 'vitest';

import type { TimelineSpans, ToolCallTime } from '../chat.types';
import { foldThreadTimeline, pairToolCalls } from './thread-timeline';

const T0 = Date.parse('2026-10-14T10:00:00.000Z');
const s = (seconds: number): number => T0 + seconds * 1000;
const iso = (seconds: number): string => new Date(s(seconds)).toISOString();

function tool(
  seq: number,
  kind: ToolCallTime['kind'],
  toolId: string,
  seconds: number,
  memberId: string | null = 'lead',
  name: string | null = 'Bash',
  isError = false,
  delegate = false,
): ToolCallTime {
  return {
    seq,
    kind,
    memberId,
    inCall: null,
    at: s(seconds),
    toolId,
    name,
    isError,
    delegate,
  };
}

/** The chain a walk over every stretch at each step finds: whichever ended last before the cursor. */
function lastFinishers(
  work: readonly (readonly [number, number])[],
  to: number,
): [number, number][] {
  const chain: [number, number][] = [];
  let cursor = to;
  for (;;) {
    const now = cursor;
    const [best] = work
      .filter(([start]) => start < now)
      .sort((a, b) => Math.min(b[1], now) - Math.min(a[1], now) || a[0] - b[0]);
    if (best === undefined) {
      return chain.reverse();
    }
    chain.push([best[0], Math.min(best[1], now) - best[0]]);
    cursor = best[0];
  }
}

describe('foldThreadTimeline over overlapping members', () => {
  it('follows the same critical path a walk over every stretch does', () => {
    const work = Array.from({ length: 240 }, (_, at) => {
      const start = (at * 7919) % 2_000;
      return [start, start + 1 + ((at * 104_729) % 90)] as const;
    });

    const { criticalPath } = foldThreadTimeline(
      {
        from: s(0),
        to: s(2_200),
        turns: work.map(([start, end], at) => ({
          memberId: `member-${at}`,
          startedAt: iso(start),
          durationMs: (end - start) * 1000,
          timingSource: 'cli' as const,
          outcome: 'completed' as const,
        })),
        calls: [],
        waits: [],
      },
      [],
    );

    expect(
      criticalPath
        .filter((segment) => segment.kind === 'work')
        .map((segment) => [
          (segment.startMs - T0) / 1000,
          segment.durationMs / 1000,
        ]),
    ).toEqual(lastFinishers(work, 2_200));
  });
});

describe('pairToolCalls', () => {
  it('times each call to the result carrying its id, whatever order they finish in', () => {
    const spans = pairToolCalls(
      [
        tool(1, 'tool_call', 'a', 0),
        tool(2, 'tool_call', 'b', 1),
        tool(3, 'tool_result', 'b', 4),
        tool(4, 'tool_result', 'a', 10),
      ],
      s(10),
      false,
    );

    expect(
      spans.map((span) => [span.seq, span.resultSeq, span.durationMs]),
    ).toEqual([
      [1, 4, 10_000],
      [2, 3, 3_000],
    ]);
  });

  it('runs an unanswered call to the last row only while the run works', () => {
    const rows = [tool(1, 'tool_call', 'a', 0)];

    expect(pairToolCalls(rows, s(30), true)[0]).toMatchObject({
      durationMs: 30_000,
      open: true,
    });
    expect(pairToolCalls(rows, s(30), false)[0]).toMatchObject({
      durationMs: null,
      open: false,
    });
  });

  it('marks a call failed only when its own result came back as an error', () => {
    const spans = pairToolCalls(
      [
        tool(1, 'tool_call', 'a', 0),
        tool(2, 'tool_call', 'b', 1),
        tool(3, 'tool_result', 'b', 2, 'lead', null, true),
        tool(4, 'tool_result', 'a', 3),
      ],
      s(3),
      false,
    );

    expect(spans.map((span) => [span.seq, span.failed])).toEqual([
      [1, false],
      [2, true],
    ]);
  });
});

describe('foldThreadTimeline', () => {
  /**
   * lead works 0-10, calls two workers in parallel (10-40), and asks the user
   * a question 45-65 before finishing at 80. worker-a takes 10-25, worker-b
   * 10-38 — so b, not a, is on the critical path.
   */
  const spans: TimelineSpans = {
    from: s(0),
    to: s(80),
    turns: [
      { memberId: 'lead', startedAt: iso(0), durationMs: 80_000 },
      { memberId: 'worker-a', startedAt: iso(10), durationMs: 15_000 },
      { memberId: 'worker-b', startedAt: iso(10), durationMs: 28_000 },
    ],
    calls: [
      {
        callerMemberId: 'lead',
        calleeMemberId: 'worker-a',
        mode: 'sync',
        startedAt: iso(10),
        durationMs: 16_000,
      },
      {
        callerMemberId: 'lead',
        calleeMemberId: 'worker-b',
        mode: 'sync',
        startedAt: iso(10),
        durationMs: 30_000,
      },
    ],
    waits: [{ memberId: 'lead', startedAt: iso(45), durationMs: 20_000 }],
  };

  it("splits each member's turn time into its own work, callee waits and user waits", () => {
    const timeline = foldThreadTimeline(spans, []);
    const lead = timeline.nodes.find((node) => node.memberId === 'lead');

    expect(lead).toMatchObject({
      inTurnsMs: 80_000,
      waitingOnCalleeMs: 30_000,
      waitingOnUserMs: 20_000,
      busyMs: 30_000,
    });
    expect(timeline.wallMs).toBe(80_000);
    expect(timeline.waitingOnUserMs).toBe(20_000);
  });

  it('puts the slower of two parallel calls on the critical path, and the user wait beside it', () => {
    const timeline = foldThreadTimeline(spans, []);

    expect(
      timeline.criticalPath.map((segment) => [
        segment.kind,
        segment.memberId,
        segment.durationMs,
      ]),
    ).toEqual([
      ['work', 'lead', 10_000],
      ['work', 'worker-b', 28_000],
      ['idle', null, 2_000],
      ['work', 'lead', 5_000],
      ['waiting_on_user', null, 20_000],
      ['work', 'lead', 15_000],
    ]);
    expect(timeline.criticalPathMs).toBe(58_000);
    expect(timeline.sinks).toEqual([
      { memberId: 'lead', ms: 30_000 },
      { memberId: 'worker-b', ms: 28_000 },
    ]);
  });

  it('totals tool time per member and tool, longest first', () => {
    const timeline = foldThreadTimeline(
      spans,
      pairToolCalls(
        [
          tool(1, 'tool_call', 'a', 1, 'lead', 'Read'),
          tool(2, 'tool_result', 'a', 2, 'lead'),
          tool(3, 'tool_call', 'b', 11, 'worker-b', 'Bash'),
          tool(4, 'tool_result', 'b', 31, 'worker-b'),
          tool(5, 'tool_call', 'c', 32, 'worker-b', 'Bash'),
          tool(6, 'tool_result', 'c', 35, 'worker-b', null, true),
        ],
        s(80),
        false,
      ),
    );

    expect(timeline.toolTotals[0]).toEqual({
      memberId: 'worker-b',
      name: 'Bash',
      delegate: false,
      calls: 2,
      totalMs: 23_000,
      maxMs: 20_000,
      failed: 1,
    });
    expect(
      timeline.nodes.find((node) => node.memberId === 'worker-b'),
    ).toMatchObject({ toolCalls: 2, toolMs: 23_000 });
  });

  it('counts a member’s sub-agent tool calls apart from its own', () => {
    const timeline = foldThreadTimeline(
      {
        from: s(0),
        to: s(60),
        turns: [{ memberId: 'lead', startedAt: iso(0), durationMs: 60_000 }],
        calls: [],
        waits: [],
      },
      pairToolCalls(
        [
          tool(1, 'tool_call', 'a', 1, 'lead', 'Read'),
          tool(2, 'tool_result', 'a', 3, 'lead'),
          tool(3, 'tool_call', 'b', 5, 'lead', 'Read', false, true),
          tool(4, 'tool_result', 'b', 15, 'lead'),
          tool(5, 'tool_call', 'c', 16, 'lead', 'Read', false, true),
          tool(6, 'tool_result', 'c', 17, 'lead'),
        ],
        s(60),
        false,
      ),
    );

    expect(timeline.nodes[0]).toMatchObject({
      toolCalls: 1,
      delegateToolCalls: 2,
      toolMs: 2_000,
      delegateToolMs: 11_000,
    });
    // Own and sub-agents' calls of one tool are separate rows, each timed alone.
    expect(
      timeline.toolTotals.map(({ name, delegate, calls, totalMs }) => ({
        name,
        delegate,
        calls,
        totalMs,
      })),
    ).toEqual([
      { name: 'Read', delegate: true, calls: 2, totalMs: 11_000 },
      { name: 'Read', delegate: false, calls: 1, totalMs: 2_000 },
    ]);
  });
});

describe('thread timeline edge cases', () => {
  it('holds a caller on a call recorded with no mode, and never on an async one', () => {
    // TWIN of the renderer's `blocksCaller`: an older build wrote no mode,
    // and both sides read that as a call the caller waited on.
    const timeline = foldThreadTimeline(
      {
        from: s(0),
        to: s(60),
        turns: [{ memberId: 'lead', startedAt: iso(0), durationMs: 60_000 }],
        calls: [
          {
            callerMemberId: 'lead',
            calleeMemberId: 'worker',
            mode: null,
            startedAt: iso(10),
            durationMs: 20_000,
          },
          {
            callerMemberId: 'lead',
            calleeMemberId: 'other',
            mode: 'async',
            startedAt: iso(30),
            durationMs: 20_000,
          },
        ],
        waits: [],
      },
      [],
    );

    expect(
      timeline.nodes.find((node) => node.memberId === 'lead')
        ?.waitingOnCalleeMs,
    ).toBe(20_000);
  });

  it('never reports a critical path longer than the wall clock', () => {
    // The first turn reaches BACK from its turn_complete by the CLI's own
    // duration, so it can start before the run's first row.
    const timeline = foldThreadTimeline(
      {
        from: s(0),
        to: s(10),
        turns: [{ memberId: null, startedAt: iso(-50), durationMs: 60_000 }],
        calls: [],
        waits: [],
      },
      [],
    );

    expect(timeline.criticalPathMs).toBe(10_000);
    expect(timeline.criticalPath[0]?.startMs).toBe(s(0));
  });

  it('pairs a tool id two members both used within each member only', () => {
    const spans = pairToolCalls(
      [
        tool(1, 'tool_call', 'call_1', 0, 'a'),
        tool(2, 'tool_call', 'call_1', 1, 'b'),
        tool(3, 'tool_result', 'call_1', 5, 'a'),
        tool(4, 'tool_result', 'call_1', 30, 'b'),
      ],
      s(30),
      false,
    );

    expect(spans.map((span) => [span.memberId, span.durationMs])).toEqual([
      ['a', 5_000],
      ['b', 29_000],
    ]);
  });

  it('keeps work that runs past the cursor on the path instead of calling it idle', () => {
    // An async caller keeps working while its callee runs: the callee's turn
    // starts INSIDE the caller's, which ends later.
    const timeline = foldThreadTimeline(
      {
        from: s(0),
        to: s(100),
        turns: [
          { memberId: 'lead', startedAt: iso(0), durationMs: 30_000 },
          { memberId: 'worker', startedAt: iso(5), durationMs: 85_000 },
          { memberId: 'lead', startedAt: iso(91), durationMs: 9_000 },
        ],
        calls: [
          {
            callerMemberId: 'lead',
            calleeMemberId: 'worker',
            mode: 'async',
            startedAt: iso(5),
            durationMs: 85_000,
          },
        ],
        waits: [],
      },
      [],
    );

    expect(
      timeline.criticalPath.map((segment) => [
        segment.kind,
        segment.memberId,
        segment.durationMs,
      ]),
    ).toEqual([
      ['work', 'lead', 5_000],
      ['work', 'worker', 85_000],
      ['idle', null, 1_000],
      ['work', 'lead', 9_000],
    ]);
  });

  it('keeps a callee that settles just after its call result on the path', () => {
    const timeline = foldThreadTimeline(
      {
        from: s(0),
        to: s(80),
        turns: [
          { memberId: 'lead', startedAt: iso(0), durationMs: 80_000 },
          { memberId: 'worker', startedAt: iso(10), durationMs: 31_000 },
        ],
        calls: [
          {
            callerMemberId: 'lead',
            calleeMemberId: 'worker',
            mode: 'sync',
            startedAt: iso(10),
            durationMs: 30_000,
          },
        ],
        waits: [],
      },
      [],
    );

    expect(timeline.sinks.map((sink) => sink.memberId)).toContain('worker');
    expect(
      timeline.criticalPath.filter((segment) => segment.kind === 'idle'),
    ).toEqual([]);
  });

  it('pairs a tool id one member reused in two calls within each call only', () => {
    const row = (
      seq: number,
      kind: ToolCallTime['kind'],
      inCall: string,
      seconds: number,
    ): ToolCallTime => ({
      ...tool(seq, kind, 'call_1', seconds, 'worker'),
      inCall,
    });
    const spans = pairToolCalls(
      [
        row(1, 'tool_call', 'call-1', 0),
        row(2, 'tool_call', 'call-2', 1),
        row(3, 'tool_result', 'call-1', 4),
        row(4, 'tool_result', 'call-2', 21),
      ],
      s(21),
      false,
    );

    expect(spans.map((span) => span.durationMs)).toEqual([4_000, 20_000]);
  });

  it('answers a reused id first-in, first-out when a second call opens before the first is answered', () => {
    const spans = pairToolCalls(
      [
        tool(1, 'tool_call', 'call_1', 0),
        tool(2, 'tool_call', 'call_1', 2),
        tool(3, 'tool_result', 'call_1', 5),
        tool(4, 'tool_result', 'call_1', 9),
      ],
      s(9),
      false,
    );

    expect(spans.map((span) => span.durationMs)).toEqual([5_000, 7_000]);
  });
});

describe('foldThreadTimeline over recovered turns', () => {
  const turn = (
    memberId: string,
    from: number,
    to: number,
    timingSource: 'cli' | 'derived',
    outcome: 'completed' | 'failed' | 'cancelled' | 'running',
  ): TimelineSpans['turns'][number] => ({
    memberId,
    startedAt: iso(from),
    durationMs: (to - from) * 1000,
    timingSource,
    outcome,
  });
  const spans = (turns: TimelineSpans['turns']): TimelineSpans => ({
    from: s(0),
    to: s(60_000),
    turns,
    calls: [],
    waits: [],
  });
  const manager = [
    turn('manager', 100, 41_000, 'derived', 'failed'),
    turn('manager', 41_000, 60_000, 'derived', 'cancelled'),
  ];
  const developer = turn('middle', 30_000, 59_900, 'derived', 'failed');
  const longThought = turn('engineer', 0, 20_000, 'cli', 'completed');
  const developerTool = pairToolCalls(
    [
      tool(1, 'tool_call', 'a', 30_000, 'middle'),
      tool(2, 'tool_result', 'a', 30_060, 'middle'),
    ],
    s(60_000),
    false,
  );

  it('keeps two tool-less turns that ended failed and cancelled out of work, as unknown with their calendar time', () => {
    const timeline = foldThreadTimeline(
      spans([...manager, developer, longThought]),
      developerTool,
    );
    const node = (memberId: string) =>
      timeline.nodes.find((entry) => entry.memberId === memberId);

    expect(node('manager')).toMatchObject({
      inTurnsMs: 59_900_000,
      busyMs: 0,
      unconfirmedMs: 59_900_000,
      turns: 2,
    });
    expect(timeline.from).toBe(s(0));
    expect(timeline.to).toBe(s(60_000));
    expect(timeline.sinks.map((sink) => sink.memberId)).not.toContain(
      'manager',
    );
  });

  it('confirms only the tool calls of a parallel unfinished turn and never subtracts other members from an unknown stretch', () => {
    const timeline = foldThreadTimeline(
      spans([...manager, developer, longThought]),
      developerTool,
    );
    const node = (memberId: string) =>
      timeline.nodes.find((entry) => entry.memberId === memberId);

    expect(node('middle')).toMatchObject({
      inTurnsMs: 29_900_000,
      busyMs: 60_000,
      unconfirmedMs: 29_840_000,
    });
    expect(timeline.activeMs).toBe(20_060_000);
    expect(timeline.unconfirmedMs).toBe(59_900_000);
    expect(timeline.criticalPathMs).toBe(20_060_000);
    expect(
      timeline.criticalPath.map((segment) => [
        segment.kind,
        segment.memberId,
        (segment.startMs - T0) / 1000,
        segment.durationMs / 1000,
      ]),
    ).toEqual([
      ['work', 'engineer', 0, 20_000],
      ['unconfirmed', 'manager', 20_000, 10_000],
      ['work', 'middle', 30_000, 60],
      ['unconfirmed', 'manager', 30_060, 29_940],
    ]);
  });

  it('keeps a long tool-less turn its CLI timed, and one still running, as work', () => {
    const timeline = foldThreadTimeline(
      spans([
        longThought,
        turn('middle', 20_000, 60_000, 'derived', 'running'),
      ]),
      [],
    );

    expect(timeline.unconfirmedMs).toBe(0);
    expect(timeline.activeMs).toBe(60_000_000);
    expect(
      timeline.criticalPath.map((segment) => [segment.kind, segment.memberId]),
    ).toEqual([
      ['work', 'engineer'],
      ['work', 'middle'],
    ]);
  });
});
