import { describe, expect, it } from 'vitest';

import { pathIsInside } from './path-inside';

describe('pathIsInside', () => {
  it('holds for the folder itself and anything under it', () => {
    expect(pathIsInside('/a/b', '/a/b')).toBe(true);
    expect(pathIsInside('/a/b/c/d', '/a/b')).toBe(true);
    expect(pathIsInside('/a/b/c', '/a/b/')).toBe(true);
  });

  it('does not hold for a sibling sharing the name prefix or a parent', () => {
    expect(pathIsInside('/a/b-copy', '/a/b')).toBe(false);
    expect(pathIsInside('/a', '/a/b')).toBe(false);
  });
});
