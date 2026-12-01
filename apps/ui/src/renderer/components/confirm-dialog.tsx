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
  /** Replaces `confirmLabel` while busy (e.g. "Deleting…"). */
  busyLabel: string;
  /** Disables the confirm button alone; Cancel stays usable. */
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** What is about to happen, and anything the user can't undo. */
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onCancel}
      title={title}>
      <div className="flex flex-col">
        <div className="text-[13px] leading-[1.5] text-muted-foreground">
          {children}
        </div>
        {error ? <ErrorText className="mt-[8px]">{error}</ErrorText> : null}
        <div
          data-slot="confirm-dialog-footer"
          className="-mx-[16px] mt-[14px] -mb-[14px] flex items-center justify-end gap-[4px] border-t border-border px-[14px] py-[10px]">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            busy={busy}
            busyLabel={busyLabel}
            disabled={confirmDisabled}
            onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
