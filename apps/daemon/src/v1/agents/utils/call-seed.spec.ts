import { describe, expect, it } from 'vitest';

import type { Item } from '../../runs/entity/item.entity';
import {
  CALL_RECORDS,
  callConversation,
  callIdOf,
  callNumber,
  readCallSeed,
} from './call-seed';

describe('callNumber', () => {
  it('reads the number out of a broker call id and nothing else', () => {
    expect(callNumber('call-7')).toBe(7);
    expect(callNumber('call-12')).toBe(12);
    expect(callNumber('call-')).toBeNull();
    expect(callNumber('call-x')).toBeNull();
    expect(callNumber('7')).toBeNull();
    expect(callNumber('xcall-7')).toBeNull();
  });

  it('reads back every id the broker mints', () => {
    for (const n of [1, 7, 120]) {
      expect(callNumber(callIdOf(n))).toBe(n);
    }
  });
});

describe('readCallSeed', () => {
  it('replays undelivered receipts across a restart until their sender was notified', () => {
    const failure = {
      deliveryId: 'delivery-1',
      callId: 'call-1',
      callerNodeId: 'worker',
      callerConversationId: 'call-parent',
      calleeNodeId: 'helper',
      message: 'keep the labels',
      reason: 'CALLEE_CANCELLED',
      outcome: 'undelivered',
    };
    const failed = { kind: 'call_answer', payload: JSON.stringify(failure) };
    const seed = readCallSeed([failed]);
    expect(seed.messageFailures).toEqual([
      {
        deliveryId: 'delivery-1',
        callId: 'call-1',
        callerNodeId: 'worker',
        callerConversationId: 'call-parent',
        calleeNodeId: 'helper',
        message: 'keep the labels',
        reason: 'CALLEE_CANCELLED',
      },
    ]);
    expect(
      readCallSeed([
        failed,
        { kind: 'system', payload: { messageDeliveryNotices: ['delivery-1'] } },
        {
          kind: 'call_answer',
          payload: {
            ...failure,
            deliveryId: 'delivery-2',
            message: 'a later correction',
          },
        },
      ]).messageFailures,
    ).toEqual([
      expect.objectContaining({
        deliveryId: 'delivery-2',
        message: 'a later correction',
      }),
    ]);
  });
  it('continues the counter past the highest id and files each callee session onto its call', () => {
    const seed = readCallSeed([
      {
        kind: 'call_started',
        payload: {
          callId: 'call-1',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          mode: 'async',
        },
      },
      {
        kind: 'call_result',
        payload: {
          callId: 'call-1',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          sessionId: 'sess-1',
          status: 'ok',
        },
      },
      {
        kind: 'call_started',
        payload: {
          callId: 'call-3',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          thread: 'call-1',
        },
      },
      {
        kind: 'call_result',
        payload: {
          callId: 'call-3',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          sessionId: 'sess-1',
          status: 'ok',
        },
      },
    ]);
    expect(seed.callSeq).toBe(3);
    expect(seed.records).toEqual([
      {
        callId: 'call-1',
        callerMemberId: 'orch',
        calleeMemberId: 'helper',
        thread: null,
        sessionId: 'sess-1',
      },
      {
        callId: 'call-3',
        callerMemberId: 'orch',
        calleeMemberId: 'helper',
        thread: 'call-1',
        sessionId: 'sess-1',
      },
    ]);
  });

  it('keeps a call the earlier daemon died inside: its id is spent, its session is not resumable', () => {
    const seed = readCallSeed([
      {
        kind: 'call_started',
        payload: {
          callId: 'call-2',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
        },
      },
    ]);
    expect(seed.callSeq).toBe(2);
    expect(seed.records).toEqual([
      {
        callId: 'call-2',
        callerMemberId: 'orch',
        calleeMemberId: 'helper',
        thread: null,
        sessionId: null,
      },
    ]);
  });

  it('reads a result whose start is missing as a settled call, and a null session as not resumable', () => {
    const seed = readCallSeed([
      {
        kind: 'call_result',
        payload: {
          callId: 'call-4',
          callerNodeId: 'orch',
          calleeNodeId: 'writer',
          sessionId: null,
          status: 'error',
          error: 'CALLEE_FAILED',
        },
      },
    ]);
    expect(seed).toEqual({
      callSeq: 4,
      records: [
        {
          callId: 'call-4',
          callerMemberId: 'orch',
          calleeMemberId: 'writer',
          thread: null,
          sessionId: null,
        },
      ],
    });
  });

  it('skips rows that do not name a call and its two parties, and non-object payloads', () => {
    const seed = readCallSeed([
      { kind: 'call_started', payload: null },
      { kind: 'call_started', payload: 'call-9' },
      { kind: 'call_started', payload: { callId: 'call-9' } },
      {
        kind: 'call_started',
        payload: { callId: '', callerNodeId: 'orch', calleeNodeId: 'helper' },
      },
      {
        kind: 'message',
        payload: { callId: 'call-8', callerNodeId: 'o', calleeNodeId: 'h' },
      },
    ]);
    expect(seed).toEqual({ callSeq: 8, records: [] });
  });

  it('reads the payload column as it is stored — JSON text — as well as the object it was written from', () => {
    // `persistItemAndEmit` writes `JSON.stringify(payload)` into the column,
    // so the real DAO hands back strings; an object-holding row must read the
    // same, or a fake passes where the daemon fails.
    const seed = readCallSeed([
      {
        kind: 'call_started',
        payload: JSON.stringify({
          callId: 'call-1',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
        }),
      },
      {
        kind: 'call_result',
        payload: JSON.stringify({
          callId: 'call-1',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          sessionId: 'sess-1',
        }),
      },
      { kind: 'call_started', payload: '{not json' },
    ]);
    expect(seed).toEqual({
      callSeq: 1,
      records: [
        {
          callId: 'call-1',
          callerMemberId: 'orch',
          calleeMemberId: 'helper',
          thread: null,
          sessionId: 'sess-1',
        },
      ],
    });
  });

  it('is empty for a run that never called anyone', () => {
    expect(readCallSeed([])).toEqual({ callSeq: 0, records: [] });
  });
});

