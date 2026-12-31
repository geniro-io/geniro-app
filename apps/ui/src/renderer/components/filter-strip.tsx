import { X } from 'lucide-react';

import { Button } from './ui/button';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/** One condition a list is narrowed by. */
export interface FilterChip {
  key: string;
  /** What is narrowed, muted before its value. */
  label: string;
  value: string;
  onRemove: () => void;
}

/** What a list is narrowed to, a chip a condition with the press that takes it away, and how much is left. */
export function FilterStrip({
  chips,
  found,
  onClear,
}: {
  chips: readonly FilterChip[];
  /** How many the list holds now, in words; null while it is read. */
  found: string | null;
  onClear: () => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="filter-strip"
      className="flex min-w-0 flex-wrap items-center gap-[6px] px-[20px] pt-[10px] pb-[2px] max-sm:gap-y-[10px] max-sm:px-[16px] max-sm:pb-[10px]">
      {chips.map(({ key, label, value, onRemove }) => (
        <span
          key={key}
          data-slot="filter-chip"
          className="flex h-[26px] max-w-full min-w-0 items-center divide-x divide-border rounded-control bg-card text-[12.5px] ring-1 ring-border ring-inset max-sm:h-[34px] max-sm:text-[14px]">
          <span className="shrink-0 px-[8px] text-muted-foreground">
            {label}
          </span>
          <span title={value} className="min-w-0 truncate px-[8px]">
            {value}
          </span>
          <button
            type="button"
            aria-label={`Remove ${label}: ${value}`}
            onClick={onRemove}
            className={cn(
              'flex h-full shrink-0 cursor-pointer items-center rounded-r-control px-[7px] text-hint transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground max-sm:px-[10px]',
              PHONE_TOUCH_REACH_CLASS,
            )}>
            <X aria-hidden="true" className="size-[12px] max-sm:size-[14px]" />
          </button>
        </span>
      ))}
      {chips.length === 0 ? null : (
        <Button
          type="button"
          variant="ghost"
          className="h-[26px] max-sm:h-[34px] max-sm:text-[14px]"
          onClick={onClear}>
          Clear
        </Button>
      )}
      <span
        role="status"
        className="ml-auto text-[12.5px] whitespace-nowrap text-hint tabular-nums max-sm:text-[13px]">
        {found}
      </span>
    </div>
  );
}
