import { describe, expect, it } from 'vitest';

import { createRunCache, RUN_CACHE_CAP } from './run-cache';

describe('createRunCache', () => {
  it('gives a saved value back once, then forgets it', () => {
    const cache = createRunCache<string>();
    cache.save('r1', 'one');

    expect(cache.take('r1')).toBe('one');
    expect(cache.take('r1')).toBeUndefined();
  });

  it('answers nothing for a run it never saw', () => {
    expect(createRunCache<string>().take('r1')).toBeUndefined();
    expect(createRunCache<string>().peek('r1')).toBeUndefined();
  });

  it('peeks at a saved value without taking it', () => {
    const cache = createRunCache<string>();
    cache.save('r1', 'one');

    expect(cache.peek('r1')).toBe('one');
    expect(cache.peek('r1')).toBe('one');
    expect(cache.take('r1')).toBe('one');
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

  it('drops every saved value on clear', () => {
    const cache = createRunCache<string>();
    cache.save('r1', 'one');
    cache.save('r2', 'two');
    cache.clear();

    expect(cache.peek('r1')).toBeUndefined();
    expect(cache.take('r2')).toBeUndefined();
  });
});
