import { useRef, useState } from 'react';

import { ErrorText } from '../components/error-text';
import { Field } from '../components/field';
import { LiveInput } from '../components/live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { BROWSE_ON_YOUR_MAC } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';

/** What stands under the folder field, and whether the folder can be read for this team. */
export interface FolderNote {
  text: string;
  blocked: boolean;
}

/**
 * The step after a first team made from the example: an agent reads a folder
 * and proposes, on a card, what the team should know of it. Skip and every
 * other way out leave the team as it is. Open it by mounting it.
 */
export function FitTeamDialog({
  teamName,
  agentName,
  noteOf,
  onRead,
  onClose,
}: {
  teamName: string;
  /** The CLI whose account the reading runs on; null while it is not known. */
  agentName: string | null;
  noteOf: (folder: string) => FolderNote;
  /** Starts the reading and leaves; rejects with the words to show, and the dialog stays. */
  onRead: (folder: string) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const folder = useOwnLiveValue('');
  const [busy, setBusy] = useState(false);
  /** Two presses may come before the first one's redraw. */
  const readingRef = useRef(false);
  const [failure, setFailure] = useState<{
    folder: string;
    text: string;
  } | null>(null);
  const remote = isRemoteRuntime();
  const filled = useLiveValueFact(folder, (text) => text.trim() !== '');
  const note = useLiveValueFact(folder, (text) => noteOf(text).text);
  const blocked = useLiveValueFact(folder, (text) => noteOf(text).blocked);
  const failedFolder = failure?.folder ?? null;
  const sameFolder = useLiveValueFact(folder, (text) => text === failedFolder);
  const error = sameFolder ? (failure?.text ?? null) : null;
  const ready = filled && !blocked;
  const failed = (asked: string, err: unknown): void =>
    setFailure({
      folder: asked,
      text: err instanceof Error ? err.message : String(err),
    });
  const read = (): void => {
    if (readingRef.current || !ready) {
      return;
    }
    const asked = folder.get();
    readingRef.current = true;
    setBusy(true);
    setFailure(null);
    onRead(asked).catch((err: unknown) => {
      failed(asked, err);
      setBusy(false);
      readingRef.current = false;
    });
  };
  const choose = (): void => {
    window.geniro.pickProjectFolder().then(
      (chosen) => {
        if (chosen) {
          folder.set(chosen);
        }
      },
      (err: unknown) => failed(folder.get(), err),
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      closeHeld={busy}
      title="Fit the team to your code"
      className="max-w-[460px]">
      <form
        className="flex flex-col gap-[14px]"
        onSubmit={(event) => {
          event.preventDefault();
          read();
        }}>
        <p className="m-0 text-[13px] leading-[19px] break-words text-muted-foreground max-sm:text-[15px] max-sm:leading-[21px]">
          {teamName} is ready. An agent can read your code and propose how its
          tests are run and which rules to follow. The team changes only if you
          approve.
        </p>
        <Field
          label="Folder"
          htmlFor="fit-team-folder"
          hint={
            <span
              id="fit-team-folder-note"
              aria-live="polite"
              className="break-words max-sm:text-[13px]">
              {remote && !blocked ? `${BROWSE_ON_YOUR_MAC} ` : null}
              {note}
            </span>
          }>
          <div className="flex gap-2">
            <LiveInput
              id="fit-team-folder"
              text={folder}
              placeholder="/path/to/repo"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              readOnly={busy}
              aria-describedby="fit-team-folder-note"
            />
            <Button
              type="button"
              variant="outline"
              className="h-field max-sm:h-[34px]"
              disabled={remote || busy}
              onClick={choose}>
              Browse
            </Button>
          </div>
        </Field>
        {error === null ? null : <ErrorText>{error}</ErrorText>}
        <div data-keyboard-actions="" className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[12px] leading-[17px] text-hint max-sm:text-[13px]">
            {agentName === null ? null : `Runs on your ${agentName} account`}
          </span>
          <Button
            type="button"
            variant="ghost"
            className="max-sm:h-touch max-sm:text-[15px]"
            disabled={busy}
            onClick={onClose}>
            Skip
          </Button>
          <Button
            type="submit"
            className="max-sm:h-touch max-sm:text-[15px]"
            busy={busy}
            disabled={!ready}>
            Read the code
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
