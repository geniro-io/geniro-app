import { describe, expect, it } from 'vitest';

import { createLimit, mapLimited } from './concurrency-limit';

interface Gate {
  promise: Promise<void>;
  open: () => void;
}

function gate(): Gate {
  let open = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe('createLimit', () => {
  it('runs at most the limit at once and starts the job asked for last as a slot frees', async () => {
    const limit = createLimit(2);
    const started: string[] = [];
    const gates = new Map<string, Gate>(
      ['a', 'b', 'c', 'd'].map((name) => [name, gate()]),
    );
    const jobs = ['a', 'b', 'c', 'd'].map((name) =>
      limit(async () => {
        started.push(name);
        await gates.get(name)!.promise;
        return name;
      }),
    );

    await settle();
    expect(started).toEqual(['a', 'b']);

    gates.get('b')!.open();
    await settle();
    expect(started).toEqual(['a', 'b', 'd']);

    gates.get('a')!.open();
    await settle();
    expect(started).toEqual(['a', 'b', 'd', 'c']);

    gates.get('c')!.open();
    gates.get('d')!.open();
    expect(await Promise.all(jobs)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('serves the oldest waiting job first when asked to', async () => {
    const limit = createLimit(1, { oldestFirst: true });
    const first = gate();
    const order: string[] = [];
    const running = limit(async () => {
      order.push('first');
      await first.promise;
    });
    const second = limit(async () => {
      order.push('second');
    });
    const third = limit(async () => {
      order.push('third');
    });

    first.open();
    await Promise.all([running, second, third]);

    expect(order).toEqual(['first', 'second', 'third']);
  });

  it('frees the slot of a job that fails, and rejects only that job', async () => {
    const limit = createLimit(1);
    const failing = limit(() => Promise.reject(new Error('boom')));
    const next = limit(() => Promise.resolve('ran'));

    await expect(failing).rejects.toThrow('boom');
    expect(await next).toBe('ran');
  });

  it('frees the slot of a job that throws before it returns a promise', async () => {
    const limit = createLimit(1);
    const throwing = limit(() => {
      throw new Error('sync boom');
    });
    const next = limit(() => Promise.resolve('ran'));

    await expect(throwing).rejects.toThrow('sync boom');
    expect(await next).toBe('ran');
  });

  it('hands a freed slot to the job that waited longest, never to a caller arriving as it frees', async () => {
    const limit = createLimit(1);
    const first = gate();
    const order: string[] = [];
    const running = limit(async () => {
      order.push('first');
      await first.promise;
    });
    const waiting = limit(async () => {
      order.push('waiting');
    });

    first.open();
    await running;
    const late = limit(async () => {
      order.push('late');
    });
    await Promise.all([waiting, late]);

    expect(order).toEqual(['first', 'waiting', 'late']);
  });
});

describe('mapLimited', () => {
  it('keeps the input order and never has more than the limit in flight', async () => {
    let inFlight = 0;
    let peak = 0;

    const out = await mapLimited([5, 1, 4, 2, 3], 2, async (value) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => {
        setTimeout(resolve, value);
      });
      inFlight -= 1;
      return value * 10;
    });

    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
  });

  it('answers an empty list without running anything', async () => {
    expect(await mapLimited([], 3, () => Promise.resolve(1))).toEqual([]);
  });
});
