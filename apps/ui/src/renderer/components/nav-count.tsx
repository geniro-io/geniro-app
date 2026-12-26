import { cn } from './ui/utils';

/**
 * The attention count on a rail item or a tab; the caller places it. `quiet`
 * is a dot in its place, for what can wait.
 */
export function NavCount({
  count,
  quiet = false,
  className,
}: {
  count: number;
  quiet?: boolean;
  className?: string;
}): React.JSX.Element {
  return quiet ? (
    <span
      data-slot="nav-dot"
      aria-hidden="true"
      className={cn('absolute size-[7px] rounded-full bg-attention', className)}
    />
  ) : (
    <span
      data-slot="nav-count"
      aria-hidden="true"
      className={cn(
        'absolute h-[15px] min-w-[15px] rounded-full bg-attention px-[4px] text-center text-[9.5px] leading-[15px] font-bold text-attention-foreground tabular-nums',
        className,
      )}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function navAnnouncement(
  label: string,
  count: number,
  detail: string | undefined,
): string {
  if (count > 0) {
    return detail === undefined
      ? `${label}, ${count} waiting`
      : `${label}, ${count} waiting: ${detail}`;
  }
  return detail === undefined ? label : `${label}, ${detail}`;
}
