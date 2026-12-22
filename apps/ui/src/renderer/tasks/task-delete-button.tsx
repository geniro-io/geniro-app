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
  working = false,
  inCheckout = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  /** An agent is working the card: confirming stops it first, then deletes. */
  working?: boolean;
  /** Its agent worked in the project folder's checkout, so no worktree goes with the card. */
  inCheckout?: boolean;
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
      confirmLabel={working ? 'Stop the agent and delete' : 'Delete task'}
      busyLabel={working ? 'Stopping…' : 'Deleting…'}
      onCancel={() => {
        setError(null);
        onCancel();
      }}
      onConfirm={() => {
        void confirm();
      }}>
      {working
        ? inCheckout
          ? 'An agent is working this task. Deleting it stops the agent first. The project folder and every change in it stay, and so does the thread in Chats.'
          : 'An agent is working this task. Deleting it stops the agent first, since the card’s worktree goes with the card. The thread stays in Chats.'
        : 'The card and its files’ links go. A thread it was worked in stays in Chats.'}
    </ConfirmDialog>
  );
}
