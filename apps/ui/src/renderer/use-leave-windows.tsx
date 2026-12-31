import { useEffect, useRef, useState } from 'react';

import { ConfirmDialog } from './components/confirm-dialog';
import {
  closeOverlays,
  overlaysTypedWords,
  watchOverlays,
} from './components/overlay-closers';
import { DialogTakesBackContext } from './components/ui/dialog';
import { focusOnNothing } from './components/ui/return-focus';

const QUESTIONS = {
  lost: 'What you typed in the open window is not saved yet and will be lost.',
  'partly-kept':
    'Some of what you typed is not saved yet and will be lost. The rest is kept.',
} as const;

type Loss = keyof typeof QUESTIONS;

/** What leaving now would lose; null where every typed word stays. */
function lossOnLeave(): Loss | null {
  const words = overlaysTypedWords();
  return words === 'kept' ? null : words;
}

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
  leaveFor: (to: T) => void;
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
      const loss = lossOnLeave();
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
      const loss = lossOnLeave();
      if (loss === null) {
        leave(to);
      } else {
        setPending({ to, loss });
      }
    },
    noteFocus: () => {
      focusBefore.current = document.activeElement;
    },
    // A press opened it, so it takes Back first: a Back would otherwise close
    // the window under it, losing what it asks about.
    question: (
      <DialogTakesBackContext.Provider value>
        <ConfirmDialog
          open={pending !== null}
          title="Leave without saving?"
          confirmLabel="Leave"
          busyLabel="Leaving…"
          cancelLabel="Keep editing"
          onCancel={() => {
            focusWindowOnKeep.current = true;
            setPending(null);
          }}
          onConfirm={() => {
            setPending(null);
            if (pending !== null) {
              leave(pending.to);
            }
          }}>
          {QUESTIONS[pending?.loss ?? 'lost']}
        </ConfirmDialog>
      </DialogTakesBackContext.Provider>
    ),
  };
}
