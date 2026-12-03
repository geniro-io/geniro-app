import { describe, expect, it } from 'vitest';

import {
  type BlockerCard,
  blockersRefusal,
  parseBlockedBy,
  unfinishedBlockers,
} from './task-blockers';

function board(...cards: [string, string[]][]): Map<string, BlockerCard> {
  return new Map(
    cards.map(([id, blockedBy]) => [
      id,
      { id, title: id, status: 'todo', blockedBy },
    ]),
  );
}

const refuse = (
  taskId: string | null,
  blockerIds: string[],
  cards: Map<string, BlockerCard>,
) =>
  blockersRefusal({
    taskId,
    blockerIds,
    cards,
    elsewhere: new Map(),
    name: (card) => card.id.toUpperCase(),
  });

describe('parseBlockedBy', () => {
  it('reads ids once each and a corrupt column as none', () => {
    expect(parseBlockedBy('["a","b","a"]')).toEqual(['a', 'b']);
    expect(parseBlockedBy('nope')).toEqual([]);
  });
});

describe('blockersRefusal', () => {
  it('accepts blockers that close no loop, a new card included', () => {
    const cards = board(['a', []], ['b', ['a']], ['c', []]);
    expect(refuse('c', ['a', 'b'], cards)).toBeNull();
    expect(refuse(null, ['a', 'b', 'c'], cards)).toBeNull();
  });

  it('refuses a direct loop', () => {
    const cards = board(['a', ['b']], ['b', []]);
    expect(refuse('b', ['a'], cards)).toContain(
      'A already waits on this card (A → B)',
    );
  });

  it('ignores the card’s own current blockers — the new list replaces them', () => {
    const cards = board(['a', ['b']], ['b', []]);
    expect(refuse('a', ['b'], cards)).toBeNull();
  });

  it('names a card of another project as the caller worded it', () => {
    expect(
      blockersRefusal({
        taskId: 'a',
        blockerIds: ['x'],
        cards: board(['a', []]),
        elsewhere: new Map([['x', 'OTH-4']]),
        name: (card) => card.id,
      }),
    ).toBe(
      "OTH-4 is on another project's board — only cards of the same project can block each other",
    );
  });
});

describe('unfinishedBlockers', () => {
  it('keeps the live blockers not yet done', () => {
    const cards = new Map([
      ['a', { status: 'done' }],
      ['b', { status: 'todo' }],
    ]);
    expect(unfinishedBlockers(['a', 'b', 'gone'], cards)).toEqual([
      { status: 'todo' },
    ]);
  });
});
