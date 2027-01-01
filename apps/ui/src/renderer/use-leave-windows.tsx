import { useEffect, useRef, useState } from 'react';

import { LeaveQuestion, type Loss, lossOf } from './components/leave-question';
import {
  closeOverlays,
  overlaysTypedWords,
  watchOverlays,
  withdrawBackQuestions,
} from './components/overlay-closers';
import { DialogTakesBackContext } from './components/ui/dialog';
import { focusOnNothing } from './components/ui/return-focus';

/**
 * Leaving the open windows and pages for another place of the app: each closes
 * through its own way out, and the user is asked first only where that loses
 * text they typed.
 */
export function useLeaveWindows<T>({
  onLeave,
  navSlot,
}: {
  /** Runs once the windows were told to close. */
  onLeave: (to: T) => void;
  /** The `data-slot` of the navigation pressed: focus never goes back into it. */
  navSlot: string;
}): {
  /** True where it asked first, so nothing has been left yet. */
  leaveFor: (to: T) => boolean;
  /** Takes note of where focus was, before the press moves it. */
  noteFocus: () => void;
  question: React.JSX.Element;
} {
  const [pending, setPending] = useState<{
    to: T;
    loss: Loss;
  } | null>(null);
  const focusBefore = useRef<Element | null>(null);
  const focusWindowOnKeep = useRef(false);
  useEffect(() => {
    if (pending !== null || !focusWindowOnKeep.current) {
      return;
    }
    focusWindowOnKeep.current = false;
    const before = focusBefore.current;
    const target =
      before instanceof HTMLElement &&
      !focusOnNothing(before) &&
      before.isConnected &&
      before.closest(`[data-slot="${navSlot}"]`) === null
        ? before
        : document.querySelector<HTMLElement>(
            '[role="dialog"] input:not([disabled]), [role="dialog"] textarea:not([disabled]), [role="dialog"] button:not([disabled])',
          );
    target?.focus({ preventScroll: true });
  }, [pending, navSlot]);
  useEffect(() => {
    if (pending === null) {
      return;
    }
    return watchOverlays(() => {
      const loss = lossOf(overlaysTypedWords());
      if (loss === null) {
        setPending(null);
      } else if (loss !== pending.loss) {
        setPending({ to: pending.to, loss });
      }
    });
  }, [pending]);
  const leave = (to: T): void => {
    closeOverlays();
    onLeave(to);
  };
  return {
    leaveFor: (to) => {
      const loss = lossOf(overlaysTypedWords());
      if (loss === null) {
        leave(to);
        return false;
      }
      withdrawBackQuestions();
      setPending({ to, loss });
      return true;
    },
    noteFocus: () => {
      focusBefore.current = document.activeElement;
    },
    // A press opened it, so it takes Back first: a Back would otherwise close
    // the window under it, losing what it asks about.
    question: (
      <DialogTakesBackContext.Provider value>
        <LeaveQuestion
          loss={pending?.loss ?? null}
          onKeep={() => {
            focusWindowOnKeep.current = true;
            setPending(null);
          }}
          onLeave={() => {
            setPending(null);
            if (pending !== null) {
              leave(pending.to);
            }
          }}
        />
      </DialogTakesBackContext.Provider>
    ),
  };
}
