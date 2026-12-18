import { cn } from '../components/ui/utils';

/** A Runs on row's place in the chain: 1 is the member's own, 2…N its fallbacks in the order they are tried. */
export function RunsOnNumber({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-[20px] shrink-0 items-center justify-center rounded-pill bg-accent text-[11px] text-muted-foreground tabular-nums',
        className,
      )}>
      {children}
    </span>
  );
}

/**
 * One link of a member's Runs on chain: its number, the CLI chip and the model
 * chip (which may wrap under it when the sheet is narrow), then what marks or
 * moves the row.
 */
export function RunsOnRow({
  slot,
  number,
  agent,
  model,
  mark,
  actions,
}: {
  slot: string;
  number: number;
  agent: React.ReactNode;
  model: React.ReactNode;
  /** Where the row's value comes from in a project's scope, and its reset. */
  mark?: React.ReactNode;
  actions?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot={slot}
      data-number={number}
      className="flex min-h-row min-w-0 items-center gap-[8px] px-[12px] py-[6px] max-sm:flex-wrap">
      <RunsOnNumber>{number}</RunsOnNumber>
      <span className="flex shrink-0 items-center">{agent}</span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-[6px] max-sm:basis-auto [&>*]:max-w-full">
        {model}
      </div>
      {mark === undefined || mark === null ? null : (
        <span className="flex shrink-0 items-center max-sm:order-last max-sm:basis-full max-sm:pl-[28px]">
          {mark}
        </span>
      )}
      {actions === undefined ? null : (
        <span className="flex shrink-0 items-center max-sm:ml-auto">
          {actions}
        </span>
      )}
    </div>
  );
}
