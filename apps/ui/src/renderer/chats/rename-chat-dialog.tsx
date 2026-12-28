import { useState } from 'react';

import { ErrorText } from '../components/error-text';
import { LiveInput } from '../components/live-text-fields';
import { useOwnLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { describeDaemonError } from '../daemon-api';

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
    <Dialog open={chat !== null} onClose={onClose} title="Rename chat">
      {chat === null ? null : (
        <RenameForm
          key={chat.runId}
          chat={chat}
          onRename={onRename}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

function RenameForm({
  chat,
  onRename,
  onClose,
}: {
  chat: { runId: string; label: string };
  onRename: (runId: string, title: string) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const name = useOwnLiveValue(chat.label);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    const title = name.get().trim();
    if (title === '' || title === chat.label) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onRename(chat.runId, title);
      onClose();
    } catch (err) {
      setError(describeDaemonError(err));
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-[12px]"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}>
      <LiveInput text={name} aria-label="Chat name" disabled={busy} />
      {error === null ? null : <ErrorText>{error}</ErrorText>}
      <div data-keyboard-actions="" className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" busy={busy}>
          Save
        </Button>
      </div>
    </form>
  );
}