describe('callConversation', () => {
  const record = (
    callId: string,
    calleeMemberId: string,
    thread: string | null,
    sessionId: string | null,
  ) => ({
    callId,
    callerMemberId: 'manager',
    calleeMemberId,
    thread,
    sessionId,
  });

  it('walks a continuation back to the call that opened its conversation', () => {
    const records = [
      record('call-1', 'engineer', null, 'sess-a'),
      record('call-2', 'researcher', null, 'sess-r'),
      record('call-3', 'engineer', 'call-1', 'sess-b'),
      record('call-4', 'engineer', 'call-3', null),
    ];

    expect(callConversation(records, 'call-4')).toEqual({
      conversationId: 'call-1',
      calleeMemberId: 'engineer',
      callIds: ['call-1', 'call-3', 'call-4'],
      // The newest session any call of it recorded — call-4 settled without one.
      sessionId: 'sess-b',
      sessionIds: ['sess-a', 'sess-b'],
    });
    expect(callConversation(records, 'call-2')).toEqual({
      conversationId: 'call-2',
      calleeMemberId: 'researcher',
      callIds: ['call-2'],
      sessionId: 'sess-r',
      sessionIds: ['sess-r'],
    });
  });

  it('opens a conversation of its own for a thread naming a call it does not hold', () => {
    const records = [record('call-9', 'engineer', 'call-3', 'sess-x')];

    expect(callConversation(records, 'call-9')?.conversationId).toBe('call-9');
  });

  it('answers null for a call the records do not hold', () => {
    expect(
      callConversation([record('call-1', 'engineer', null, null)], 'call-7'),
    ).toBeNull();
  });
});

