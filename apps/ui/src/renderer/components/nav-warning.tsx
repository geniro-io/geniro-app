import type { ReactNode } from 'react';

import { cn } from './ui/utils';

export function NavWarning({
  marked,
  surface = 'sidebar',
  children,
}: {
  marked: boolean;
  /** The surface the item stands on, so the dot's ring cuts it out cleanly. */
  surface?: 'window' | 'sidebar';
  children: ReactNode;
}): React.JSX.Element {
  if (!marked) {
    return <>{children}</>;
  }
  return (
    <span className="relative flex shrink-0">
      {children}
      <span
        data-slot="nav-warning"
        aria-hidden="true"
        className={cn(
          'absolute -bottom-0.5 -left-0.5 size-2 rounded-full bg-warning ring-2',
          surface === 'window' ? 'ring-window' : 'ring-sidebar',
        )}
      />
    </span>
  );
}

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
  warning: string | undefined,
): string {
  return [label, count > 0 ? `${count} waiting` : null, warning ?? null]
    .filter((part): part is string => part !== null)
    .join(', ');
}
