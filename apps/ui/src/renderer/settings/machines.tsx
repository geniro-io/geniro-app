import { Plus, Server } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  MACHINE_NAME_MAX,
  type MachineStatus,
  type MachineView,
  MAX_MACHINES,
} from '../../shared/machines';
import { formatDayAndClock } from '../chats/relative-time';
import { ConfirmDialog } from '../components/confirm-dialog';
import { CopyCommand } from '../components/copy-command';
import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
import { DataState } from '../components/load-state';
import { RenameDialog } from '../components/rename-dialog';
import { RowActionsMenu } from '../components/row-actions-menu';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsList, SettingsPanel } from '../components/settings-panel';
import { StatusDot, type StatusTone } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { Row, RowText } from '../components/ui/row';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import { isRemoteRuntime } from '../remote/remote-session';
import { AddMachineDialog } from './add-machine-dialog';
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
  const [renaming, setRenaming] = useState<MachineView | null>(null);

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
                  onRename={() => setRenaming(machine)}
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
      <RenameDialog
        title="Rename machine"
        fieldLabel="Machine name"
        subject={
          renaming === null ? null : { id: renaming.id, label: renaming.name }
        }
        maxLength={MACHINE_NAME_MAX}
        onRename={async (id, name) => {
          await window.geniro.renameMachine(id, name);
          read();
        }}
        onClose={() => setRenaming(null)}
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
  onRename,
  onRemove,
}: {
  machine: MachineView;
  remote: boolean;
  opening: boolean;
  onOpen: () => void;
  onRename: () => void;
  onRemove: () => void;
}): React.JSX.Element {
  const { tone, word } = STATUS[opening ? 'connecting' : machine.status];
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
          <RowActionsMenu
            label={`Actions for ${machine.name}`}
            items={[
              { value: 'open', label: 'Open window' },
              { value: 'rename', label: 'Rename…' },
              { value: 'remove', label: 'Remove…', tone: 'destructive' },
            ]}
            note={
              machine.version === null
                ? 'Version not known yet'
                : `Geniro ${machine.version}`
            }
            onSelect={(value) => {
              if (value === 'open') {
                onOpen();
              } else if (value === 'rename') {
                onRename();
              } else {
                onRemove();
              }
            }}
          />
        )}
      </Row>
    </li>
  );
}

/**
 * Why a machine cannot be opened, or what it needs while it can, and the command
 * for the user's own terminal that fixes it. Under the list, so a machine that stops never moves the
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
      {fix === null ? null : <CopyCommand command={fix} />}
    </div>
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
      {machine.access.by === 'geniro-key' && machine.status === 'no-answer'
        ? ' It does not answer now, so it goes on letting this Mac in until you run geniro devices there.'
        : null}
    </ConfirmDialog>
  );
}
