import { describe, expect, it } from 'vitest';

import {
  type CardRow,
  cardTimeOf,
  closedCards,
  holdsWithin,
  turnHolds,
  workedNetOfCards,
} from './card-holds';

const MINUTE = 60_000;
const T0 = Date.parse('2026-11-28T10:00:00.000Z');

let seq = 0;

/** A stored row, `minutes` after the run's first one. */
function row(
  kind: string,
  minutes: number,
  payload: Record<string, unknown>,
  memberId: string | null = null,
): CardRow {
  seq += 1;
  return {
    seq,
    kind,
    payload: JSON.stringify(payload),
    memberId,
    createdAt: new Date(T0 + minutes * MINUTE),
  };
}

function request(
  minutes: number,
  id: string,
  extra: Record<string, unknown> = {},
  memberId: string | null = null,
): CardRow {
  return row('approval_request', minutes, { id, ...extra }, memberId);
}

function verdict(
  minutes: number,
  id: string,
  memberId: string | null = null,
): CardRow {
  return row('approval_verdict', minutes, { id, decision: 'allow' }, memberId);
}

function turn(
  minutes: number,
  durationMinutes: number | null,
  memberId: string | null = null,
): CardRow {
  return row(
    'turn_complete',
    minutes,
    {
      usage:
        durationMinutes === null
          ? null
          : { durationMs: durationMinutes * MINUTE },
      stopReason: 'end_turn',
    },
    memberId,
  );
}

const at = (minutes: number): number => T0 + minutes * MINUTE;

describe('closedCards', () => {
  it('pairs each request with the verdict carrying its id, in verdict order', () => {
    const cards = closedCards([
      request(0, 'a'),
      request(1, 'b'),
      verdict(5, 'b'),
      verdict(9, 'a'),
    ]);

    expect(
      cards.map((card) => [card.request.id, card.startMs, card.endMs]),
    ).toEqual([
      ['b', at(1), at(5)],
      ['a', at(0), at(9)],
    ]);
  });

  it('holds nothing for a card nobody answered, or for a verdict with no card', () => {
    const cards = closedCards([
      request(0, 'open'),
      request(2, 'answered'),
      verdict(3, 'answered'),
      verdict(4, 'stray'),
    ]);

    expect(cards.map((card) => card.request.id)).toEqual(['answered']);
  });

  it('keeps the member and the conversation of the request', () => {
    const [card] = closedCards([
      request(0, 'a', { callId: 'call-1' }, 'eng'),
      verdict(2, 'a', 'eng'),
    ]);

    expect(card).toMatchObject({ memberId: 'eng', conversation: 'call-1' });
  });
});

describe('holdsWithin', () => {
  it('merges overlapping cards of one conversation, so no moment counts twice', () => {
    const cards = cardTimeOf(
      closedCards([
        request(0, 'a'),
        request(30, 'b'),
        verdict(60, 'a'),
        verdict(90, 'b'),
      ]),
    );

    expect(holdsWithin(cards, null, null, at(0), at(120))).toEqual([
      { startMs: at(0), endMs: at(90) },
    ]);
  });

  it('takes nothing from a card of another conversation', () => {
    const cards = cardTimeOf(
      closedCards([request(0, 'a', { callId: 'call-2' }), verdict(60, 'a')]),
    );

    expect(holdsWithin(cards, null, null, at(0), at(120))).toEqual([]);
    expect(holdsWithin(cards, null, 'call-2', at(0), at(120))).toEqual([
      { startMs: at(0), endMs: at(60) },
    ]);
  });

  it("takes nothing from another member's card", () => {
    const cards = cardTimeOf(
      closedCards([request(0, 'a', {}, 'eng'), verdict(60, 'a', 'eng')]),
    );

    expect(holdsWithin(cards, 'pm', null, at(0), at(120))).toEqual([]);
    expect(holdsWithin(cards, 'eng', null, at(0), at(120))).toEqual([
      { startMs: at(0), endMs: at(60) },
    ]);
  });

  it('clips each card to the window it is measured in', () => {
    const cards = cardTimeOf(closedCards([request(0, 'a'), verdict(100, 'a')]));

    expect(holdsWithin(cards, null, null, at(60), at(80))).toEqual([
      { startMs: at(60), endMs: at(80) },
    ]);
  });
});

describe('turnHolds', () => {
  it('gives each CLI-timed usage row its duration and the card time inside its window', () => {
    const rows = [
      request(50, 'a'),
      verdict(70, 'a'),
      request(90, 'b'),
      verdict(120, 'b'),
      turn(100, 40),
      turn(200, 30),
    ];
    const holds = turnHolds(rows, cardTimeOf(closedCards(rows)));

    const ended = rows[4]!;
    const later = rows[5]!;
    expect(holds.get(ended.seq)).toEqual({
      memberId: null,
      kind: 'turn_complete',
      durationMs: 40 * MINUTE,
      heldMs: 20 * MINUTE,
    });
    expect(holds.get(later.seq)).toEqual({
      memberId: null,
      kind: 'turn_complete',
      durationMs: 30 * MINUTE,
      heldMs: 0,
    });
  });

  it('has no entry for a usage row without a CLI duration, nor for a row that is not usage', () => {
    const rows = [
      request(0, 'a'),
      verdict(10, 'a'),
      turn(20, null),
      row('status', 20, { status: 'running' }),
    ];

    expect([...turnHolds(rows, cardTimeOf(closedCards(rows))).keys()]).toEqual(
      [],
    );
  });
});

describe('workedNetOfCards', () => {
  it("sums each timed turn's duration less the card time inside it", () => {
    const rows = [
      request(50, 'a'),
      verdict(70, 'a'),
      turn(100, 40),
      turn(200, 20),
    ];

    expect(workedNetOfCards(rows, cardTimeOf(closedCards(rows)))).toBe(
      50 * MINUTE,
    );
  });

  it('is null when no row carried a timing', () => {
    expect(workedNetOfCards([turn(100, null)], cardTimeOf([]))).toBeNull();
  });

  it('never counts a turn below zero', () => {
    const rows = [request(0, 'a'), verdict(100, 'a'), turn(100, 5)];

    expect(workedNetOfCards(rows, cardTimeOf(closedCards(rows)))).toBe(0);
  });
});
