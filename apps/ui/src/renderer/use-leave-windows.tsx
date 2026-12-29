import { useEffect, useRef, useState } from 'react';

import { ConfirmDialog } from './components/confirm-dialog';
import {
  closeOverlays,
  overlaysHoldInput,
  watchOverlays,
} from './components/overlay-closers';
import { DialogTakesBackContext } from './components/ui/dialog';
import { focusOnNothing } from './components/ui/return-focus';

/**
 * Leaving the open windows and pages for another place of the app: each closes
 * through its own way out, and text typed in one is asked about first.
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
  const [pending, setPending] = useState<{ to: T } | null>(null);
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
      if (!overlaysHoldInput()) {
        setPending(null);
      }
    });
  }, [pending]);
  const leave = (to: T): void => {
    closeOverlays();
    onLeave(to);
  };
  return {
    leaveFor: (to) => {
      if (overlaysHoldInput()) {
        setPending({ to });
      } else {
        leave(to);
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
          What you typed in the open window is not saved yet and will be lost.
        </ConfirmDialog>
      </DialogTakesBackContext.Provider>
    ),
  };
}
