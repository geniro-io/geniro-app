import { describe, expect, it } from 'vitest';

import { sourceOffsetOf } from './description-caret';

describe('sourceOffsetOf', () => {
  it('skips the emphasis marks the rendering does not show', () => {
    expect(sourceOffsetOf('a **bold** word', 'a bo')).toBe(6);
  });

  it('skips a task item’s box and bullet', () => {
    expect(sourceOffsetOf('- [ ] ship it', 'ship')).toBe(10);
  });

  it('skips a link’s brackets and target', () => {
    expect(sourceOffsetOf('See [the spec](#spec) now', 'See the')).toBe(8);
  });

  it('skips the numbering of an ordered item', () => {
    expect(sourceOffsetOf('1. item', 'item')).toBe(7);
  });

  it('reads a line break in the source as the space the rendering shows', () => {
    expect(sourceOffsetOf('one\n\ntwo', 'one two')).toBe(8);
  });

  it('answers 0 before any rendered text', () => {
    expect(sourceOffsetOf('**bold**', '')).toBe(0);
  });

  it('answers the source end for a rendering longer than its source', () => {
    expect(sourceOffsetOf('ab', 'abc')).toBe(2);
  });
});
