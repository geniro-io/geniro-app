import { ConfirmActionButton } from '../components/confirm-action-button';
import { cn } from '../components/ui/utils';
import {
  type CommandStop,
  endsMoreThan,
  type GroupPlace,
} from './process-groups';

/** A folder on one line, cut at its start: the end is what tells two apart. */
export function FolderLine({
  folder,
  className,
}: {
  folder: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="folder-line"
      dir="rtl"
      title={folder}
      className={cn('block min-w-0 truncate text-left', className)}>
      <bdi dir="ltr">{folder}</bdi>
    </span>
  );
}

/** What tells a command's process from another of the same program. */
export function ProcessPlaceLines({
  place: { pid, ports, folder },
  className,
}: {
  place: GroupPlace;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      data-slot="process-place"
      className={cn(
        'flex min-w-0 flex-col text-[12px] text-muted-foreground max-sm:text-[13px]',
        className,
      )}>
      <span className="tabular-nums [overflow-wrap:anywhere]">
        {[`pid ${pid}`, ports].filter((part) => part !== null).join(' · ')}
      </span>
      {folder === null ? null : <FolderLine folder={folder} />}
    </div>
  );
}

/** What the question before a command's Stop says it ends. */
function CommandStopLines({
  stops: { lines, shared, checking },
}: {
  stops: CommandStop;
}): React.JSX.Element {
  return (
    <span data-slot="command-stop" className="flex flex-col gap-2">
      {lines.length === 0 ? (
        checking ? (
          'Checking which processes run it…'
        ) : (
          'Geniro cannot tell which running processes are this command’s. Stop looks once more: if it can tell, they are killed with everything they started, which cannot be undone. If not, nothing is stopped.'
        )
      ) : (
        // The rest of the question takes up to 520px of the window; only the list scrolls.
        <span
          data-slot="command-stop-list"
          className="-mr-[16px] flex max-h-[max(96px,calc(100dvh-520px))] flex-col gap-2 overflow-y-auto pr-[16px]">
          {lines.map((line) => (
            <span
              key={line}
              className="text-xs [overflow-wrap:anywhere] text-foreground max-sm:text-[13px]">
              {line}
            </span>
          ))}
        </span>
      )}
      {shared
        ? 'Another running command matches some of these too, and may end with this one.'
        : null}
    </span>
  );
}

/**
 * Stop of a command named by its process. The question names what the Stop ends
 * by a reading taken as it opens, and once more as it is answered: whatever
 * that finds beyond the list is named and asked about anew.
 */
export function CommandStopButton({
  stops,
  target,
  onStop,
  ...button
}: {
  stops: CommandStop;
  /** What the command is for and how long it has run. */
  target: string;
  onStop: () => void | Promise<void>;
} & Pick<
  React.ComponentProps<typeof ConfirmActionButton>,
  'className' | 'title' | 'aria-label'
> & { 'data-slot'?: string }): React.JSX.Element {
  const stop = async (): Promise<void> => {
    const now = await stops.recheck();
    if (now === null) {
      throw new Error(
        'Could not check what this Stop ends, so nothing was stopped. Try again.',
      );
    }
    if (endsMoreThan(now, stops.processes)) {
      throw new Error(
        'This Stop now ends more than was listed, so nothing was stopped. Check the list and press Stop again.',
      );
    }
    await onStop();
  };
  return (
    <ConfirmActionButton
      {...button}
      variant="ghost"
      size="sm"
      question="Stop this command?"
      asks={stops.processes
        .filter(({ ppid }) => !stops.processes.some(({ pid }) => pid === ppid))
        .map(({ pid }) => pid)
        .join()}
      confirmDisabled={stops.checking}
      pinActions
      onAsk={() => void stops.recheck()}
      description={
        <span className="flex flex-col gap-2">
          <span
            data-slot="shell-stop-target"
            className="[overflow-wrap:anywhere] text-foreground">
            {target}
          </span>
          <CommandStopLines stops={stops} />
          {stops.lines.length === 0
            ? null
            : 'It is killed with everything it started. This cannot be undone.'}
        </span>
      }
      confirmLabel="Stop"
      busyLabel="Stopping…"
      onConfirm={stop}>
      Stop
    </ConfirmActionButton>
  );
}
