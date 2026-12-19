import { describe, expect, it } from 'vitest';

import {
  groupIncidents,
  type IncidentCall,
  scriptFailureOf,
} from './failure-incidents';

const REFUSAL = 'a pointer needs `subject`: what it is about';

function call(
  over: Partial<IncidentCall> & Pick<IncidentCall, 'tool' | 'seq'>,
): IncidentCall {
  return {
    runId: 'run-1',
    resultSeq: over.seq,
    at: '2026-11-05T10:00:00.000Z',
    error: REFUSAL,
    callId: null,
    parentCallId: null,
    scriptFailure: null,
    ...over,
  };
}

function inner(
  tool: string,
  seq: number,
  executeId: string,
  error = REFUSAL,
  index = 1,
) {
  return call({
    tool,
    seq,
    error,
    callId: `${executeId}#${index}`,
    parentCallId: executeId,
  });
}

function wrapper(
  seq: number,
  executeId: string,
  kind: string,
  message: string,
  runId = 'run-1',
  failedCallId?: string,
) {
  return call({
    tool: 'execute',
    seq,
    runId,
    error: message,
    callId: executeId,
    scriptFailure:
      failedCallId === undefined
        ? { kind, message }
        : { kind, message, callId: failedCallId },
  });
}

function envelopeText(error: unknown, extra: object = {}): string {
  return JSON.stringify({ logs: ['a'], calls: 2, error, ...extra });
}

describe('scriptFailureOf', () => {
  it('reads the error an execute answer ended in, past the logs and before the started calls', () => {
    expect(
      scriptFailureOf(
        envelopeText(
          { kind: 'tool', message: REFUSAL },
          { started: { note: 'n', calls: [] } },
        ),
      ),
    ).toEqual({ kind: 'tool', message: REFUSAL });
    expect(
      scriptFailureOf(
        envelopeText({ kind: 'tool', message: REFUSAL, callId: 'toolu_a#2' }),
      ),
    ).toEqual({ kind: 'tool', message: REFUSAL, callId: 'toolu_a#2' });
  });

  it.each([
    ['text that is not JSON', 'INVALID_ARGS: nope'],
    [
      'an answer cut mid-JSON',
      '{"logs":[],"calls":1,"error":{"kind":"tool","mess',
    ],
    [
      'an answer that did not fail',
      JSON.stringify({ logs: [], calls: 1, result: 1 }),
    ],
    [
      "another tool's JSON error",
      JSON.stringify({ error: { kind: 'x', message: 'y' } }),
    ],
    ['an error with no message', envelopeText({ kind: 'tool' })],
    ['an error that is plain text', envelopeText('boom')],
  ])('reads no script failure in %s', (_name, text) => {
    expect(scriptFailureOf(text)).toBeNull();
  });
});

