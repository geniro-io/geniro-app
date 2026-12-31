import { ConfirmDialog } from './confirm-dialog';
import type { TypedWords } from './overlay-closers';

const QUESTIONS = {
  lost: 'What you typed in the open window is not saved yet and will be lost.',
  'partly-kept':
    'Some of what you typed is not saved yet and will be lost. The rest is kept.',
} as const;

export type Loss = keyof typeof QUESTIONS;

/** What closing would lose; null where every typed word stays. */
export function lossOf(words: TypedWords): Loss | null {
  return words === 'kept' ? null : words;
}

/** Asked before a window goes away with typed words it would lose; shown while `loss` is one. */
export function LeaveQuestion({
  loss,
  onKeep,
  onLeave,
}: {
  loss: Loss | null;
  onKeep: () => void;
  onLeave: () => void;
}): React.JSX.Element {
  return (
    <ConfirmDialog
      open={loss !== null}
      title="Leave without saving?"
      confirmLabel="Leave"
      busyLabel="Leaving…"
      cancelLabel="Keep editing"
      onCancel={onKeep}
      onConfirm={onLeave}>
      {QUESTIONS[loss ?? 'lost']}
    </ConfirmDialog>
  );
}
