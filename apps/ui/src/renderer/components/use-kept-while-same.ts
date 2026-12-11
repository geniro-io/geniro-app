import { useMemo, useState } from 'react';

/**
 * `built` as the caller last saw it while `same` says nothing changed, so a
 * value rebuilt on every render keeps one identity until its content moves
 * and the readers memoized on it are not drawn again for nothing.
 */
export function useKeptWhileSame<T>(
  built: T,
  same: (next: T, kept: T) => boolean,
): T {
  const [held, setHeld] = useState({ built, kept: built });
  if (held.built !== built) {
    const kept = same(built, held.kept) ? held.kept : built;
    setHeld({ built, kept });
    return kept;
  }
  return held.kept;
}

/**
 * Each item of `built` as the caller last saw it under the same id while
 * `same` says it did not change, so a memoized reader of one item is not
 * drawn again when another item of the list moves.
 */
export function useKeptEachWhileSame<T>(
  built: readonly T[],
  idOf: (item: T) => string,
  same: (next: T, kept: T) => boolean,
): readonly T[] {
  const [seen] = useState(() => new Map<string, T>());
  return useMemo(() => {
    const kept = built.map((item) => {
      const previous = seen.get(idOf(item));
      return previous !== undefined && same(item, previous) ? previous : item;
    });
    seen.clear();
    for (const item of kept) {
      seen.set(idOf(item), item);
    }
    return kept;
  }, [built, idOf, same, seen]);
}
