/**
 * A gate that lets at most `max` jobs run at once. A job that has to wait
 * takes the slot of the one that ends, in the order they asked, and a job that
 * fails gives its slot back like one that succeeds.
 */
export function createLimit(
  max: number,
): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  const release = (): void => {
    const next = waiting.shift();
    if (next === undefined) {
      running -= 1;
    } else {
      next();
    }
  };
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (running < max) {
      running += 1;
    } else {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    }
    try {
      return await job();
    } finally {
      release();
    }
  };
}

/** Runs `work` over every item, at most `limit` at a time, keeping the input order. */
export function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const run = createLimit(limit);
  return Promise.all(items.map((item) => run(() => work(item))));
}
