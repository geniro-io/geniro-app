import { describe, expect, it } from 'vitest';

import { keepIfSame } from './same-read';

describe('keepIfSame', () => {
  it('keeps the held value when the next one holds the same data', () => {
    const held = { recentFolders: ['/a', '/b'], practice: { done: ['x'] } };
    const next = { recentFolders: ['/a', '/b'], practice: { done: ['x'] } };

    expect(keepIfSame(held, next)).toBe(held);
  });

  it('takes the next value when its data differs', () => {
    const held = ['/a'];
    const next = ['/a', '/b'];

    expect(keepIfSame(held, next)).toBe(next);
  });

  it('takes the next value over a held null', () => {
    const next = ['/a'];

    expect(keepIfSame<string[] | null>(null, next)).toBe(next);
  });
});
