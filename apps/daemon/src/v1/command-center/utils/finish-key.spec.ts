import { describe, expect, it } from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import {
  failureKeyHash,
  finishKeyHash,
  finishKeyOf,
  laterTurnAfterOutcome,
  outcomeClosedBy,
  replyAfterOutcome,
  type ThreadReply,
} from './finish-key';

function runWith(extra: Record<string, unknown> = {}): RunWire {
  return {
    id: 'run-1',
    outcome: null,
    goals: [],
    lastActivityAt: '2026-11-27T10:00:00.000Z',
    attentionAt: '2026-11-27T10:00:00.000Z',
    ...extra,
  } as unknown as RunWire;
}

function outcomeOf(seq: number, summary: string): RunWire['outcome'] {
  return {
    source: 'outcome',
    seq,
    kind: 'done',
    summary,
  } as unknown as RunWire['outcome'];
}

describe('finishKeyHash', () => {
  it('is the same when the same finish is read again', () => {
    const run = runWith({ outcome: outcomeOf(1, 'Shipped') });

    expect(finishKeyHash(run)).toBe(finishKeyHash({ ...run }));
  });

  it('changes when the thread finishes again with a new recorded outcome', () => {
    expect(
      finishKeyHash(runWith({ outcome: outcomeOf(2, 'Shipped again') })),
    ).not.toBe(finishKeyHash(runWith({ outcome: outcomeOf(1, 'Shipped') })));
  });

  it('keeps its key for a thread with no recorded outcome when a later row moves its activity', () => {
    expect(
      finishKeyHash(runWith({ lastActivityAt: '2026-11-27T11:00:00.000Z' })),
    ).toBe(finishKeyHash(runWith()));
  });

  it('changes for a thread with no recorded outcome when it finishes again', () => {
    expect(
      finishKeyHash(runWith({ attentionAt: '2026-11-27T11:00:00.000Z' })),
    ).not.toBe(finishKeyHash(runWith()));
  });

  it('changes for a goals-derived finish when the thread finishes again with the same goals', () => {
    const goalsDone = runWith({
      outcome: { source: 'goals', seq: null, kind: 'success', summary: null },
      goals: [{ id: 'g1', status: 'achieved' }],
    });

    expect(
      finishKeyHash({ ...goalsDone, attentionAt: '2026-11-27T11:00:00.000Z' }),
    ).not.toBe(finishKeyHash(goalsDone));
  });

  it('keeps the key of a recorded outcome when the thread settles again without a new one', () => {
    const recorded = runWith({ outcome: outcomeOf(1, 'Shipped') });

    expect(
      finishKeyHash({ ...recorded, attentionAt: '2026-11-27T11:00:00.000Z' }),
    ).toBe(finishKeyHash(recorded));
  });

  it('names a new finish once the user answered the recorded outcome, though its agent recorded nothing new', () => {
    const recorded = runWith({ outcome: outcomeOf(1, 'Shipped') });
    const reply: ThreadReply = {
      seq: 5,
      at: '2026-11-27T10:30:00.000Z',
      text: 'ok',
    };

    expect(finishKeyHash(recorded, reply)).not.toBe(finishKeyHash(recorded));
    expect(
      finishKeyHash(
        { ...recorded, attentionAt: '2026-11-27T11:00:00.000Z' },
        reply,
      ),
    ).not.toBe(finishKeyHash(recorded, reply));
    expect(finishKeyHash(recorded, { ...reply, seq: 9 })).not.toBe(
      finishKeyHash(recorded, reply),
    );
    expect(finishKeyHash({ ...recorded }, { ...reply })).toBe(
      finishKeyHash(recorded, reply),
    );
  });

  it('names each raised flag as a finish of its own, over the outcome and its reply', () => {
    const flag = (seq: number) => ({
      message: 'Ready to try.',
      seq,
      at: '2026-11-27T10:00:00.000Z',
      memberId: null,
    });
    const reply: ThreadReply = {
      seq: 4,
      at: '2026-11-27T10:05:00.000Z',
      text: 'Thanks',
    };
    const outcome = outcomeOf(1, 'Shipped');
    const plain = finishKeyHash(runWith({ outcome }), reply);
    const flagged = finishKeyHash(runWith({ outcome, flag: flag(7) }), reply);
    expect(flagged).not.toBe(plain);
    expect(finishKeyHash(runWith({ outcome, flag: flag(7) }))).toBe(flagged);
    expect(finishKeyHash(runWith({ outcome, flag: flag(9) }))).not.toBe(
      flagged,
    );
  });

  it('hashes the finish key that notifications compare, which keeps its output', () => {
    expect(finishKeyOf(runWith())).toBe(JSON.stringify(['card']));
  });
});

