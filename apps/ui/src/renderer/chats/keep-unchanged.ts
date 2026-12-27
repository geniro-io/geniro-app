import { useMemo, useRef } from 'react';

function isPlain(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * `next` with every part that says what `kept` said at the same place taken from
 * `kept` — a memoized reader of an unchanged part then has nothing to redraw.
 * Only arrays, maps, sets and plain objects are looked into, and a map or a set
 * is kept whole or not at all.
 */
export function keepUnchanged<T>(kept: T, next: T): T {
  if (Object.is(kept, next)) {
    return next;
  }
  if (Array.isArray(kept) && Array.isArray(next)) {
    const merged = next.map((value, index) =>
      keepUnchanged(kept[index] as unknown, value as unknown),
    );
    return merged.length === kept.length &&
      merged.every((value, index) => Object.is(value, kept[index]))
      ? kept
      : (merged as T);
  }
  if (kept instanceof Map && next instanceof Map) {
    return kept.size === next.size &&
      [...next].every(
        ([key, value]) =>
          kept.has(key) &&
          Object.is(
            keepUnchanged(kept.get(key) as unknown, value as unknown),
            kept.get(key),
          ),
      )
      ? kept
      : next;
  }
  if (kept instanceof Set && next instanceof Set) {
    return kept.size === next.size &&
      [...next].every((value) => kept.has(value))
      ? kept
      : next;
  }
  if (isPlain(kept) && isPlain(next)) {
    const keys = Object.keys(next);
    const merged = Object.fromEntries(
      keys.map((key) => [key, keepUnchanged(kept[key], next[key])]),
    );
    return keys.length === Object.keys(kept).length &&
      keys.every((key) => key in kept && Object.is(merged[key], kept[key]))
      ? kept
      : (merged as T);
  }
  return next;
}

/** {@link keepUnchanged} against what the last render drew. */
export function useKeptUnchanged<T>(next: T): T {
  const kept = useRef(next);
  return useMemo(
    () => (kept.current = keepUnchanged(kept.current, next)),
    [next],
  );
}
