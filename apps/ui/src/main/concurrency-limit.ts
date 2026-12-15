/**
 * A gate that lets at most `max` jobs run at once. A freed slot, a failed
 * job's included, goes to the job asked for LAST: a reader who moved on asks
 * again, and only the newest answer is still wanted. `oldestFirst` serves the
 * queue in order, for jobs that must all run.
 */
export function createLimit(
  max: number,
  options: { oldestFirst?: boolean } = {},
): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  const release = (): void => {
    const next = options.oldestFirst === true ? waiting.shift() : waiting.pop();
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
