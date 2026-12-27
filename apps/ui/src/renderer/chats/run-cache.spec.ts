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
  const byLength = (): ReturnType<typeof createBoundedCache<string>> =>
    createBoundedCache<string>(10, (key) => key.length);

  it('keeps the total weight under the cap, dropping the oldest first', () => {
    const cache = byLength();
    cache.save('aaaa', 'a');
    cache.save('bbbb', 'b');
    cache.save('cccc', 'c');

    expect(cache.peek('aaaa')).toBeUndefined();
    expect(cache.peek('bbbb')).toBe('b');
    expect(cache.peek('cccc')).toBe('c');
  });

  it('frees the weight of what was taken or saved again', () => {
    const cache = byLength();
    cache.save('aaaa', 'a');
    cache.save('bbbb', 'b');
    cache.take('aaaa');
    cache.save('cccc', 'c');
    cache.save('cccc', 'c2');

    expect(cache.peek('bbbb')).toBe('b');
    expect(cache.peek('cccc')).toBe('c2');
  });

  it('refuses one entry heavier than the cap and keeps the rest', () => {
    const cache = byLength();
    cache.save('aaaa', 'a');
    cache.save('b'.repeat(11), 'b');

    expect(cache.peek('b'.repeat(11))).toBeUndefined();
    expect(cache.peek('aaaa')).toBe('a');
  });
});
