/** How many runs one window keeps a value for; the run on screen is not among them. */
export const RUN_CACHE_CAP = 8;

export interface RunCache<T> {
  save(runId: string, value: T): void;
  take(runId: string): T | undefined;
  peek(runId: string): T | undefined;
  clear(): void;
}

/**
 * A bounded LRU keyed by run. A value saved again moves to the newest place, and
 * past the cap the oldest one goes. Taking a value removes it; peeking reads it
 * and leaves both the value and its place alone.
 */
export function createRunCache<T>(cap: number = RUN_CACHE_CAP): RunCache<T> {
  return createBoundedCache<T>(cap);
}

/**
 * The same LRU over any key, holding at most `cap` of the weight `weigh` gives
 * each key; an entry heavier than the cap is not kept at all.
 */
export function createBoundedCache<T>(
  cap: number,
  weigh: (key: string) => number = () => 1,
): RunCache<T> {
  const values = new Map<string, T>();
  let held = 0;
  const drop = (key: string): void => {
    if (values.delete(key)) {
      held -= weigh(key);
    }
  };
  return {
    save(key, value) {
      drop(key);
      if (weigh(key) > cap) {
        return;
      }
      values.set(key, value);
      held += weigh(key);
      for (const oldest of values.keys()) {
        if (held <= cap) {
          break;
        }
        drop(oldest);
      }
    },
    take(key) {
      const value = values.get(key);
      drop(key);
      return value;
    },
    peek(key) {
      return values.get(key);
    },
    clear() {
      values.clear();
      held = 0;
    },
  };
}
