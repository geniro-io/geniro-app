import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';

export function ManagerStateChip({
  working,
}: {
  working: boolean;
}): React.JSX.Element {
  return (
    <span
      data-slot="manager-state"
      data-state={working ? 'working' : 'idle'}
      className={cn(
        'inline-flex h-[18px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[11.5px] leading-none whitespace-nowrap',
        working ? 'bg-info-soft text-info' : 'bg-accent text-muted-foreground',
      )}>
      {working ? <Spinner pace="frames" /> : null}
      {working ? 'Working' : 'Idle'}
    </span>
  );
}
