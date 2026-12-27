import { describe, expect, it } from 'vitest';

import { tipEdge } from './run-waterfall-gantt';

describe('tipEdge', () => {
  it('stands past the pointer while there is room for all of it', () => {
    expect(tipEdge(100, 200, 1000)).toBeGreaterThan(100);
  });

  it('turns to the other side of the pointer near the far edge', () => {
    const left = tipEdge(900, 200, 1000);

    expect(left + 200).toBeLessThan(900);
  });

  it('stays whole on a phone, where neither side has room', () => {
    const left = tipEdge(200, 340, 360);

    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + 340).toBeLessThanOrEqual(360);
  });
});
