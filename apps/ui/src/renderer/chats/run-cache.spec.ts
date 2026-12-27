import { describe, expect, it } from 'vitest';

import { createBoundedCache, createRunCache, RUN_CACHE_CAP } from './run-cache';

describe('createRunCache', () => {
  it('gives a saved value back once, then forgets it', () => {
    const cache = createRunCache<string>();
    cache.save('r1', 'one');

    expect(cache.take('r1')).toBe('one');
    expect(cache.take('r1')).toBeUndefined();
  });

  it('keeps the cap, dropping the run saved longest ago', () => {
    expect(RUN_CACHE_CAP).toBe(8);
    const cache = createRunCache<string>();
    for (let i = 0; i <= RUN_CACHE_CAP; i += 1) {
      cache.save('r' + i, 'v' + i);
    }

    expect(cache.take('r0')).toBeUndefined();
    expect(cache.take('r1')).toBe('v1');
  });

  it('moves a run saved again to the newest place', () => {
    const cache = createRunCache<string>();
    for (let i = 0; i < RUN_CACHE_CAP; i += 1) {
      cache.save('r' + i, 'v' + i);
    }
    cache.save('r0', 'again');
    cache.save('r8', 'v8');

    expect(cache.take('r1')).toBeUndefined();
    expect(cache.take('r0')).toBe('again');
  });

  it('does not move a run it only peeked at', () => {
    const cache = createRunCache<string>();
    for (let i = 0; i < RUN_CACHE_CAP; i += 1) {
      cache.save('r' + i, 'v' + i);
    }
    cache.peek('r0');
    cache.save('r8', 'v8');

    expect(cache.take('r0')).toBeUndefined();
    expect(cache.take('r1')).toBe('v1');
  });
});

describe('createBoundedCache', () => {
  const byValue = (): ReturnType<typeof createBoundedCache<number>> =>
    createBoundedCache<number>(10, (_key, value) => value);

  it('keeps the total weight under the cap, dropping the oldest first', () => {
    const cache = byValue();
    cache.save('a', 4);
    cache.save('b', 4);
    cache.save('c', 4);

    expect(cache.peek('a')).toBeUndefined();
    expect(cache.peek('b')).toBe(4);
    expect(cache.peek('c')).toBe(4);
  });

  it('frees the weight of what was taken or saved again', () => {
    const cache = byValue();
    cache.save('a', 4);
    cache.save('b', 4);
    cache.take('a');
    cache.save('c', 6);
    cache.save('c', 5);

    expect(cache.peek('b')).toBe(4);
    expect(cache.peek('c')).toBe(5);
  });

  it('refuses one entry heavier than the cap and keeps the rest', () => {
    const cache = byValue();
    cache.save('a', 4);
    cache.save('b', 11);

    expect(cache.peek('b')).toBeUndefined();
    expect(cache.peek('a')).toBe(4);
  });
});
