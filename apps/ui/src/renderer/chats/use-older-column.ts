import { useEffect, useRef } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

/** Which of the two side columns was opened first, for the one that gives way. */
export function useOlderColumn(
  details: boolean,
  browser: boolean,
): () => 'details' | 'browser' {
  const order = useRef<readonly ('details' | 'browser')[]>([]);
  useEffect(() => {
    const rest = order.current.filter((column) => column !== 'details');
    order.current = details ? [...rest, 'details'] : rest;
  }, [details]);
  useEffect(() => {
    const rest = order.current.filter((column) => column !== 'browser');
    order.current = browser ? [...rest, 'browser'] : rest;
  }, [browser]);
  return useLatestCallback(() => order.current[0] ?? 'details', []);
}
