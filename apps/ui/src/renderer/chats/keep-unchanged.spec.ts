import { describe, expect, it } from 'vitest';

import { keepUnchanged } from './keep-unchanged';

describe('keepUnchanged', () => {
  const item = { id: 'i1', payload: { text: 'hi' } };
  const cards = (word: string) => [
    { id: 'a', entries: [{ item }], figures: { words: 'same' } },
    { id: 'b', entries: [{ item }], figures: { words: word } },
  ];

  it('answers the kept value when nothing changed', () => {
    const kept = cards('one');
    expect(keepUnchanged(kept, cards('one'))).toBe(kept);
  });

  it('makes only the card that changed a new one, and keeps its unchanged parts', () => {
    const kept = cards('one');
    const next = keepUnchanged(kept, cards('two'));

    expect(next).toEqual(cards('two'));
    expect(next[0]).toBe(kept[0]);
    expect(next[1]).not.toBe(kept[1]);
    expect(next[1]!.entries).toBe(kept[1]!.entries);
  });

  it('follows rows added, dropped and fields taken away', () => {
    const kept = cards('one');
    const more = [...cards('one'), { ...cards('one')[0]!, id: 'c' }];
    const grown = keepUnchanged(kept, more);
    expect(grown).toEqual(more);
    expect(grown[0]).toBe(kept[0]);
    expect(keepUnchanged(more, kept)).toEqual(kept);

    const queued: { id: string; queued?: boolean } = { id: 'a', queued: true };
    expect(keepUnchanged(queued, { id: 'a' })).toEqual({ id: 'a' });
    expect(keepUnchanged({ id: 'a' }, { id: 'a', queued: undefined })).toEqual({
      id: 'a',
      queued: undefined,
    });
  });

  it('keeps a map or a set that says the same, and takes one that does not', () => {
    const map = new Map([['a', { ms: 1 }]]);
    expect(keepUnchanged(map, new Map([['a', { ms: 1 }]]))).toBe(map);
    expect(keepUnchanged(map, new Map([['a', { ms: 2 }]])).get('a')).toEqual({
      ms: 2,
    });
    expect(keepUnchanged(map, new Map([['b', { ms: 1 }]])).has('b')).toBe(true);
    const set = new Set(['a']);
    expect(keepUnchanged(set, new Set(['a']))).toBe(set);
    expect(keepUnchanged(set, new Set(['b'])).has('b')).toBe(true);
  });
});
