import { ConfirmDialog } from './confirm-dialog';
import type { MemoryEditor } from './use-memory-editor';

/** Asked before the open entry form goes away with typed text in it. */
export function MemoryLeaveQuestion({
  editor,
}: {
  editor: Pick<MemoryEditor, 'leaving' | 'stay' | 'discard'>;
}): React.JSX.Element {
  return (
    <ConfirmDialog
      open={editor.leaving}
      title="Leave without saving?"
      confirmLabel="Discard"
      busyLabel="Discarding…"
      onCancel={editor.stay}
      onConfirm={editor.discard}>
      Your edits to this entry are lost.
    </ConfirmDialog>
  );
}
