import { describe, expect, it } from 'vitest';

import { wordsWithin } from './users-words';

describe('wordsWithin', () => {
  it('finds a quote whatever its case, spacing and quote marks, only as whole words', () => {
    const text = 'For the  webhook queue take «Exponential», ok?';

    expect(
      wordsWithin(text, 'webhook queue take "exponential"'),
    ).not.toBeNull();
    expect(wordsWithin(text, 'web')).toBeNull();
    expect(wordsWithin(text, 'take linear')).toBeNull();
    expect(wordsWithin(text, ' .. ')).toBeNull();
  });
});
