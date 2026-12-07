import { describe, expect, it } from 'vitest';

import { announcedIn } from './manager-announced';

const AT = '2026-12-07T10:00:00.000Z';

function rowsOf(...payloads: unknown[]): { payload: unknown; at: string }[] {
  return payloads.map((payload) => ({ payload, at: AT }));
}

describe('announcedIn', () => {
  it('collects threadDone runIds and waitingItems ids', () => {
    const announced = announcedIn(
      rowsOf(
        { message: 'x', threadDone: [{ runId: 'r1' }, { runId: 'r2' }] },
        { waitingItems: { kind: 'memory', items: [{ id: 'a', title: 'A' }] } },
        { waitingItems: { kind: 'lesson', items: [{ id: 'b' }, { id: 'c' }] } },
      ),
    );
    expect([...announced.runIds]).toEqual(['r1', 'r2']);
    expect([...announced.itemIds]).toEqual(['a', 'b', 'c']);
  });

  it("keeps the finish key of each thread's newest row, none when that row names none", () => {
    const announced = announcedIn(
      rowsOf(
        { threadDone: [{ runId: 'r1', finishKey: 'k1' }] },
        { threadDone: [{ runId: 'r2', finishKey: 'k2' }] },
        { threadDone: [{ runId: 'r1', finishKey: 'k3' }] },
        { threadDone: [{ runId: 'r2' }] },
      ),
    );
    expect(announced.finishKeys).toEqual(new Map([['r1', 'k3']]));
  });

  it('keeps when the newest row of each thread was written', () => {
    const announced = announcedIn([
      { payload: { threadDone: [{ runId: 'r1' }] }, at: AT },
      {
        payload: { threadDone: [{ runId: 'r2' }] },
        at: '2026-12-07T10:01:00.000Z',
      },
      {
        payload: { threadDone: [{ runId: 'r1' }] },
        at: '2026-12-07T10:02:00.000Z',
      },
      { payload: { message: 'plain' }, at: '2026-12-07T10:03:00.000Z' },
    ]);
    expect(announced.rowAt).toEqual(
      new Map([
        ['r1', '2026-12-07T10:02:00.000Z'],
        ['r2', '2026-12-07T10:01:00.000Z'],
      ]),
    );
  });

  it('skips rows that announce nothing and malformed entries', () => {
    const announced = announcedIn(
      rowsOf(
        null,
        'text',
        { message: 'plain' },
        { threadDone: 'no', waitingItems: { items: 5 } },
        {
          threadDone: [{ runId: 7 }, null],
          waitingItems: { items: [{ id: 1 }] },
        },
      ),
    );
    expect(announced.runIds.size).toBe(0);
    expect(announced.itemIds.size).toBe(0);
  });
});
