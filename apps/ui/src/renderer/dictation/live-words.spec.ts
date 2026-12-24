import { describe, expect, it } from 'vitest';

import { endOfKnown, LiveWords, wordsOf } from './live-words';

const shown = (words: LiveWords): string =>
  `${words.fixedWords.join(' ')}|${words.looseWords.join(' ')}`;

describe('endOfKnown', () => {
  it.each([
    ['one two', 'one two three', 2],
    ['One, two.', 'one two three', 2],
    ['сделай кометы', 'сделай commit и push', 2],
    ['one two three', 'one three four', 2],
    ['one two', '', 0],
    ['', 'one', 0],
  ])('%j in %j ends at %i', (known, next, end) => {
    expect(endOfKnown(wordsOf(known), wordsOf(next))).toBe(end);
  });
});

describe('LiveWords', () => {
  it('fixes a word two hearings agree on, and changes only the words after it', () => {
    const words = new LiveWords();
    words.hear({ settled: '', tail: 'сделай рыбу' });
    expect(shown(words)).toBe('|сделай рыбу');
    words.hear({ settled: '', tail: 'сделай rebase на' });
    expect(shown(words)).toBe('сделай|rebase на');
    words.hear({ settled: '', tail: 'Сделай, rebase на develop' });
    expect(shown(words)).toBe('сделай rebase на|develop');
  });

  it('settles a stretch and keeps words of the next one it had fixed already', () => {
    const words = new LiveWords();
    words.hear({ settled: '', tail: 'first one. Second' });
    words.hear({ settled: '', tail: 'first one. Second is' });
    expect(shown(words)).toBe('first one. Second|is');
    words.hear({ settled: 'first one.', tail: 'Second is here' });
    expect(shown(words)).toBe('first one. Second|is here');
    words.hear({ settled: '', tail: 'second is here now' });
    expect(shown(words)).toBe('first one. Second is here|now');
  });

  it('says a repeated sentence as often as it was said', () => {
    const words = new LiveWords();
    words.hear({ settled: 'да', tail: '' });
    words.hear({ settled: 'да', tail: '' });
    words.hear({ settled: '', tail: '' });
    expect(shown(words)).toBe('да да|');
  });

  it('gives the rest of the final text after words that stay', () => {
    const words = new LiveWords();
    words.hear({ settled: 'one two', tail: 'three' });
    expect(words.after(2, 'One too three four.')).toEqual(['three', 'four.']);
  });
});
