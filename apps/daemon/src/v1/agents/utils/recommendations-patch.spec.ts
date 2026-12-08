import { describe, expect, it } from 'vitest';

import type { RecommendationsPatch } from '../chat.types';
import { patchedCard, readableEntriesOf } from './recommendations-patch';

const HELD = {
  summary: 'kept',
  hotspots: [{ title: 'Loops', why: 're-reads the diff', items: ['W-1'] }],
  items: [
    {
      id: 'W-1',
      target: 'team',
      title: 'Parallel reviewers',
      change: 'old change',
    },
    { id: 'R-1', target: 'repo', title: 'Check', change: 'keep me' },
  ],
  members: [
    {
      member: 'reviewer',
      usefulness: 4,
      quality: 2,
      verdict: 'tune',
      items: ['W-1'],
    },
  ],
};

function cardOf(patch: RecommendationsPatch): Record<string, unknown> {
  return patchedCard(HELD, patch).card;
}

describe('patchedCard', () => {
  it('drops a stray top-level key a kept card was refused for, which no patch could name', () => {
    const patched = patchedCard({ ...HELD, totals: { costUsd: 1 } }, {});
    expect(patched.card).not.toHaveProperty('totals');
  });

  it('merges an entry by its id, each field sent replacing that field and the rest staying', () => {
    const card = cardOf({ items: [{ id: 'W-1', change: 'new change' }] });

    expect(card.items).toEqual([
      {
        id: 'W-1',
        target: 'team',
        title: 'Parallel reviewers',
        change: 'new change',
      },
      { id: 'R-1', target: 'repo', title: 'Check', change: 'keep me' },
    ]);
  });

  it('merges a hotspot by its title and a member by its name', () => {
    const card = cardOf({
      hotspots: [{ title: 'Loops', items: ['W-1', 'R-1'] }],
      members: [{ member: 'reviewer', quality: 5 }],
    });

    expect(card.hotspots).toEqual([
      { title: 'Loops', why: 're-reads the diff', items: ['W-1', 'R-1'] },
    ]);
    expect(card.members).toEqual([
      {
        member: 'reviewer',
        usefulness: 4,
        quality: 5,
        verdict: 'tune',
        items: ['W-1'],
      },
    ]);
  });

  it('appends a key it does not hold as a whole entry', () => {
    const card = cardOf({
      items: [{ id: 'W-2', target: 'team', title: 'New', change: 'added' }],
    });

    expect(card.items).toHaveLength(3);
    expect(card.items).toContainEqual({
      id: 'W-2',
      target: 'team',
      title: 'New',
      change: 'added',
    });
    expect(card.items).toContainEqual(HELD.items[0]);
  });

  it('takes a removed entry off the card, and notes a removal of one it does not hold without refusing', () => {
    const card = cardOf({
      remove: { items: ['R-1'], hotspots: ['Loops'] },
    });

    expect(card.items).toEqual([HELD.items[0]]);
    expect(card.hotspots).toEqual([]);

    const absentItem = patchedCard(HELD, { remove: { items: ['W-9'] } });
    expect(absentItem.notes).toEqual([
      'remove names item W-9, which is not on the card — nothing to remove',
    ]);
    expect(absentItem.card.items).toEqual(HELD.items);
    expect(patchedCard(HELD, { remove: { hotspots: ['Nope'] } }).notes).toEqual(
      [
        'remove names hotspot Nope, which is not on the card — nothing to remove',
      ],
    );
  });

  it('replaces the summary when the patch sends one', () => {
    expect(cardOf({ summary: 'new' }).summary).toBe('new');
    expect(cardOf({}).summary).toBe('kept');
  });

  it('keeps members absent when the card has none and the patch names none', () => {
    const bare = {
      hotspots: [],
      items: HELD.items,
    };
    const result = patchedCard(bare, { summary: 'x' });

    expect('members' in result.card).toBe(false);
  });

  it('does not change the card it was given', () => {
    const before = structuredClone(HELD);

    patchedCard(HELD, {
      items: [{ id: 'W-1', change: 'changed' }],
      remove: { items: ['R-1'] },
      summary: 'other',
    });

    expect(HELD).toEqual(before);
  });
});

describe('readableEntriesOf', () => {
  it('keeps every list whole past its count cap, so the other checks still run', () => {
    const hotspots = Array.from({ length: 9 }, (_, index) => ({
      title: `Spot ${index}`,
      why: 'slow',
      items: [],
    }));
    const read = readableEntriesOf({ hotspots, items: [] });

    expect(read?.whole).toBe(true);
    expect(read?.report.hotspots).toHaveLength(9);
  });

  it('leaves out an entry that does not read and says the card is not whole', () => {
    const read = readableEntriesOf({
      hotspots: [{ title: 'Ok', why: 'slow', items: [] }, { title: 3 }],
      items: [],
    });

    expect(read?.whole).toBe(false);
    expect(read?.report.hotspots).toEqual([
      { title: 'Ok', why: 'slow', items: [] },
    ]);
  });

  it('reads nothing of a card with no entry that reads', () => {
    expect(readableEntriesOf({ hotspots: 'x', items: [{}] })).toBeNull();
  });
});
