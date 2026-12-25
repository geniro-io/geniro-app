import { describe, expect, it } from 'vitest';

import { highlightRuns } from './highlighted-text';

describe('highlightRuns', () => {
  it('flags each matched word, case-insensitively, and nothing without a query', () => {
    expect(highlightRuns('Gateway client rules', 'gateway RULES')).toEqual([
      { text: 'Gateway', hit: true },
      { text: ' client ', hit: false },
      { text: 'rules', hit: true },
    ]);
    expect(highlightRuns('abc', '  ')).toEqual([{ text: 'abc', hit: false }]);
  });

  it('takes regex characters in a query literally', () => {
    expect(highlightRuns('a (b) c', '(b)')).toEqual([
      { text: 'a ', hit: false },
      { text: '(b)', hit: true },
      { text: ' c', hit: false },
    ]);
  });
});
