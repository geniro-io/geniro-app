import { type RefObject, useRef } from 'react';

/** A ref that holds this render's `value`, written while the caller renders: a child rendered in the same pass may read it. */
export function useLatestRef<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Writes `value` into a ref made earlier in the same component, while it renders. */
export function useWrittenRef<T>(ref: RefObject<T>, value: T): void {
  ref.current = value;
}
