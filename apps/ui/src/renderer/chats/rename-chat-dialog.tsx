import { RenameDialog } from '../components/rename-dialog';

/** Names the open chat where its row in the list is not on screen to be edited: a phone. */
export function RenameChatDialog({
  chat,
  onRename,
  onClose,
}: {
  /** The chat being named and what it is called now; the dialog is open while it is not null. */
  chat: { runId: string; label: string } | null;
  /** Rejects to report the failure; the typed name then stays. */
  onRename: (runId: string, title: string) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <RenameDialog
      title="Rename chat"
      fieldLabel="Chat name"
      subject={chat === null ? null : { id: chat.runId, label: chat.label }}
      onRename={onRename}
      onClose={onClose}
    />
  );
}
