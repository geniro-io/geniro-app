import { describe, expect, it } from 'vitest';

import { vocabularyHint } from './transcriber';

describe('vocabularyHint', () => {
  it('ends the list as a sentence, so the text keeps its capitals and full stops', () => {
    expect(vocabularyHint(['pnpm full-check', 'commit'])).toEqual([
      'pnpm full-check',
      'commit.',
    ]);
    expect(vocabularyHint(['Node.js', 'Yahoo!'])).toEqual([
      'Node.js',
      'Yahoo!',
    ]);
    expect(vocabularyHint([])).toEqual([]);
  });
});
