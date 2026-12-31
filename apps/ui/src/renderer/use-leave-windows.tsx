import { useEffect, useRef, useState } from 'react';

import { ConfirmDialog } from './components/confirm-dialog';
import {
  closeOverlays,
  overlaysTypedWords,
  type TypedWords,
  watchOverlays,
} from './components/overlay-closers';
import { DialogTakesBackContext } from './components/ui/dialog';
import { focusOnNothing } from './components/ui/return-focus';

const QUESTIONS = {
  lost: {
    title: 'Leave without saving?',
    confirmVariant: 'destructive',
    words:
      'What you typed in the open window is not saved yet and will be lost.',
  },
  'partly-kept': {
    title: 'Leave without saving?',
    confirmVariant: 'destructive',
    words:
      'Some of what you typed is not saved yet and will be lost. The rest is kept.',
  },
  kept: {
    title: 'Leave this window?',
    confirmVariant: 'default',
    words:
      'What you typed is kept. You will find it when you open the window again.',
  },
} as const satisfies Record<NonNullable<TypedWords>, object>;

/**
 * Leaving the open windows and pages for another place of the app: each closes
 * through its own way out, and text typed in one is asked about first, saying
 * whether it stays.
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
    words: NonNullable<TypedWords>;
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
      const words = overlaysTypedWords();
      if (words === null) {
        setPending(null);
      } else if (words !== pending.words) {
        setPending({ to: pending.to, words });
      }
    });
  }, [pending]);
  const leave = (to: T): void => {
    closeOverlays();
    onLeave(to);
  };
  const asked = QUESTIONS[pending?.words ?? 'lost'];
  return {
    leaveFor: (to) => {
      const words = overlaysTypedWords();
      if (words === null) {
        leave(to);
      } else {
        setPending({ to, words });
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
          title={asked.title}
          confirmVariant={asked.confirmVariant}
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
          {asked.words}
        </ConfirmDialog>
      </DialogTakesBackContext.Provider>
    ),
  };
}
