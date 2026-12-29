import { describe, expect, it } from 'vitest';

import { cutMiddle } from './middle-cut-text';

const upTo = (letters: number) => (candidate: string) =>
  [...candidate].length <= letters;

describe('cutMiddle', () => {
  it('leaves a text that fits alone', () => {
    expect(cutMiddle('docs/api', upTo(8))).toBe('docs/api');
  });

  it('keeps both ends of a path and uses all the room it is given', () => {
    const cut = cutMiddle('/Users/ada/work/shop/src/gateway', upTo(15));

    expect(cut).toBe('/Users/…gateway');
  });

  it('never splits a letter made of two code units', () => {
    expect(cutMiddle('🎯🎯🎯🎯🎯🎯', upTo(3))).toBe('🎯…🎯');
  });
});
