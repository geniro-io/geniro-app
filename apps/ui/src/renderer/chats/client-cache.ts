/** One request per question and daemon client for `ttlMs`, in flight included; a failed one is forgotten. */
export function createClientCache<T>(
  ttlMs: number,
): (
  client: object,
  key: string,
  load: () => Promise<T>,
  now?: number,
) => Promise<T> {
  const cache = new WeakMap<
    object,
    Map<string, { at: number; value: Promise<T> }>
  >();
  return (client, key, load, now = Date.now()) => {
    const byKey =
      cache.get(client) ?? new Map<string, { at: number; value: Promise<T> }>();
    cache.set(client, byKey);
    const held = byKey.get(key);
    if (held !== undefined && now - held.at < ttlMs) {
      return held.value;
    }
    const entry = { at: now, value: load() };
    byKey.set(key, entry);
    entry.value.catch(() => {
      if (byKey.get(key) === entry) {
        byKey.delete(key);
      }
    });
    return entry.value;
  };
}
