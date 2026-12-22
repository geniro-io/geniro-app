import { describe, expect, it } from 'vitest';

import { sourceOffsetOf } from './description-caret';

describe('sourceOffsetOf', () => {
  it('skips the emphasis marks the rendering does not show', () => {
    expect(sourceOffsetOf('a **bold** word', 'a bo')).toBe(6);
  });

  it('answers 0 before any rendered text', () => {
    expect(sourceOffsetOf('**bold**', '')).toBe(0);
  });

  it('answers the source end for a rendering longer than its source', () => {
    expect(sourceOffsetOf('ab', 'abc')).toBe(2);
  });
});