describe('laterTurnAfterOutcome', () => {
  const end = { seq: 120, at: '2026-11-27T11:00:00.000Z' };

  it('is the end of a later own turn after the recorded outcome', () => {
    expect(
      laterTurnAfterOutcome(
        runWith({ outcome: outcomeOf(81, 'Shipped') }),
        end,
      ),
    ).toBe(end);
  });

  it('is null with no later turn end, an outcome with no seq, or a flag standing', () => {
    const flag = {
      message: 'Approve the label',
      seq: 125,
      at: '2026-11-27T11:05:00.000Z',
      memberId: null,
    };

    expect(
      laterTurnAfterOutcome(
        runWith({ outcome: outcomeOf(81, 'Shipped') }),
        null,
      ),
    ).toBeNull();
    expect(laterTurnAfterOutcome(runWith({ outcome: null }), end)).toBeNull();
    expect(
      laterTurnAfterOutcome(
        runWith({ outcome: { ...outcomeOf(81, 'Shipped'), seq: null } }),
        end,
      ),
    ).toBeNull();
    expect(
      laterTurnAfterOutcome(
        runWith({ outcome: outcomeOf(81, 'Shipped'), flag }),
        end,
      ),
    ).toBeNull();
  });

  it('closes the outcome by the reply first, then the answer, else by the later turn', () => {
    const reply: ThreadReply = { seq: 90, at: end.at, text: 'ok' };
    const answer = { seq: 85, at: end.at };

    expect(outcomeClosedBy({ reply, answer, laterTurn: end })).toBe(reply);
    expect(outcomeClosedBy({ reply: null, answer, laterTurn: end })).toBe(
      answer,
    );
    expect(outcomeClosedBy({ reply: null, answer: null, laterTurn: end })).toBe(
      end,
    );
    expect(outcomeClosedBy(null)).toBeNull();
  });
});

describe('replyAfterOutcome', () => {
  const reply: ThreadReply = {
    seq: 87,
    at: '2026-11-27T10:05:00.000Z',
    text: 'Add the comment for Sagar',
  };

  it('is the newest user message when it came after the recorded outcome', () => {
    expect(
      replyAfterOutcome(runWith({ outcome: outcomeOf(81, 'Restored') }), reply),
    ).toBe(reply);
  });

  it('is null while the recorded outcome is newer than the message', () => {
    expect(
      replyAfterOutcome(
        runWith({ outcome: outcomeOf(90, 'Commented') }),
        reply,
      ),
    ).toBeNull();
  });

  it('compares a goals-derived outcome by when its goals closed', () => {
    const derived = (at: string): RunWire =>
      runWith({
        outcome: {
          source: 'goals',
          seq: null,
          kind: 'success',
          summary: null,
          at,
        },
      });

    expect(replyAfterOutcome(derived('2026-11-27T10:00:00.000Z'), reply)).toBe(
      reply,
    );
    expect(
      replyAfterOutcome(derived('2026-11-27T10:10:00.000Z'), reply),
    ).toBeNull();
  });

  it('is null while a flag the agent raised after the message still stands', () => {
    const outcome = outcomeOf(81, 'Restored');
    const flag = {
      message: 'Try the search page',
      seq: 95,
      at: '2026-11-27T10:20:00.000Z',
      memberId: null,
    };

    expect(replyAfterOutcome(runWith({ outcome, flag }), reply)).toBeNull();
    expect(replyAfterOutcome(runWith({ outcome, flag: null }), reply)).toBe(
      reply,
    );
  });

  it('is null for a thread with no outcome or no message', () => {
    expect(replyAfterOutcome(runWith(), reply)).toBeNull();
    expect(
      replyAfterOutcome(
        runWith({ outcome: outcomeOf(81, 'Restored') }),
        undefined,
      ),
    ).toBeNull();
  });
});

describe('failureKeyHash', () => {
  it('names each failure by when the thread last stopped', () => {
    expect(failureKeyHash(runWith())).toBe(failureKeyHash(runWith()));
    expect(
      failureKeyHash(runWith({ attentionAt: '2026-11-27T11:00:00.000Z' })),
    ).not.toBe(failureKeyHash(runWith()));
    expect(failureKeyHash(runWith())).not.toBe(finishKeyHash(runWith()));
  });
});
