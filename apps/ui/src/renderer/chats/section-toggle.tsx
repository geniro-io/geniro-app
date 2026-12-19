import type * as React from 'react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { PHONE_TOUCH_ROW_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/**
 * A list section's header that folds the rows under it: a chevron, an optional
 * icon, the name and the count. The System section and the loose Ungrouped
 * section both draw it, so the fold reads the same wherever it appears. On a
 * phone it is at least 40px tall.
 */
export function SectionToggle({
  slot,
  open,
  onToggle,
  icon,
  label,
  count,
  className,
}: {
  slot: string;
  open: boolean;
  onToggle: () => void;
  icon?: React.ReactNode;
  label: string;
  count: number;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-slot={slot}
      aria-expanded={open}
      onClick={onToggle}
      className={cn(
        'flex w-full cursor-pointer items-center gap-[8px] text-left text-[12px] text-muted-foreground focus-outline max-sm:mb-[2px]',
        PHONE_TOUCH_ROW_CLASS,
        className,
      )}>
      <FoldChevron open={open} className="size-[12px] text-hint" />
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="shrink-0 font-normal text-hint tabular-nums">
        {count}
      </span>
    </button>
  );
}
