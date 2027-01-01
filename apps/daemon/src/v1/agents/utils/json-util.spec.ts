import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { readColumn, readStringList } from './json-util';

describe('a stored JSON column', () => {
  const Names = z.array(z.string());

  it('refuses a whole value with one entry of another shape', () => {
    expect(readColumn('["a","b"]', Names)).toEqual(['a', 'b']);
    expect(readColumn('["a",1]', Names)).toBeNull();
  });

  it('keeps the strings of a list that also holds something else', () => {
    expect(readStringList('["a",1,"b"]')).toEqual(['a', 'b']);
    expect(readStringList('{"a":1}')).toEqual([]);
  });

  it.each([null, '', '[1', 'not json'])('reads %j as nothing', (column) => {
    expect(readColumn(column, Names)).toBeNull();
    expect(readStringList(column)).toEqual([]);
  });
});
