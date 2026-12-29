import type * as React from 'react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';
import { LIST_SECTION_CLASS } from './chat-row-look';

/**
 * A list section's header that folds the rows under it: an optional icon, the
 * name and the count, and the fold at the end. The System section and the loose
 * Ungrouped section both draw it, their names over the rows' titles.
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
        LIST_SECTION_CLASS,
        'cursor-pointer focus-outline-inset',
        className,
      )}>
      <span className="flex w-[14px] shrink-0 items-center justify-center max-sm:w-[18px]">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-[7px]">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 font-normal text-hint tabular-nums">
          {count}
        </span>
      </span>
      <FoldChevron open={open} className="mr-[4px] size-[14px] text-hint" />
    </button>
  );
}
