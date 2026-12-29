import type { RefObject } from 'react';

/**
 * What `ref` holds as the caller renders. The caller redraws when something
 * else tells it to: writing the ref alone redraws nothing. In a file of its
 * own, as `useWrittenRef` is: the React Compiler skips a component that reads a
 * ref while it renders.
 */
export function useRefValue<T>(ref: RefObject<T>): T {
  return ref.current;
}
