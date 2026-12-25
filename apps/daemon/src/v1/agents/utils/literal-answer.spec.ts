import { describe, expect, it } from 'vitest';

import { literalAnswer, literalMark } from './literal-answer';

describe('literalAnswer', () => {
  it.each(['/compact', '/privacy', '/clear all', '\n/usr/local'])(
    'puts prose ahead of %j and keeps the user’s own words for the row',
    (answer) => {
      const words = literalAnswer(answer);
      expect(words.text.startsWith('/')).toBe(false);
      expect(words.text.endsWith(answer)).toBe(true);
      expect(words.storedText).toBe(answer);
      expect(literalMark(words)).toEqual({ literal: true });
    },
  );

  it('leaves any other answer as it is, unmarked', () => {
    expect(literalAnswer('Amber and/or Indigo')).toEqual({
      text: 'Amber and/or Indigo',
    });
    expect(literalMark(literalAnswer('Amber'))).toEqual({});
    expect(literalMark({ text: 'the key is 42', storedText: '•••' })).toEqual(
      {},
    );
  });
});
