import { createContext, useContext, useState } from 'react';

import type { MachineFiles } from '../../shared/machines';
import { ConfirmDialog } from '../components/confirm-dialog';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';

/** Asks once for a project whether its settings files go to the user's machines; resolves when the start can go on. */
type AskMachineFiles = (
  folder: string,
  machine: string | null,
) => Promise<void>;

const MachineFilesQuestionContext = createContext<AskMachineFiles>(
  async () => undefined,
);

export function useMachineFilesQuestion(): AskMachineFiles {
  return useContext(MachineFilesQuestionContext);
}

const LISTED = 6;

export function MachineFilesQuestionProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [asked, setAsked] = useState<
    (MachineFiles & { machine: string | null; goOn: () => void }) | null
  >(null);
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useLatestCallback<AskMachineFiles>(async (folder, machine) => {
    // What cannot be read is not asked about: the start says by itself what is wrong.
    const found = await window.geniro.getMachineFiles(folder).catch(() => null);
    if (found === null || found.allowed !== null || found.files.length === 0) {
      return;
    }
    await new Promise<void>((goOn) => {
      setAsked({ ...found, machine, goOn });
    });
  }, []);

  const answer = async (allowed: boolean): Promise<void> => {
    if (asked === null) {
      return;
    }
    setAnswering(true);
    setError(null);
    try {
      await window.geniro.allowMachineFiles(asked.project, allowed);
      setAsked(null);
      asked.goOn();
    } catch (failure) {
      setError(describeDaemonError(failure));
    } finally {
      setAnswering(false);
    }
  };

  const more = (asked?.files.length ?? 0) - LISTED;
  return (
    <MachineFilesQuestionContext.Provider value={ask}>
      {children}
      <ConfirmDialog
        open={asked !== null}
        busy={answering}
        error={error}
        phoneSheet
        title="Let settings files go to your servers?"
        confirmLabel="Take them"
        confirmVariant="default"
        busyLabel="Saving…"
        cancelLabel="Leave them here"
        onCancel={() => void answer(false)}
        onConfirm={() => void answer(true)}>
        <p className="m-0">
          The agent works on a copy of this folder. These files are not in git
          and can hold keys, so they go only if you say so:
        </p>
        <ul
          data-slot="machine-files"
          className="m-0 my-[8px] flex list-none flex-col gap-[2px] p-0 font-mono text-[12px] wrap-anywhere text-foreground max-sm:text-[13px]">
          {asked?.files.slice(0, LISTED).map((path) => (
            <li key={path}>{path}</li>
          ))}
          {more > 0 ? (
            <li className="font-sans">{`and ${more} more`}</li>
          ) : null}
        </ul>
        <p className="m-0">
          The answer is for this project, on {asked?.machine ?? 'this server'}{' '}
          and every other server you add, and for such files you make later.
          Change it in{' '}
          <span className="whitespace-nowrap">Settings → Machines</span>.
        </p>
      </ConfirmDialog>
    </MachineFilesQuestionContext.Provider>
  );
}
