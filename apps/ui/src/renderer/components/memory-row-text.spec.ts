import { describe, expect, it } from 'vitest';

import { forgottenNoteOf, trackLineOf } from './memory-row-text';

describe('forgottenNoteOf', () => {
  it('is the reason alone when no purge day is set', () => {
    expect(
      forgottenNoteOf({
        forgetReason: 'superseded by the monorepo move',
        purgeAt: null,
      }),
    ).toBe('superseded by the monorepo move');
  });

  it('appends the purge day to the reason', () => {
    expect(
      forgottenNoteOf({
        forgetReason: '3 threads marked it not useful',
        purgeAt: '2026-12-15T12:00:00.000Z',
      }),
    ).toBe('3 threads marked it not useful · deleted for good on Dec 15');
  });

  it('names the purge day alone when the entry was forgotten with no reason', () => {
    expect(
      forgottenNoteOf({
        forgetReason: null,
        purgeAt: '2026-12-15T12:00:00.000Z',
      }),
    ).toBe('Deleted for good on Dec 15');
  });
});

describe('trackLineOf', () => {
  it('reads the four figures in order', () => {
    expect(
      trackLineOf({
        memoryId: 'm',
        indexShows: 3,
        reads: 2,
        helped: 1,
        notUseful: 0,
      }),
    ).toBe('Shown in 3 runs · read 2 · helped 1 · not useful 0');
  });

});
