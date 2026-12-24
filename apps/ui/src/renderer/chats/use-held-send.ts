import { useEffect, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

/**
 * A send pressed while a pasted picture is still being read: it goes out once
 * the picture is there, so an answer never leaves without it. When the reading
 * failed nothing is sent, and the field says why.
 */
export function useHeldSend<T>({
  reading,
  error,
  send,
}: {
  reading: boolean;
  error: string | null;
  send: (what: T) => void;
}): { held: boolean; press: (what: T) => void } {
  const [held, setHeld] = useState<{ what: T; error: string | null } | null>(
    null,
  );
  const sendNow = useLatestCallback(send, []);
  useEffect(() => {
    if (held === null || reading) {
      return;
    }
    setHeld(null);
    if (error === held.error) {
      sendNow(held.what);
    }
  }, [held, reading, error, sendNow]);
  return {
    held: held !== null,
    press: (what) => {
      if (reading) {
        setHeld({ what, error });
      } else {
        send(what);
      }
    },
  };
}
