import { describe, expect, it } from 'vitest';

import {
  hasHiddenText,
  hiddenCharactersOf,
  withoutHiddenText,
} from './hidden-text';

const EMOJI = '👩‍🚀 ❤️ 👍🏽';

describe('hidden text', () => {
  it.each([
    ['a bidirectional override', 'a\u202Eb'],
    ['a zero-width space', 'a\u200Bb'],
    ['a joiner between letters', 'a\u200Db'],
    ['a run of variation selectors', 'a\uFE01\uFE02b'],
    ['an invisible tag', 'a\u{E0041}b'],
    ['a control character', 'a\u0007b'],
    ['a line separator', 'a\u2028b'],
  ])('finds %s, names it, and takes it out leaving the rest', (_what, text) => {
    expect(hasHiddenText(text, true)).toBe(true);
    expect(hiddenCharactersOf(text)).not.toEqual([]);
    expect(withoutHiddenText(`${EMOJI} ${text} ${EMOJI}`, true)).toBe(
      `${EMOJI} ab ${EMOJI}`,
    );
  });

  it('leaves emoji whole and calls them nothing hidden', () => {
    expect(hasHiddenText(EMOJI, false)).toBe(false);
    expect(hiddenCharactersOf(EMOJI)).toEqual([]);
    expect(withoutHiddenText(EMOJI, false)).toBe(EMOJI);
  });

  it('keeps line breaks and tabs only where they are allowed', () => {
    expect(withoutHiddenText('a\n\tb', true)).toBe('a\n\tb');
    expect(withoutHiddenText('a\n\tb', false)).toBe('ab');
  });
});
