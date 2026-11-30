import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';

export type ManagerState = 'idle' | 'working' | 'not-started';

const STATE_TEXT: Record<ManagerState, string> = {
  idle: 'Idle',
  working: 'Working',
  'not-started': 'Not started',
};

/** The manager's state as its node and its window head show it: a working one turns the sky spinner. */
export function ManagerStateChip({
  state,
  slot = 'manager-state',
}: {
  state: ManagerState;
  slot?: string;
}): React.JSX.Element {
  const working = state === 'working';
  return (
    <span
      data-slot={slot}
      data-state={state}
      className={cn(
        'inline-flex h-[20px] shrink-0 items-center gap-[5px] rounded-md px-[6px] text-[12px] leading-none whitespace-nowrap',
        working
          ? 'bg-info-soft text-foreground'
          : 'bg-accent text-muted-foreground',
      )}>
      {working ? (
        <Spinner pace="frames" className="size-[10px] text-info" />
      ) : null}
      {STATE_TEXT[state]}
    </span>
  );
}
