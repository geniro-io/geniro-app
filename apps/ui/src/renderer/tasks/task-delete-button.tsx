import { useState } from 'react';

import { ConfirmDialog } from '../components/confirm-dialog';

/**
 * Asks before a card is deleted — the confirmation the panel's ⋯ menu opens for
 * Delete task. The thread the card was worked in stays in Chats.
 *
 * A failure stays in the dialog with its reason; a success is the caller's to
 * close, since it is the caller that removes the card.
 */
export function TaskDeleteConfirm({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      busy={busy}
      error={error}
      title="Delete this task?"
      confirmLabel="Delete task"
      busyLabel="Deleting…"
      onCancel={() => {
        setError(null);
        onCancel();
      }}
      onConfirm={() => {
        void confirm();
      }}>
      The card and its files’ links go. A thread it was worked in stays in
      Chats.
    </ConfirmDialog>
  );
}
