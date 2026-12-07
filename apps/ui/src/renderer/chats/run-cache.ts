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
  const values = new Map<string, T>();
  return {
    save(runId, value) {
      values.delete(runId);
      values.set(runId, value);
      const oldest = values.keys().next();
      if (values.size > cap && !oldest.done) {
        values.delete(oldest.value);
      }
    },
    take(runId) {
      const value = values.get(runId);
      values.delete(runId);
      return value;
    },
    peek(runId) {
      return values.get(runId);
    },
    clear() {
      values.clear();
    },
  };
}