describe('readCallSeed — a settled call’s prompt-cache facts', () => {
  const started = {
    kind: 'call_started',
    payload: {
      callId: 'call-1',
      callerNodeId: 'orch',
      calleeNodeId: 'helper',
      mode: 'async',
    },
  };

  it('reads the lifetime, the context and the result row’s time back onto the record', () => {
    const seed = readCallSeed([
      started,
      {
        kind: 'call_result',
        createdAt: new Date(5_000),
        payload: {
          callId: 'call-1',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          mode: 'async',
          sessionId: 'sess-1',
          promptCacheTtlMs: 3_600_000,
          contextTokens: 700_000,
          contextWindowTokens: 1_000_000,
        },
      },
    ]);
    expect(seed.records[0]).toMatchObject({
      endedAt: 5_000,
      promptCacheTtlMs: 3_600_000,
      contextTokens: 700_000,
      contextWindowTokens: 1_000_000,
    });
  });

  it('records nothing a result did not measure — no zeros, no invented time', () => {
    const seed = readCallSeed([
      started,
      {
        kind: 'call_result',
        payload: {
          callId: 'call-1',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          mode: 'async',
          sessionId: 'sess-1',
          promptCacheTtlMs: 0,
          contextTokens: 'lots',
        },
      },
    ]);
    const [record] = seed.records;
    expect(record).not.toHaveProperty('endedAt');
    expect(record).not.toHaveProperty('promptCacheTtlMs');
    expect(record).not.toHaveProperty('contextTokens');
    expect(record).not.toHaveProperty('contextWindowTokens');
  });

  it('keeps the facts of a result whose start row is outside the read', () => {
    const seed = readCallSeed([
      {
        kind: 'call_result',
        createdAt: new Date(7_000),
        payload: {
          callId: 'call-3',
          callerNodeId: 'orch',
          calleeNodeId: 'helper',
          mode: 'async',
          sessionId: 'sess-3',
          promptCacheTtlMs: 300_000,
        },
      },
    ]);
    expect(seed.records[0]).toMatchObject({
      callId: 'call-3',
      endedAt: 7_000,
      promptCacheTtlMs: 300_000,
    });
  });
});

describe('readCallSeed — a call continued after an update or a restart', () => {
  const started = {
    kind: 'call_started',
    payload: {
      callId: 'call-1',
      callerNodeId: 'orch',
      calleeNodeId: 'helper',
      mode: 'async',
    },
  };

  it('marks the call the daemon continued, once its record exists', () => {
    const seed = readCallSeed([
      started,
      { kind: 'system', payload: { restartContinued: 'call-1' } },
    ]);
    expect(seed).toEqual({
      callSeq: 1,
      records: [
        {
          callId: 'call-1',
          callerMemberId: 'orch',
          calleeMemberId: 'helper',
          thread: null,
          sessionId: null,
          continuedAfterRestart: true,
        },
      ],
    });
  });

  it('marks no call the transcript does not hold, and takes no id from its marker', () => {
    const seed = readCallSeed([
      started,
      { kind: 'system', payload: { restartContinued: 'call-9' } },
    ]);
    expect(seed.callSeq).toBe(1);
    expect(seed.records).toEqual([
      {
        callId: 'call-1',
        callerMemberId: 'orch',
        calleeMemberId: 'helper',
        thread: null,
        sessionId: null,
      },
    ]);
  });

  it('reads a marker written before its call as nothing, since no record exists yet', () => {
    const seed = readCallSeed([
      { kind: 'system', payload: { restartContinued: 'call-1' } },
      started,
    ]);
    expect(seed.records[0]).not.toHaveProperty('continuedAfterRestart');
  });
});

describe('CALL_RECORDS', () => {
  const row = (kind: string, payload: unknown) =>
    ({ kind, payload: JSON.stringify(payload) }) as Item;

  it('keeps every call row, and a system row only when it marks a continued call or notes a delivery', () => {
    expect(CALL_RECORDS.keep?.(row('call_started', {}))).toBe(true);
    expect(
      CALL_RECORDS.keep?.(row('system', { restartContinued: 'call-1' })),
    ).toBe(true);
    expect(
      CALL_RECORDS.keep?.(row('system', { messageDeliveryNotices: ['d-1'] })),
    ).toBe(true);
    expect(CALL_RECORDS.keep?.(row('system', { message: 'Started.' }))).toBe(
      false,
    );
  });

  it('reads the await_collected rows that say a result was handed over', () => {
    expect(CALL_RECORDS.kinds).toContain('await_collected');
    expect(CALL_RECORDS.keep?.(row('await_collected', {}))).toBe(true);
  });
});

