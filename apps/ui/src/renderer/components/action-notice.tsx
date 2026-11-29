import { X } from 'lucide-react';
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';

import { Button } from './ui/button';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

export const DEFAULT_ACTION_NOTICE_MS = 8_000;

export interface ActionNoticeAction {
  label: string;
  onAction: () => void;
}

/**
 * A compact notice: an icon, a title and a detail line, each on one line, at
 * most one quiet action and a close control. It withdraws itself after
 * `durationMs`, and the countdown pauses while the pointer is over it.
 */
export function ActionNotice({
  icon,
  title,
  detail,
  detailHint,
  action,
  durationMs = DEFAULT_ACTION_NOTICE_MS,
  onDismiss,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  detail?: string;
  /** The detail line's tooltip; the line itself when absent. */
  detailHint?: string;
  action?: ActionNoticeAction;
  durationMs?: number;
  onDismiss: () => void;
  className?: string;
}): React.JSX.Element {
  const [hovered, setHovered] = useState(false);
  const remaining = useRef(durationMs);
  const dismiss = useLatestCallback(() => onDismiss(), [onDismiss]);

  useEffect(() => {
    if (hovered) {
      return;
    }
    const started = Date.now();
    const timer = setTimeout(dismiss, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (Date.now() - started),
      );
    };
  }, [hovered, dismiss]);

  return (
    <div
      role="status"
      data-slot="action-notice"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        'flex max-w-[420px] animate-notice-in items-center gap-[10px] rounded-card bg-accent py-[7px] pr-[7px] pl-[12px] text-foreground shadow-[0_0_0_1px_var(--border),0_8px_20px_rgb(0_0_0/0.25)]',
        className,
      )}>
      <span
        aria-hidden
        data-slot="action-notice-icon"
        className="flex shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-[14px]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p
          data-slot="action-notice-title"
          title={title}
          className="m-0 truncate text-[13px] font-medium">
          {title}
        </p>
        {detail === undefined ? null : (
          <p
            data-slot="action-notice-detail"
            title={detailHint ?? detail}
            className="m-0 truncate text-[12px]/[16px] text-muted-foreground">
            {detail}
          </p>
        )}
      </div>
      {action === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-[26px] shrink-0 text-foreground"
          onClick={action.onAction}>
          {action.label}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-[26px] shrink-0"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={onDismiss}>
        <X className="size-[14px]" />
      </Button>
    </div>
  );
}
