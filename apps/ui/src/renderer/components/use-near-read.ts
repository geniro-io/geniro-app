import { useState } from 'react';

import { type RetriedRead, useRetriedRead } from './use-retried-read';
import { useSeen } from './use-seen';

export interface NearRead<T> extends RetriedRead<T> {
  /** Goes on the box that keeps the value's place. */
  ref: (node: Element | null) => void;
}

/**
 * {@link useRetriedRead} for something heavy a long screen holds many of: it is
 * asked for only once its place has come near the screen, so nothing is read
 * for a picture that is folded away or far off. A value already `known` is
 * there from the first frame.
 */
export function useNearRead<T, S>({
  id,
  source,
  read,
  known = () => null,
}: {
  id: string | null;
  source: S | null;
  read: (source: S, id: string) => Promise<T>;
  known?: (id: string) => T | null;
}): NearRead<T> {
  const [heldAtFirst] = useState(() => id !== null && known(id) !== null);
  const { ref, seen } = useSeen(id !== null, true);
  const reading = useRetriedRead({
    id: seen || heldAtFirst ? id : null,
    source,
    read,
    known,
  });
  return { ...reading, ref };
}
