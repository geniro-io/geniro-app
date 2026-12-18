import { ErrorText } from './error-text';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';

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
  title,
  confirmLabel,
  confirmVariant = 'destructive',
  busyLabel,
  confirmDisabled = false,
  cancelLabel = 'Cancel',
  note,
  actions = true,
  className,
  onCancel,
  onConfirm,
  children,
}: {
  open: boolean;
  /** The action is in flight — both buttons lock. */
  busy?: boolean;
  error?: string | null;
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
  /** The card's width, for a confirm that lists more than a sentence. */
  className?: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** What is about to happen, and anything the user can't undo. */
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onCancel}
      title={title}
      className={className}>
      <div className="flex flex-col">
        <div className="text-[13px] leading-[1.5] text-muted-foreground">
          {children}
        </div>
        {error ? <ErrorText className="mt-[8px]">{error}</ErrorText> : null}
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
              <Button
                type="button"
                variant="ghost"
                className="max-sm:h-touch"
                disabled={busy}
                onClick={onCancel}>
                {cancelLabel}
              </Button>
              <Button
                type="button"
                variant={confirmVariant}
                className="max-sm:h-touch"
                busy={busy}
                aria-label={busy ? busyLabel : undefined}
                disabled={confirmDisabled}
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
