import { useRef } from 'react';

import { ErrorText } from './error-text';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { cn } from './ui/utils';

/**
 * The one modal confirmation for a destructive action — a title, what is about
 * to happen, and Cancel / <destructive action>. Built on the shared `Dialog`
 * (Escape, backdrop click, focus trap), so a confirm reads and behaves the
 * same everywhere.
 *
 * The caller owns `open` and closes on success; a failed action keeps the
 * dialog up carrying `error`, mirroring `TeamMetaDialog`'s contract.
 * While `busy`, Cancel/Escape/backdrop are inert — a half-finished delete
 * must not have its dialog yanked out from under it.
 */
export function ConfirmDialog({
  open,
  busy = false,
  error,
  errorInPlace = false,
  title,
  confirmLabel,
  confirmVariant = 'destructive',
  busyLabel,
  confirmDisabled = false,
  cancelLabel = 'Cancel',
  note,
  actions = true,
  alternative,
  className,
  onCancel,
  onConfirm,
  children,
}: {
  open: boolean;
  /** The action is in flight — both buttons lock. */
  busy?: boolean;
  error?: string | null;
  /**
   * The error stands in the description's place, over the room it held, so the
   * buttons stay where they are. For an expected refusal under a description
   * that is longer than it.
   */
  errorInPlace?: boolean;
  title: string;
  /** Label of the destructive button (e.g. "Delete"). */
  confirmLabel: string;
  /**
   * `default` for a confirm that destroys NOTHING — archiving a settled chat
   * asks because the row leaves the list, not because anything is lost, and a
   * red button there says the opposite of the sentence above it.
   */
  confirmVariant?: 'destructive' | 'default';
  /** The confirm button's name while busy (e.g. "Deleting…"), its spinner standing over the label. */
  busyLabel: string;
  /** Disables the confirm button alone; Cancel stays usable. */
  confirmDisabled?: boolean;
  /** The safe way out's label, as Close once nothing is left to cancel. */
  cancelLabel?: string;
  /** A short line at the footer's left, beside the buttons (Can't be undone). */
  note?: React.ReactNode;
  /** False once the action is over and the dialog only shows its outcome. */
  actions?: boolean;
  alternative?: {
    label: string;
    busyLabel: string;
    busy: boolean;
    onPress: () => void;
  };
  /** The card's width, for a confirm that lists more than a sentence. */
  className?: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** What is about to happen, and anything the user can't undo. */
  children: React.ReactNode;
}): React.JSX.Element {
  const working = busy || alternative?.busy === true;
  const cancelButton = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      closeHeld={working}
      initialFocus={alternative === undefined ? undefined : cancelButton}
      title={<span className="wrap-anywhere">{title}</span>}
      className={className}>
      <div className="flex flex-col">
        <div className="grid grid-cols-1">
          <div
            className={cn(
              'col-start-1 row-start-1 text-[13px] leading-[1.5] text-muted-foreground',
              error && errorInPlace && 'invisible',
            )}>
            {children}
          </div>
          {error ? (
            <ErrorText
              className={errorInPlace ? 'col-start-1 row-start-1' : 'mt-[8px]'}>
              {error}
            </ErrorText>
          ) : null}
        </div>
        <div
          data-slot="confirm-dialog-footer"
          className="-mx-[16px] mt-[14px] -mb-[14px] flex min-h-[49px] items-center justify-end gap-[4px] border-t border-border px-[14px] py-[10px]">
          {note ? (
            <span
              data-slot="confirm-dialog-note"
              className="mr-auto flex min-w-0 items-center gap-[6px] text-[12px] text-muted-foreground">
              {note}
            </span>
          ) : null}
          {actions ? (
            <>
              {alternative === undefined ? null : (
                <Button
                  type="button"
                  variant="secondary"
                  className="mr-auto max-sm:h-touch"
                  busy={alternative.busy}
                  aria-label={
                    alternative.busy ? alternative.busyLabel : undefined
                  }
                  disabled={busy}
                  onClick={alternative.onPress}>
                  {alternative.label}
                </Button>
              )}
              <Button
                ref={cancelButton}
                type="button"
                variant="ghost"
                className="max-sm:h-touch"
                disabled={working}
                onClick={onCancel}>
                {cancelLabel}
              </Button>
              <Button
                type="button"
                variant={confirmVariant}
                className="max-sm:h-touch"
                busy={busy}
                aria-label={busy ? busyLabel : undefined}
                disabled={confirmDisabled || alternative?.busy === true}
                onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
