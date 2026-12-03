import { describe, expect, it } from 'vitest';

import { foldConversationTotals } from './conversation-totals';

function turn(
  seq: number,
  memberId: string | null,
  usage: Record<string, unknown> | null,
  callId?: string,
) {
  return {
    seq,
    memberId,
    payload: JSON.stringify({
      ...(callId === undefined ? {} : { callId }),
      usage,
    }),
  };
}

describe('foldConversationTotals', () => {
  it("takes a held turn's card time out of the member's worked time", () => {
    const { byMember } = foldConversationTotals(
      [turn(3, 'builder', { durationMs: 10_000 })],
      new Map([[3, { heldMs: 4_000 }]]),
    );

    expect(byMember.get('builder')).toMatchObject({
      turns: 1,
      workedMs: 6_000,
    });
  });

  it('counts an error turn that carried usage as spend, like a finished one', () => {
    const { byMember } = foldConversationTotals([
      turn(3, 'builder', { costUsd: 1.5, durationMs: 2_000 }),
      turn(5, 'builder', { costUsd: 0.5, durationMs: 1_000 }),
    ]);

    expect(byMember.get('builder')).toMatchObject({
      turns: 2,
      costUsd: 2,
      workedMs: 3_000,
    });
  });

  it('counts a stopped turn that carried usage as spend', () => {
    const { byMember } = foldConversationTotals([
      turn(3, 'builder', { costUsd: 0.25, durationMs: 4_000 }),
    ]);

    expect(byMember.get('builder')).toMatchObject({
      turns: 1,
      costUsd: 0.25,
    });
  });

  it('adds a wall-measured turn to worked time without counting it as a turn', () => {
    const { byMember } = foldConversationTotals(
      [turn(3, 'builder', null)],
      new Map(),
      new Map([[3, 2_000]]),
    );

    expect(byMember.get('builder')).toMatchObject({
      turns: 0,
      costUsd: null,
      workedMs: 2_000,
    });
  });

  it("files a call's turn under the call and under its member, not its own conversation", () => {
    const { byMember, byOwnConversation, byCall } = foldConversationTotals([
      turn(3, 'engineer', { costUsd: 4.25, durationMs: 90_000 }, 'call-1'),
      turn(5, 'engineer', { costUsd: 1, durationMs: 1_000 }),
    ]);

    expect(byMember.get('engineer')?.turns).toBe(2);
    expect(byOwnConversation.get('engineer')?.turns).toBe(1);
    expect(byCall.get('call-1')).toEqual({
      memberId: 'engineer',
      totals: expect.objectContaining({ turns: 1, costUsd: 4.25 }),
    });
  });

  it('skips a row with no member, whatever it carries', () => {
    const { byMember, byOwnConversation, byCall } = foldConversationTotals([
      turn(3, null, { costUsd: 9, durationMs: 9_000 }, 'call-1'),
    ]);

    expect(byMember.size).toBe(0);
    expect(byOwnConversation.size).toBe(0);
    expect(byCall.size).toBe(0);
  });
});
