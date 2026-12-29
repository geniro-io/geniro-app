import type { RefObject } from 'react';

/**
 * Writes `value` into `ref` while the caller renders, so a child rendered in the
 * same pass may read it. In a file of its own: the React Compiler skips a
 * component that writes a ref while it renders.
 */
export function useWrittenRef<T>(ref: RefObject<T>, value: T): void {
  ref.current = value;
}
