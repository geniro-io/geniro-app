import { createContext, useContext, useState } from 'react';

import type { MachineFiles } from '../../shared/machines';
import { ConfirmDialog } from '../components/confirm-dialog';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import { RemoteChannelDeniedError } from '../remote/install-remote-bridge';

/** Asks once for a project whether its settings files go to the user's machines. False when the user put the start off instead of answering. */
type AskMachineFiles = (
  folder: string,
  machine: string | null,
) => Promise<boolean>;

/** The user closed the question: nothing starts, and what they typed stays. */
export class StartPutOff extends Error {}

const MachineFilesQuestionContext = createContext<AskMachineFiles>(
  async () => true,
);

export function useMachineFilesQuestion(): AskMachineFiles {
  return useContext(MachineFilesQuestionContext);
}

const LISTED = 6;

/** Whether the project `folder` is in was answered for before: such files go, or stay, by that answer. */
async function answeredBefore(folder: string): Promise<boolean> {
  const { machineFiles } = await window.geniro.getSettings();
  return Object.keys(machineFiles).some(
    (project) => folder === project || folder.startsWith(`${project}/`),
  );
}

export function MachineFilesQuestionProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [asked, setAsked] = useState<
    | (MachineFiles & {
        folder: string;
        machine: string | null;
        settle: (goesOn: boolean) => void;
      })
    | null
  >(null);
  const [unchecked, setUnchecked] = useState<{
    settle: (goesOn: boolean) => void;
  } | null>(null);
  const [answering, setAnswering] = useState<'take' | 'leave' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = useLatestCallback<AskMachineFiles>(async (folder, machine) => {
    // What cannot be read is not asked about: the start says by itself what is wrong.
    const found = await window.geniro
      .getMachineFiles(folder)
      .catch((error: unknown) =>
        error instanceof RemoteChannelDeniedError ? 'refused' : null,
      );
    if (found === 'refused') {
      if (await answeredBefore(folder).catch(() => false)) {
        return true;
      }
      return new Promise<boolean>((settle) => {
        setUnchecked({ settle });
      });
    }
    if (found === null || found.allowed !== null || found.files.length === 0) {
      return true;
    }
    return new Promise<boolean>((settle) => {
      setError(null);
      setAsked({ ...found, folder, machine, settle });
    });
  }, []);

  const close = (goesOn: boolean): void => {
    setAsked(null);
    asked?.settle(goesOn);
  };

  const answer = async (allowed: boolean): Promise<void> => {
    if (asked === null) {
      return;
    }
    setAnswering(allowed ? 'take' : 'leave');
    setError(null);
    try {
      await window.geniro.allowMachineFiles(asked.folder, allowed);
      close(true);
    } catch (failure) {
      setError(describeDaemonError(failure));
    } finally {
      setAnswering(null);
    }
  };

  const closeUnchecked = (goesOn: boolean): void => {
    setUnchecked(null);
    unchecked?.settle(goesOn);
  };

  const more = (asked?.files.length ?? 0) - LISTED;
  return (
    <MachineFilesQuestionContext.Provider value={ask}>
      {children}
      <ConfirmDialog
        open={asked !== null}
        busy={answering === 'take'}
        error={error}
        phoneSheet
        title="Let settings files go to your servers?"
        confirmLabel="Take them"
        confirmVariant="default"
        busyLabel="Saving…"
        alternative={{
          label: 'Leave them here',
          busyLabel: 'Saving…',
          busy: answering === 'leave',
          onPress: () => void answer(false),
        }}
        onCancel={() => close(false)}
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
      <ConfirmDialog
        open={unchecked !== null}
        phoneSheet
        title="Start without settings files?"
        confirmLabel="Start without them"
        confirmVariant="default"
        busyLabel="Starting…"
        onCancel={() => closeUnchecked(false)}
        onConfirm={() => closeUnchecked(true)}>
        <p className="m-0">
          No chat was started in this folder yet, so Geniro can’t check it from
          this device for settings files such as{' '}
          <span className="font-mono">.env</span>. If there are any, the agent
          starts without them.
        </p>
        <p className="m-0 mt-[8px]">
          To take them along, start this chat on your Mac. From the next chat
          here on, this device asks too.
        </p>
      </ConfirmDialog>
    </MachineFilesQuestionContext.Provider>
  );
}
