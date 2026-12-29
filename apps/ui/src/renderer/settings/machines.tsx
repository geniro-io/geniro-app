import { Plus, Server } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  MACHINE_ADDRESS_MAX,
  MACHINE_NAME_MAX,
  type MachineStatus,
  type MachineView,
  MAX_MACHINES,
} from '../../shared/machines';
import { formatDayAndClock } from '../chats/relative-time';
import { ConfirmDialog } from '../components/confirm-dialog';
import { CopyButton } from '../components/copy-button';
import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
import { FormErrorSlot } from '../components/form-error-slot';
import { LiveInput } from '../components/live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { DataState } from '../components/load-state';
import { RowActionsMenu } from '../components/row-actions-menu';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsList, SettingsPanel } from '../components/settings-panel';
import { StatusDot, type StatusTone } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Label } from '../components/ui/label';
import { Row, RowText } from '../components/ui/row';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import { isRemoteRuntime } from '../remote/remote-session';
import { MACHINES_HELP, MACHINES_SETTINGS } from './catalog/machines';
import { PageBanner } from './page-banner';

const STATUS: Record<MachineStatus, { tone: StatusTone; word: string }> = {
  unchecked: { tone: 'unknown', word: 'Not checked yet' },
  connecting: { tone: 'info', word: 'Connecting' },
  ready: { tone: 'ok', word: 'Ready' },
  'no-answer': { tone: 'unknown', word: 'No answer' },
  'needs-update': { tone: 'warn', word: 'Needs update' },
  'app-needs-update': { tone: 'warn', word: 'Update this app' },
  'other-geniro': { tone: 'bad', word: 'Another Geniro' },
};

/**
 * Settings → Machines: the user's own machines that run Geniro without a
 * window. A paired phone reads the list; only the Mac adds, opens and removes.
 */
