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

export function createBoundedCache<T>(
  cap: number,
  weigh: (key: string, value: T) => number = () => 1,
): RunCache<T> {
  const values = new Map<string, { value: T; weight: number }>();
  let held = 0;
  const drop = (key: string): void => {
    const entry = values.get(key);
    if (entry !== undefined) {
      values.delete(key);
      held -= entry.weight;
    }
  };
  return {
    save(key, value) {
      drop(key);
      const weight = weigh(key, value);
      if (weight > cap) {
        return;
      }
      values.set(key, { value, weight });
      held += weight;
      for (const oldest of values.keys()) {
        if (held <= cap) {
          break;
        }
        drop(oldest);
      }
    },
    take(key) {
      const entry = values.get(key);
      drop(key);
      return entry?.value;
    },
    peek(key) {
      return values.get(key)?.value;
    },
    clear() {
      values.clear();
      held = 0;
    },
  };
}
