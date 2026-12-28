import type { LucideIcon } from 'lucide-react';
import { RefreshCw } from 'lucide-react';
import { createElement, useState } from 'react';

import { redactSecrets } from '../redact-secrets';
import { CopyButton } from './copy-button';
import { DetailsToggle, ErrorDetails } from './error-details';
import { Button } from './ui/button';
import { cn } from './ui/utils';

/**
 * A page that cannot be shown: what happened and what to press, in the middle
 * of its room. The technical text is behind "Details", in the room under the
 * buttons, so opening it moves nothing.
 */
export function FailureScreen({
  icon,
  tone = 'failure',
  title,
  text,
  details,
  action,
  onAction,
  className,
}: {
  icon: LucideIcon;
  /** `quiet` is for what is nobody's failure, such as a Mac that sleeps. */
  tone?: 'failure' | 'quiet';
  title: string;
  text: string;
  details: string;
  action: string;
  onAction?: () => void;
  className?: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const shown = redactSecrets(details);
  return (
    <div
      data-slot="failure-screen"
      className={cn(
        'flex h-full min-h-0 flex-col items-center overflow-y-auto px-[24px] py-[24px] text-center',
        className,
      )}>
      <div className="min-h-0 flex-1" />
      {createElement(icon, {
        'aria-hidden': true,
        className: cn(
          'size-[26px] shrink-0',
          tone === 'failure' ? 'text-destructive' : 'text-muted-foreground',
        ),
      })}
      <h1 className="m-0 mt-[14px] text-[15px] font-semibold text-foreground max-sm:text-[18px]">
        {title}
      </h1>
      <p className="m-0 mt-[6px] max-w-[340px] text-[13px] leading-[1.5] text-muted-foreground max-sm:text-[15px]">
        {text}
      </p>
      <div className="mt-[16px] flex items-center justify-center gap-[8px] max-sm:w-full max-sm:max-w-[340px] max-sm:flex-col">
        {onAction ? (
          <Button
            type="button"
            className="max-sm:h-touch max-sm:w-full max-sm:rounded-[11px] max-sm:text-[15px]"
            onClick={onAction}>
            <RefreshCw aria-hidden="true" className="size-[13px]" />
            {action}
          </Button>
        ) : null}
        <CopyButton
          text={shown}
          label="Copy details"
          showLabel
          className="max-sm:h-touch max-sm:w-full max-sm:text-[15px]"
        />
      </div>
      <div className="flex min-h-0 w-full max-w-[540px] flex-1 flex-col items-center gap-[10px] pt-[14px]">
        <DetailsToggle
          open={open}
          className="text-[12px] max-sm:text-[13px]"
          onClick={() => setOpen(!open)}
        />
        {open ? (
          <ErrorDetails
            text={shown}
            className="w-full shrink-0 max-sm:text-[13px]"
          />
        ) : null}
      </div>
    </div>
  );
}