describe('readCallSeed — an async call’s result', () => {
  const started = (callId: string, mode: string) => ({
    kind: 'call_started',
    payload: { callId, callerNodeId: 'orch', calleeNodeId: 'helper', mode },
  });
  const result = (callId: string, mode: string) => ({
    kind: 'call_result',
    payload: {
      callId,
      callerNodeId: 'orch',
      calleeNodeId: 'helper',
      mode,
      sessionId: 'sess-1',
      status: 'ok',
      result: { call_id: callId, agent: 'helper', text: 'done' },
    },
  });
  const collected = (callId: string) => ({
    kind: 'await_collected',
    payload: { callId, callerNodeId: 'orch' },
  });

  it('keeps the newest result row of an async call its caller has not collected', () => {
    const [record] = readCallSeed([
      started('call-1', 'async'),
      result('call-1', 'async'),
    ]).records;

    expect(record!.collected).toBeUndefined();
    expect(record!.reports).toEqual([
      { id: 'call-1', payload: result('call-1', 'async').payload },
    ]);
  });

  it('marks a result collected once an await_collected row follows it, keeping nothing of it', () => {
    const [record] = readCallSeed([
      started('call-1', 'async'),
      result('call-1', 'async'),
      collected('call-1'),
    ]).records;

    expect(record).toMatchObject({ collected: true, reports: [] });
  });

  const later = (callId: string, id: string) => ({
    kind: 'await_collected',
    payload: {
      callId,
      callerNodeId: 'orch',
      laterReport: { id, text: `report ${id}` },
    },
  });

  it('keeps each later report until a row collects it, by name or with everything before it', () => {
    const rows = [
      started('call-1', 'async'),
      result('call-1', 'async'),
      later('call-1', 'r-1'),
      later('call-1', 'r-2'),
    ];
    const took = (...reports: string[]) => ({
      kind: 'await_collected',
      payload: { callId: 'call-1', callerNodeId: 'orch', reports },
    });
    const owed = (...more: Parameters<typeof readCallSeed>[0]) =>
      readCallSeed([...rows, ...more]).records[0]!.reports!.map(
        (report) => report.id,
      );

    expect(owed()).toEqual(['call-1', 'r-1', 'r-2']);
    expect(owed(took('call-1'))).toEqual(['r-1', 'r-2']);
    expect(owed(took('r-1'))).toEqual(['call-1', 'r-2']);
    expect(owed(collected('call-1'), later('call-1', 'r-3'))).toEqual(['r-3']);
  });

  it('keeps the result of a sync call only when its row says it waits to be collected', () => {
    const row = result('call-1', 'sync');
    const [record] = readCallSeed([
      started('call-1', 'sync'),
      { ...row, payload: { ...row.payload, collectable: true } },
    ]).records;

    expect(record!.reports).toMatchObject([{ id: 'call-1' }]);
  });

  it('reads which reports the caller already knows of, on the result row or a row of their own', () => {
    const row = result('call-2', 'async');
    const [first, second] = readCallSeed([
      started('call-1', 'async'),
      result('call-1', 'async'),
      later('call-1', 'r-1'),
      {
        kind: 'await_collected',
        payload: { callId: 'call-1', callerNodeId: 'orch', told: ['call-1'] },
      },
      started('call-2', 'async'),
      { ...row, payload: { ...row.payload, told: true } },
    ]).records;

    expect(first!.reports!.map((report) => report.told)).toEqual([
      true,
      undefined,
    ]);
    expect(first!.collected).toBeUndefined();
    expect(second!.reports!.map((report) => report.told)).toEqual([true]);
  });

  it('keeps the later report of a sync call, whose own result its caller already has', () => {
    const [record] = readCallSeed([
      started('call-1', 'sync'),
      result('call-1', 'sync'),
      later('call-1', 'r-1'),
    ]).records;

    expect(record!.reports).toEqual([{ id: 'r-1', text: 'report r-1' }]);
  });

  it('reads a later result row of the same call as uncollected again', () => {
    const [record] = readCallSeed([
      started('call-1', 'async'),
      result('call-1', 'async'),
      collected('call-1'),
      result('call-1', 'async'),
    ]).records;

    expect(record!.reports).toHaveLength(1);
  });

  it('records no result for a sync call, nor a collection for a call it does not hold', () => {
    const seed = readCallSeed([
      started('call-1', 'sync'),
      result('call-1', 'sync'),
      collected('call-9'),
    ]);

    expect(seed.records).toHaveLength(1);
    expect(seed.records[0]).not.toHaveProperty('asyncResult');
  });
});
