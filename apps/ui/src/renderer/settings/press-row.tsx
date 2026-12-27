import { ChevronRight } from 'lucide-react';
import type React from 'react';

import { AttentionBar } from '../components/attention-bar';
import { cn } from '../components/ui/utils';

/** Rounds a press row's hover fill where it is a direct row of a panel. */
export const PANEL_PRESS_ROW_CLASS = 'first:rounded-t-card last:rounded-b-card';

/** A row of a settings panel that opens something: its name, one line, a chevron. */
export function PressRow({
  label,
  line,
  trailing,
  settingId,
  attention = false,
  className,
  ...props
}: Omit<React.ComponentProps<'button'>, 'children'> & {
  label: React.ReactNode;
  line?: React.ReactNode;
  /** What waits on the user, before the chevron. */
  trailing?: React.ReactNode;
  settingId?: string;
  /** The row waits on the user: the bar at its left edge, its line in the attention colour. */
  attention?: boolean;
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-setting-id={settingId}
      className={cn(
        'flex min-h-row w-full min-w-0 cursor-pointer items-center gap-[12px] px-[14px] py-[10px] text-left transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent/50 data-[highlight=true]:bg-info-soft max-sm:min-h-[52px]',
        attention && 'relative',
        className,
      )}
      {...props}>
      {attention ? <AttentionBar /> : null}
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="text-[13px] leading-[1.4] font-medium wrap-anywhere max-sm:text-[15px]">
          {label}
        </span>
        {line === undefined || line === null ? null : (
          <span
            className={cn(
              'text-[12.5px] leading-[1.45] font-normal wrap-anywhere tabular-nums max-sm:text-[13px]',
              attention ? 'text-attention' : 'text-muted-foreground',
            )}>
            {line}
          </span>
        )}
      </span>
      {trailing}
      <ChevronRight
        aria-hidden="true"
        className="size-[16px] shrink-0 text-hint"
      />
    </button>
  );
}