export function Machines({
  remote = isRemoteRuntime(),
}: {
  remote?: boolean;
}): React.JSX.Element {
  const [machines, setMachines] = useState<MachineView[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [removing, setRemoving] = useState<MachineView | null>(null);

  const read = useLatestCallback((): void => {
    window.geniro.listMachines().then(
      (list) => {
        setMachines(list);
        setReadError(null);
      },
      (failure: unknown) => setReadError(describeDaemonError(failure)),
    );
  }, []);
  useEffect(() => {
    read();
    return window.geniro.onMachinesChanged(read);
  }, [read]);

  const open = async (machine: MachineView): Promise<void> => {
    setOpening(machine.id);
    setError(null);
    try {
      await window.geniro.openMachine(machine.id);
    } catch (failure) {
      setError(`${machine.name}: ${describeDaemonError(failure)}`);
    } finally {
      setOpening(null);
      read();
    }
  };

  const addButton = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" className="size-[14px] shrink-0" />
      Add machine
    </Button>
  );

  return (
    <SettingsGroups>
      <PageBanner>
        {error === null ? null : (
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        )}
      </PageBanner>
      <SettingsGroup
        title={MACHINES_SETTINGS.machines.label}
        settingId={MACHINES_SETTINGS.machines.id}
        help={MACHINES_HELP.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        actions={
          !remote &&
          machines !== null &&
          machines.length > 0 &&
          machines.length < MAX_MACHINES
            ? addButton
            : undefined
        }>
        <DataState
          what="machines"
          data={machines}
          error={readError}
          loading="Loading machines…"
          onRetry={read}
          empty={
            <SettingsPanel>
              <EmptyState
                icon={<Server className="size-[18px]" />}
                heading="No machines yet"
                actions={remote ? undefined : addButton}>
                Run Geniro on a Linux machine you own, so agents keep working
                while this Mac is closed.
              </EmptyState>
            </SettingsPanel>
          }>
          {(list) => (
            <SettingsList aria-label="Machines">
              {list.map((machine) => (
                <MachineRow
                  key={machine.id}
                  machine={machine}
                  remote={remote}
                  opening={opening === machine.id}
                  onOpen={() => void open(machine)}
                  onRemove={() => setRemoving(machine)}
                />
              ))}
            </SettingsList>
          )}
        </DataState>
        {remote && machines !== null ? (
          <p className="m-0 px-[14px] text-[12.5px] leading-[1.45] text-muted-foreground max-sm:text-[13px]">
            Add and open them in Geniro on your Mac.
          </p>
        ) : null}
        {machines
          ?.filter(({ problem }) => problem !== null)
          .map((machine) => (
            <Problem key={machine.id} machine={machine} />
          ))}
      </SettingsGroup>

      <AddMachineDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={() => {
          setAdding(false);
          read();
        }}
      />
      {removing === null ? null : (
        <RemoveMachine
          machine={removing}
          onClose={() => {
            setRemoving(null);
            read();
          }}
        />
      )}
    </SettingsGroups>
  );
}

function MachineRow({
  machine,
  remote,
  opening,
  onOpen,
  onRemove,
}: {
  machine: MachineView;
  remote: boolean;
  opening: boolean;
  onOpen: () => void;
  onRemove: () => void;
}): React.JSX.Element {
  const { tone, word } = STATUS[opening ? 'connecting' : machine.status];
  const silent = machine.status === 'no-answer';
  const [, user = '', host, port = ''] =
    /^(.*@)?(.*?)(:\d+)?$/.exec(machine.address) ?? [];
  return (
    <li data-slot="machine-row" data-status={machine.status}>
      <Row
        gap={3}
        className="min-h-[54px] px-[14px] py-[8px] max-sm:min-h-[60px]">
        <span className="flex min-w-0 flex-1 flex-col gap-[2px] sm:flex-row sm:items-center sm:gap-[12px]">
          <span className="flex min-w-0 flex-col gap-[2px] sm:flex-1">
            <RowText
              wrapOnPhone
              title={machine.name}
              className="text-[13px] font-medium max-sm:text-[15px]">
              {machine.name}
            </RowText>
            <RowText
              wrapOnPhone
              title={machine.address}
              className="type-mono text-muted-foreground max-sm:text-[13px]">
              {user}
              <wbr />
              {host}
              <wbr />
              <span className="whitespace-nowrap">{port}</span>
            </RowText>
          </span>
          <span className="flex shrink-0 items-center gap-[4px] text-[12px]/[16px] text-muted-foreground max-sm:text-[13px]/[18px]">
            <StatusDot
              tone={tone}
              word={word}
              className="max-sm:text-[13px]/[18px]"
            />
            {machine.silentSince === null || opening ? null : (
              <span className="whitespace-nowrap">
                since {formatDayAndClock(machine.silentSince)}
              </span>
            )}
          </span>
        </span>
        {remote ? null : (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-w-[80px] shrink-0 max-sm:h-touch"
              busy={opening}
              title={
                silent
                  ? `Reach ${machine.name} again and open it`
                  : `Open ${machine.name} in its own window`
              }
              onClick={onOpen}>
              {silent ? 'Try again' : 'Open'}
            </Button>
            <RowActionsMenu
              label={`Actions for ${machine.name}`}
              items={[
                { value: 'remove', label: 'Remove…', tone: 'destructive' },
              ]}
              note={
                machine.version === null
                  ? 'Version not known yet'
                  : `Geniro ${machine.version}`
              }
              onSelect={onRemove}
            />
          </>
        )}
      </Row>
    </li>
  );
}

/**
 * Why a machine cannot be opened, and the command for the user's own terminal
 * that fixes it. Under the list, so a machine that stops never moves the
 * buttons of the others.
 */
function Problem({
  machine: { name, problem, fix },
}: {
  machine: MachineView;
}): React.JSX.Element {
  return (
    <div
      data-slot="machine-problem"
      className="flex flex-col gap-[6px] px-[14px] text-[12.5px] leading-[1.45] text-muted-foreground max-sm:text-[13px]">
      <p className="m-0 break-words">
        <span className="font-medium text-foreground">{name}</span>: {problem}
      </p>
      {fix === null ? null : (
        <span className="flex min-w-0 items-center gap-[6px] rounded-md bg-accent py-[4px] pr-[4px] pl-[10px]">
          <code
            title={fix}
            className="type-mono min-w-0 flex-1 truncate text-foreground">
            {fix}
          </code>
          <CopyButton text={fix} label="Copy the command" />
        </span>
      )}
    </div>
  );
}

function AddMachineDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
}): React.JSX.Element {
  const name = useOwnLiveValue('');
  const address = useOwnLiveValue('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    problem: string;
    fix: string | null;
  } | null>(null);
  const filled = (text: string): boolean => text.trim() !== '';
  const nameFilled = useLiveValueFact(name, filled);
  const addressFilled = useLiveValueFact(address, filled);
  const ready = nameFilled && addressFilled;

  const reset = (): void => {
    name.set('');
    address.set('');
    setFailure(null);
  };
  const close = (): void => {
    reset();
    onClose();
  };
  const add = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      const added = await window.geniro.addMachine({
        name: name.get().trim(),
        address: address.get().trim(),
      });
      if (added.ok) {
        reset();
        onAdded();
      } else {
        setFailure({ problem: added.problem, fix: added.fix });
      }
    } catch (error) {
      setFailure({ problem: describeDaemonError(error), fix: null });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      closeHeld={busy}
      title="Add machine"
      className="max-w-[400px]">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) {
            void add();
          }
        }}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="machine-name">Name</Label>
          <LiveInput
            id="machine-name"
            text={name}
            maxLength={MACHINE_NAME_MAX}
            placeholder="Home server"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="machine-address">SSH address</Label>
          <LiveInput
            id="machine-address"
            text={address}
            maxLength={MACHINE_ADDRESS_MAX}
            placeholder="you@server"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="machine-address-note"
          />
          <p
            id="machine-address-note"
            className="text-[12px] leading-[17px] text-muted-foreground">
            What you type after ssh. Geniro uses your own keys and keeps none.
          </p>
        </div>
        <FormErrorSlot>{failure?.problem ?? null}</FormErrorSlot>
        {failure === null || failure.fix === null ? null : (
          <span className="flex min-w-0 items-center gap-[6px] rounded-md bg-accent py-[4px] pr-[4px] pl-[10px]">
            <code
              title={failure.fix}
              className="type-mono min-w-0 flex-1 truncate">
              {failure.fix}
            </code>
            <CopyButton text={failure.fix} label="Copy the command" />
          </span>
        )}
        <div
          data-keyboard-actions=""
          className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            className="min-w-[124px]"
            disabled={!ready}
            busy={busy}
            busyLabel="Connecting…">
            Add machine
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RemoveMachine({
  machine,
  onClose,
}: {
  machine: MachineView;
  onClose: () => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open
      busy={busy}
      error={error}
      title={`Remove ${machine.name}?`}
      confirmLabel="Remove"
      busyLabel="Removing…"
      onCancel={onClose}
      onConfirm={() => {
        setBusy(true);
        window.geniro
          .removeMachine(machine.id)
          .then(onClose, (failure: unknown) => {
            setError(describeDaemonError(failure));
            setBusy(false);
          });
      }}>
      It leaves this list and its window closes. The machine, its chats and the
      agents working there stay as they are.
    </ConfirmDialog>
  );
}
