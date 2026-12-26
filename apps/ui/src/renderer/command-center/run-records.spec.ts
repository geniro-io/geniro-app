import { describe, expect, it } from 'vitest';

import { type RunRecords, withRunRecord } from './run-records';

describe('withRunRecord', () => {
  it('sets a record last, and moves one set again to last without dropping another', () => {
    const records: RunRecords<number> = { a: 1, b: 2 };

    const added = withRunRecord(records, 'c', 3, 10);
    expect(Object.keys(added)).toEqual(['a', 'b', 'c']);

    const moved = withRunRecord(records, 'a', 4, 10);
    expect(Object.keys(moved)).toEqual(['b', 'a']);
    expect(moved.a).toBe(4);
  });
});