describe('groupIncidents', () => {
  it('counts a refusal and the execute that passed it on as one incident and two calls', () => {
    const groups = groupIncidents(
      [
        inner('pointer', 9537, 'toolu_a'),
        wrapper(9538, 'toolu_a', 'tool', REFUSAL),
      ],
      200,
    );

    expect(groups).toEqual([
      {
        rootTool: 'pointer',
        errorCode: null,
        signature: 'a pointer needs <q>: what it is about',
        incidents: 1,
        calls: 2,
        threads: 1,
        example: { runId: 'run-1', seq: 9537 },
        wrapperSeq: 9538,
        error: REFUSAL,
      },
    ]);
  });

  it('passes a denied call on the same way', () => {
    const denied = 'geniro.pointer is not allowed in this chat';
    const [group] = groupIncidents(
      [
        inner('pointer', 1, 'toolu_a', denied),
        wrapper(2, 'toolu_a', 'denied', denied),
      ],
      200,
    );

    expect(group).toMatchObject({
      rootTool: 'pointer',
      incidents: 1,
      calls: 2,
      wrapperSeq: 2,
    });
  });

  it.each(['runtime', 'calls', 'syntax', 'timeout', 'memory', 'cancelled'])(
    "keeps the script's own %s error apart from a child whose message it repeats",
    (kind) => {
      const groups = groupIncidents(
        [inner('pointer', 1, 'toolu_a'), wrapper(2, 'toolu_a', kind, REFUSAL)],
        200,
      );

      expect(
        groups.map((group) => [group.rootTool, group.errorCode, group.calls]),
      ).toEqual([
        ['execute', kind, 1],
        ['pointer', null, 1],
      ]);
    },
  );

  it('links a wrapper only to a child of its own execute, in its own run', () => {
    const groups = groupIncidents(
      [
        inner('pointer', 1, 'toolu_b'),
        call({ ...inner('pointer', 2, 'toolu_a'), runId: 'run-2' }),
        wrapper(3, 'toolu_a', 'tool', REFUSAL),
      ],
      200,
    );

    expect(groups.map((group) => group.rootTool)).toEqual([
      'pointer',
      'execute',
    ]);
    expect(groups[0]).toMatchObject({
      incidents: 2,
      calls: 2,
      wrapperSeq: null,
      threads: 2,
    });
  });

  it("leaves a wrapper that handed on another call's error its own incident, though a caught refusal sits in the same script", () => {
    const groups = groupIncidents(
      [
        inner('pointer', 1, 'toolu_a'),
        wrapper(2, 'toolu_a', 'tool', 'ENOENT: no such file'),
      ],
      200,
    );

    expect(
      groups.map((group) => [group.rootTool, group.calls, group.wrapperSeq]),
    ).toEqual([
      ['execute', 1, null],
      ['pointer', 1, null],
    ]);
  });

  it('links a wrapper to the call its answer names, not the first one that failed with the same words', () => {
    const groups = groupIncidents(
      [
        inner('firstTool', 4, 'toolu_a', REFUSAL, 1),
        inner('secondTool', 5, 'toolu_a', REFUSAL, 2),
        wrapper(6, 'toolu_a', 'tool', REFUSAL, 'run-1', 'toolu_a#2'),
      ],
      200,
    );

    expect(
      groups.map(({ rootTool, incidents, calls, wrapperSeq }) => ({
        rootTool,
        incidents,
        calls,
        wrapperSeq,
      })),
    ).toEqual([
      { rootTool: 'secondTool', incidents: 1, calls: 2, wrapperSeq: 6 },
      { rootTool: 'firstTool', incidents: 1, calls: 1, wrapperSeq: null },
    ]);
  });

  it('links an answer that names no call only to the one child that failed with its message, and to none of two alike', () => {
    const one = groupIncidents(
      [inner('pointer', 1, 'toolu_a'), wrapper(2, 'toolu_a', 'tool', REFUSAL)],
      200,
    );
    expect(one).toMatchObject([{ rootTool: 'pointer', wrapperSeq: 2 }]);

    const alike = groupIncidents(
      [
        inner('firstTool', 4, 'toolu_a', REFUSAL, 1),
        inner('secondTool', 5, 'toolu_a', REFUSAL, 2),
        wrapper(6, 'toolu_a', 'tool', REFUSAL),
      ],
      200,
    );
    expect(alike.every((group) => group.wrapperSeq === null)).toBe(true);
    expect(alike.map((group) => group.rootTool).sort()).toEqual([
      'execute',
      'firstTool',
      'secondTool',
    ]);
  });

  it('takes the error code from a JSON body or a leading code, else from the script error kind, else none', () => {
    const groups = groupIncidents(
      [
        call({
          tool: 'a',
          seq: 1,
          error: JSON.stringify({ error: 'INVALID_ARGS', message: 'bad' }),
        }),
        call({ tool: 'b', seq: 2, error: 'NO_SUCH_CALL: call 7' }),
        call({ tool: 'c', seq: 3, error: 'plain words' }),
        wrapper(4, 'toolu_z', 'runtime', 'TypeError: x'),
      ],
      200,
    );

    expect(
      Object.fromEntries(
        groups.map((group) => [group.rootTool, group.errorCode]),
      ),
    ).toEqual({
      a: 'INVALID_ARGS',
      b: 'NO_SUCH_CALL',
      c: null,
      execute: 'runtime',
    });
  });

  it('leaves a wrapper whose child was never recorded as failed its own incident', () => {
    const [group] = groupIncidents(
      [wrapper(2, 'toolu_a', 'tool', REFUSAL)],
      200,
    );

    expect(group).toMatchObject({
      rootTool: 'execute',
      errorCode: 'tool',
      incidents: 1,
      calls: 1,
      wrapperSeq: null,
    });
  });

  it('orders groups by incidents, then calls, then tool and signature, and clips the error it quotes', () => {
    const long = 'x'.repeat(300);
    const groups = groupIncidents(
      [
        call({ tool: 'b', seq: 1, error: 'E: one' }),
        call({ tool: 'a', seq: 2, error: 'E: one' }),
        call({ tool: 'c', seq: 3, error: long }),
        call({ tool: 'c', seq: 4, error: long }),
        inner('d', 5, 'toolu_d', 'E: d'),
        wrapper(6, 'toolu_d', 'tool', 'E: d'),
      ],
      20,
    );

    expect(groups.map((group) => group.rootTool)).toEqual(['c', 'd', 'a', 'b']);
    expect(groups[0]?.error).toBe(
      `${'x'.repeat(20)}… [view=item runId=run-1 seq=3]`,
    );
  });
});
