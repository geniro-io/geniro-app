import { useState } from 'react';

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
