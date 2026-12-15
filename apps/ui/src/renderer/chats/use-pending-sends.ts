import { useMemo, useRef, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

export interface PendingSend {
  /** Whether the message starts a turn, rather than joining or queueing behind one. */
  startsTurn: boolean;
}

export interface PendingSends {
  /** The boxes whose message is on its way. */
  boxes: ReadonlyMap<string, PendingSend>;
  /** {@link boxes} read outside a render. */
  holds: (box: string) => boolean;
  startsTurn: (box: string) => boolean;
  /** Take a box for a send; null while its last one is still unconfirmed. */
  begin: (box: string, startsTurn: boolean) => PendingSend | null;
  /** The message moved to another box: a new chat's, to the thread it made. */
  handOver: (from: string, to: string) => void;
  /** Free a box; with `send`, only while that send still holds it. */
  end: (box: string, send?: PendingSend) => void;
}

/** Which composers wait for the daemon to confirm a message. A box sends one message at a time. */
export function usePendingSends(): PendingSends {
  const [boxes, setBoxes] = useState<ReadonlyMap<string, PendingSend>>(
    () => new Map(),
  );
  const boxesRef = useRef(boxes);
  const write = useLatestCallback((next: ReadonlyMap<string, PendingSend>) => {
    boxesRef.current = next;
    setBoxes(next);
  }, []);
  const holds = useLatestCallback(
    (box: string): boolean => boxesRef.current.has(box),
    [],
  );
  const startsTurn = useLatestCallback(
    (box: string): boolean => boxesRef.current.get(box)?.startsTurn === true,
    [],
  );
  const begin = useLatestCallback(
    (box: string, starts: boolean): PendingSend | null => {
      if (boxesRef.current.has(box)) {
        return null;
      }
      const send = { startsTurn: starts };
      write(new Map(boxesRef.current).set(box, send));
      return send;
    },
    [],
  );
  const end = useLatestCallback((box: string, send?: PendingSend): void => {
    const held = boxesRef.current.get(box);
    if (held === undefined || (send !== undefined && held !== send)) {
      return;
    }
    const next = new Map(boxesRef.current);
    next.delete(box);
    write(next);
  }, []);
  const handOver = useLatestCallback((from: string, to: string): void => {
    const held = boxesRef.current.get(from);
    if (held === undefined) {
      return;
    }
    const next = new Map(boxesRef.current);
    next.delete(from);
    write(next.set(to, held));
  }, []);
  return useMemo(
    () => ({ boxes, holds, startsTurn, begin, handOver, end }),
    [boxes, holds, startsTurn, begin, handOver, end],
  );
}
