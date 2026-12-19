import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import { failedCallReadings } from './failed-call-errors';

const failedCallErrors = async (
  ...args: Parameters<typeof failedCallReadings>
): Promise<Map<number, string>> =>
  new Map(
    [...(await failedCallReadings(...args))].map(([seq, reading]) => [
      seq,
      reading.error,
    ]),
  );

const em = {} as EntityManager;

function itemDaoWith(rows: Map<number, string>) {
  return {
    rowsAtSeqs: vi.fn(
      (_runId: string, seqs: readonly number[], _maxSeq: number) =>
        Promise.resolve(
          seqs
            .filter((seq) => rows.has(seq))
            .map((seq) => ({ seq, payload: rows.get(seq)! })),
        ),
    ),
  };
}

describe('failedCallReadings error texts', () => {
  it('reads every result row in windows of one statement each, and gives a missing row no entry', async () => {
    const rows = new Map(
      Array.from({ length: 201 }, (_, seq) => [
        seq,
        JSON.stringify({ result: `INVALID_ARGS: call ${seq}`, isError: true }),
      ]),
    );
    rows.delete(7);
    const itemDao = itemDaoWith(rows);
    const yieldTurn = vi.fn(() => Promise.resolve());

    const errors = await failedCallErrors(
      itemDao,
      'run-1',
      Array.from({ length: 201 }, (_, seq) => seq),
      500,
      em,
      yieldTurn,
    );

    expect(itemDao.rowsAtSeqs).toHaveBeenCalledTimes(2);
    expect(itemDao.rowsAtSeqs.mock.calls[0]![1]).toHaveLength(200);
    expect(itemDao.rowsAtSeqs.mock.calls[1]![1]).toEqual([200]);
    expect(itemDao.rowsAtSeqs.mock.calls[0]![2]).toBe(500);
    expect(yieldTurn).toHaveBeenCalledTimes(2);
    expect(errors.size).toBe(200);
    expect(errors.get(200)).toBe('INVALID_ARGS: call 200');
    expect(errors.has(7)).toBe(false);
  });

  it('reads a result recorded as content blocks as the text they carry', async () => {
    const itemDao = itemDaoWith(
      new Map([
        [
          4,
          JSON.stringify({
            result: [{ type: 'text', text: 'INVALID_ARGS: limit is too big' }],
            isError: true,
          }),
        ],
      ]),
    );

    const errors = await failedCallErrors(itemDao, 'run-1', [4], 9, em, () =>
      Promise.resolve(),
    );

    expect(errors.get(4)).toBe('INVALID_ARGS: limit is too big');
  });

  it("reads each failed call's id and the execute call it was made in, and the error an execute answer ended in", async () => {
    const refusal = 'a pointer needs `subject`';
    const itemDao = itemDaoWith(
      new Map([
        [
          9537,
          JSON.stringify({
            id: 'toolu_a#1',
            name: 'mcp__geniro__pointer',
            result: refusal,
            isError: true,
            parentCallId: 'toolu_a',
          }),
        ],
        [
          9538,
          JSON.stringify({
            id: 'toolu_a',
            name: 'mcp__geniro__execute',
            result: JSON.stringify({
              logs: [],
              calls: 1,
              error: { kind: 'tool', message: refusal },
            }),
            isError: true,
          }),
        ],
        [9540, JSON.stringify({ result: 'Exit code 2', isError: true })],
      ]),
    );

    const readings = await failedCallReadings(
      itemDao,
      'run-1',
      [9537, 9538, 9540],
      99_999,
      em,
      () => Promise.resolve(),
    );

    expect(readings.get(9537)).toEqual({
      error: refusal,
      callId: 'toolu_a#1',
      parentCallId: 'toolu_a',
      scriptFailure: null,
    });
    expect(readings.get(9538)).toMatchObject({
      callId: 'toolu_a',
      parentCallId: null,
      scriptFailure: { kind: 'tool', message: refusal },
    });
    expect(readings.get(9540)).toEqual({
      error: 'Exit code 2',
      callId: null,
      parentCallId: null,
      scriptFailure: null,
    });
  });

  it("reads an execute answer's error past logs that run beyond the cut a signature reads", async () => {
    const message = 'the script made more than 200 calls';
    const itemDao = itemDaoWith(
      new Map([
        [
          7,
          JSON.stringify({
            id: 'toolu_b',
            result: JSON.stringify({
              logs: ['x'.repeat(9_000)],
              calls: 200,
              error: { kind: 'calls', message },
            }),
            isError: true,
          }),
        ],
      ]),
    );

    const readings = await failedCallReadings(
      itemDao,
      'run-1',
      [7],
      99,
      em,
      () => Promise.resolve(),
    );

    expect(readings.get(7)?.error).toHaveLength(4_000);
    expect(readings.get(7)?.scriptFailure).toEqual({ kind: 'calls', message });
  });

  it('cuts a long error to what a signature needs', async () => {
    const itemDao = itemDaoWith(
      new Map([[3, JSON.stringify({ result: 'x'.repeat(10_000) })]]),
    );

    const errors = await failedCallErrors(itemDao, 'run-1', [3], 9, em, () =>
      Promise.resolve(),
    );

    expect(errors.get(3)).toHaveLength(4_000);
  });
});
