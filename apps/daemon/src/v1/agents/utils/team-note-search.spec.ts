import { describe, expect, it } from 'vitest';

import { searchTeamNotes } from './team-note-search';

const note = (seq: number, text: string, subject: string | null = null) => ({
  seq,
  text,
  subject,
});
const NOTES = [
  note(1, 'the stand boots with boot.mjs on port 47625'),
  note(2, 'the stand needs a JVM'),
  note(3, 'платежи повторяются с ключом заказа', 'ticket:SHOP-4'),
  note(4, 'the port is taken on this Mac'),
];
const author = (): string => 'Builder';
const seqs = (query: string, meaning: number[] = []): number[] =>
  searchTeamNotes(NOTES, query, author, meaning).found.map(({ seq }) => seq);

describe('searchTeamNotes', () => {
  it('matches the start of a word, in any script, the subject and the author too', () => {
    expect(seqs('boot')).toEqual([1]);
    expect(seqs('платеж')).toEqual([3]);
    expect(seqs('SHOP-4')).toEqual([3]);
    expect(seqs('builder jvm')).toEqual([2]);
    expect(seqs('oot')).toEqual([]);
  });

  it('prefers notes holding every word, and falls back to any word with the rarer one first', () => {
    expect(searchTeamNotes(NOTES, 'stand port', author)).toMatchObject({
      matched: 'every-word',
      found: [{ seq: 1 }],
    });
    const loose = searchTeamNotes(NOTES, 'jvm port rust', author);
    expect(loose.matched).toBe('any-word');
    expect(loose.found.map(({ seq }) => seq)).toEqual([2, 4, 1]);
  });

  it('puts a note both readings find ahead of one only a reading finds', () => {
    expect(seqs('port', [2, 1])).toEqual([1, 4, 2]);
    expect(searchTeamNotes(NOTES, 'rust', author, [2]).matched).toBe('meaning');
  });

  it('finds nothing for words no note holds', () => {
    expect(searchTeamNotes(NOTES, 'rust', author)).toEqual({
      found: [],
      matched: null,
    });
  });
});
