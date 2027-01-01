import { ChevronRight } from 'lucide-react';
import type React from 'react';

import { AttentionBar } from '../components/attention-bar';
import { cn } from '../components/ui/utils';

/** Rounds a press row's hover fill where it is a direct row of a panel. */
export const PANEL_PRESS_ROW_CLASS = 'first:rounded-t-card last:rounded-b-card';

/** A press row's words, for a row of its panel that opens nothing. */
export const PRESS_ROW_LABEL_CLASS =
  'text-[13px] leading-[1.4] font-medium wrap-anywhere max-sm:text-[15px]';
export const PRESS_ROW_LINE_CLASS =
  'text-[12.5px] leading-[1.45] font-normal wrap-anywhere tabular-nums max-sm:text-[13px]';

/** A row of a settings panel that opens something: its name, one line, a chevron. */
export function PressRow({
  label,
  line,
  trailing,
  settingId,
  attention = false,
  className,
  href,
  onClick,
  action,
  wideAction = false,
  ...props
}: Omit<React.HTMLAttributes<HTMLElement>, 'children'> & {
  /** The address of the page it opens: the row is then a link. */
  href?: string;
  onClick?: () => void;
  label: React.ReactNode;
  line?: React.ReactNode;
  /** What waits on the user, before the chevron. */
  trailing?: React.ReactNode;
  settingId?: string;
  /** The row waits on the user: the bar at its left edge, its line in the attention colour. */
  attention?: boolean;
  /** A press of its own before the chevron, never inside the link, which stretches over the row; takes `href`. */
  action?: React.ReactNode;
  /** The action is several buttons, which a narrow panel puts on a line of their own. */
  wideAction?: boolean;
}): React.JSX.Element {
  const shared = {
    'data-setting-id': settingId,
    className: cn(
      'flex min-h-row w-full min-w-0 cursor-pointer items-center gap-[12px] px-[14px] py-[10px] text-left transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent/50 data-[highlight=true]:bg-info-soft max-sm:min-h-[52px]',
      attention && 'relative',
      className,
    ),
    ...props,
  };
  const words = (
    <>
      <span className={PRESS_ROW_LABEL_CLASS}>{label}</span>
      {line === undefined || line === null ? null : (
        <span
          className={cn(
            PRESS_ROW_LINE_CLASS,
            attention ? 'text-attention' : 'text-muted-foreground',
          )}>
          {line}
        </span>
      )}
    </>
  );
  const chevron = (
    <ChevronRight
      aria-hidden="true"
      className="size-[16px] shrink-0 text-hint"
    />
  );
  if (action !== undefined && action !== null) {
    return (
      <div
        {...shared}
        className={cn(
          shared.className,
          'relative',
          wideAction && '@max-[520px]:flex-wrap',
        )}>
        {attention ? <AttentionBar /> : null}
        <a
          href={href}
          onClick={onClick}
          className="flex min-w-0 flex-1 flex-col gap-[2px] outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">
          {words}
        </a>
        <span
          className={cn(
            'relative z-[1] flex shrink-0 flex-wrap items-center justify-end gap-[6px]',
            wideAction &&
              '@max-[520px]:order-last @max-[520px]:w-full @max-[520px]:justify-start',
          )}>
          {action}
        </span>
        {chevron}
      </div>
    );
  }
  const content = (
    <>
      {attention ? <AttentionBar /> : null}
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">{words}</span>
      {trailing}
      {chevron}
    </>
  );
  return href === undefined ? (
    <button type="button" onClick={onClick} {...shared}>
      {content}
    </button>
  ) : (
    <a href={href} onClick={onClick} {...shared}>
      {content}
    </a>
  );
}
