import { useState } from 'react';

import { describeDaemonError } from '../daemon-api';
import { ErrorText } from './error-text';
import { LiveInput } from './live-text-fields';
import { useOwnLiveValue } from './live-value';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';

export interface Renamed {
  id: string;
  label: string;
}

/** Names one thing whose name on screen cannot be edited in place. */
export function RenameDialog({
  title,
  fieldLabel,
  subject,
  maxLength,
  onRename,
  onClose,
}: {
  title: string;
  fieldLabel: string;
  /** What is being named and what it is called now; the dialog is open while it is not null. */
  subject: Renamed | null;
  maxLength?: number;
  /** Rejects to report the failure; the typed name then stays. */
  onRename: (id: string, name: string) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog open={subject !== null} onClose={onClose} title={title}>
      {subject === null ? null : (
        <RenameForm
          key={subject.id}
          subject={subject}
          fieldLabel={fieldLabel}
          maxLength={maxLength}
          onRename={onRename}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

function RenameForm({
  subject,
  fieldLabel,
  maxLength,
  onRename,
  onClose,
}: {
  subject: Renamed;
  fieldLabel: string;
  maxLength?: number;
  onRename: (id: string, name: string) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const name = useOwnLiveValue(subject.label);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    const typed = name.get().trim();
    if (typed === '' || typed === subject.label) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onRename(subject.id, typed);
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
      <LiveInput
        text={name}
        aria-label={fieldLabel}
        maxLength={maxLength}
        disabled={busy}
      />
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
