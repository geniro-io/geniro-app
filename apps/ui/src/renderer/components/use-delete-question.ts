import { useEffect, useRef, useState } from 'react';

import type { MenuItem } from './ui/menu';
import { useLatestCallback } from './use-latest-callback';

/** The menu's delete row while its question is being read. */
export function checkingItem(item: MenuItem): MenuItem {
  return { ...item, hint: 'Checking…', busy: true };
}

/**
 * Asks before deleting something. What the question depends on is read first and
 * the dialog opens with all of it, so nothing in it moves once it is on screen.
 * `asking` is the id being read, while the menu that asked stays open.
 */
export function useDeleteQuestion<Question extends object>({
  active = true,
  scope,
}: {
  /** False while the page is mounted but off screen: an answer still out is dropped. */
  active?: boolean;
  /** Changes when the page turns to something else. */
  scope: string;
}): {
  asking: string | null;
  question: Question | null;
  ask: (id: string, read: () => Promise<Question>) => Promise<void>;
  /** Takes back a question still being read. */
  drop: () => void;
  close: () => void;
  pick: (choice: Partial<Question>) => void;
} {
  const [asking, setAsking] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const askedRef = useRef(0);
  const drop = useLatestCallback((): void => {
    askedRef.current += 1;
    setAsking(null);
  }, []);
  const close = useLatestCallback((): void => setQuestion(null), []);
  useEffect(
    () => () => {
      drop();
      close();
    },
    [scope, drop, close],
  );
  useEffect(() => {
    if (!active) {
      drop();
    }
  }, [active, drop]);

  const ask = useLatestCallback(
    async (id: string, read: () => Promise<Question>): Promise<void> => {
      askedRef.current += 1;
      const asked = askedRef.current;
      setAsking(id);
      const answer = await read();
      if (askedRef.current !== asked) {
        return;
      }
      setAsking(null);
      setQuestion(answer);
    },
    [],
  );
  const pick = useLatestCallback(
    (choice: Partial<Question>): void =>
      setQuestion((current) =>
        current === null ? null : { ...current, ...choice },
      ),
    [],
  );
  return { asking, question, ask, drop, close, pick };
}
