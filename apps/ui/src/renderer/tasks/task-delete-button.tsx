import { Trash2 } from 'lucide-react';

import { ConfirmActionButton } from '../components/confirm-action-button';

/**
 * Delete a card: a destructive text button that asks first in the shared
 * confirmation dialog. The thread the card was worked in stays in Chats.
 */
export function TaskDeleteButton({
  disabled = false,
  onConfirm,
}: {
  /** The card cannot be deleted right now; the caller says why elsewhere. */
  disabled?: boolean;
  onConfirm: () => void | Promise<void>;
}): React.JSX.Element {
  return (
    <ConfirmActionButton
      variant="ghost"
      size="sm"
      className="text-destructive hover:text-destructive"
      aria-label="Delete task"
      title="Delete this task"
      disabled={disabled}
      question="Delete this task?"
      description="The card and its files’ links go. A thread it was worked in stays in Chats."
      confirmLabel="Delete task"
      busyLabel="Deleting…"
      confirmVariant="destructive"
      onConfirm={onConfirm}>
      <Trash2 className="size-3.5" aria-hidden />
      Delete task
    </ConfirmActionButton>
  );
}
