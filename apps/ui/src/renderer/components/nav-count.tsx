import { cn } from './ui/utils';

/** The attention count on a rail item or a tab; the caller places it. */
export function NavCount({
  count,
  className,
}: {
  count: number;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="nav-count"
      aria-hidden="true"
      className={cn(
        'absolute h-[15px] min-w-[15px] rounded-full bg-attention px-[4px] text-center text-[9.5px] leading-[15px] font-bold text-attention-foreground tabular-nums',
        className,
      )}>
      {count}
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
