import { describe, expect, it } from 'vitest';

import type { ItemKind } from '../../runs/runs.types';
import type { ItemWire } from '../chat.types';
import {
  foldWaitingCards,
  newestRecommendationsSeq,
} from './waiting-cards.fold';

function row(seq: number, kind: ItemKind, payload: unknown): ItemWire {
  return {
    id: `i${seq}`,
    runId: 'run',
    memberId: null,
    seq,
    kind,
    role: null,
    payload,
    createdAt: new Date(seq * 1000).toISOString(),
  };
}

const lessons = (seq: number, ...ids: string[]) =>
  row(seq, 'lessons', { proposals: ids.map((id) => ({ id })) });
const outcome = (seq: number, proposalId: string) =>
  row(seq, 'lesson_outcome', { proposalId, status: 'saved' });
const seqs = (rows: ItemWire[]) => rows.map((entry) => entry.seq);

describe('foldWaitingCards', () => {
  it('lists the outcomes of a waiting lessons card, never those of a decided one', () => {
    const rows = [
      lessons(1, 'a'),
      outcome(2, 'a'),
      lessons(3, 'b', 'c'),
      outcome(4, 'b'),
    ];

    expect(seqs(foldWaitingCards(rows, new Set()))).toEqual([3, 4]);
  });

  it('lists a recommendations card and a lessons card together, in seq order', () => {
    const rows = [
      lessons(1, 'a'),
      row(2, 'recommendations', { items: [{ id: 'W-1' }] }),
    ];

    expect(seqs(foldWaitingCards(rows, new Set()))).toEqual([1, 2]);
  });

  it('reads an Apply that names an older card as not applying the newest', () => {
    const rows = [
      row(1, 'recommendations', { items: [{ id: 'W-1' }] }),
      row(2, 'recommendations', { items: [{ id: 'W-1' }] }),
    ];

    expect(seqs(foldWaitingCards(rows, new Set([1])))).toEqual([2]);
  });
});

describe('newestRecommendationsSeq', () => {
  it('is null when the run holds no recommendations card', () => {
    expect(newestRecommendationsSeq([lessons(1, 'a')])).toBeNull();
  });
});
