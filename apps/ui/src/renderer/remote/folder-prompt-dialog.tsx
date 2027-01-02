import { useState, useSyncExternalStore } from 'react';

import { FormErrorSlot } from '../components/form-error-slot';
import { LiveInput } from '../components/live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Label } from '../components/ui/label';
import { describeDaemonError } from '../daemon-api';
import { type FolderQuestion, folderQuestion } from './folder-prompt';
import { serverName } from './host-name';

/** Where a server's page answers every "Choose folder…": the path, typed and checked there. */
export function FolderPromptDialog(): React.JSX.Element | null {
  const question = useSyncExternalStore(
    folderQuestion.subscribe,
    folderQuestion.current,
  );
  return question === null ? null : <Prompt question={question} />;
}

function Prompt({ question }: { question: FolderQuestion }): React.JSX.Element {
  const path = useOwnLiveValue(question.startAt);
  const filled = useLiveValueFact(path, (text) => text.trim() !== '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const use = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      question.answer(await window.geniro.resolveFolder(path.get().trim()));
    } catch (failure) {
      setError(describeDaemonError(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => question.answer(null)}
      closeHeld={busy}
      title={`Choose a folder on ${serverName() ?? 'the machine'}`}
      className="max-w-[400px]">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (filled && !busy) {
            void use();
          }
        }}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="folder-prompt-path">Path</Label>
          <LiveInput
            id="folder-prompt-path"
            text={path}
            placeholder="~/projects/app"
            autoFocus
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <FormErrorSlot>{error}</FormErrorSlot>
        <div
          data-keyboard-actions=""
          className="flex justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="ghost"
            onClick={() => question.answer(null)}
            disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={!filled} busy={busy}>
            Use folder
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
