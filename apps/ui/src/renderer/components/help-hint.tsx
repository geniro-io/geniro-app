import { HelpCircle } from 'lucide-react';

import { HoverPopover } from './hover-popover';

/**
 * A "?" beside a setting or a button, with the longer explanation behind it:
 * shown on hover or keyboard focus, pinned by a press.
 */
export function HelpHint({
  subject,
  align = 'start',
  slot = 'help-hint',
  children,
}: {
  /** What is explained; the trigger reads "About <subject>". */
  subject: string;
  align?: 'start' | 'end';
  slot?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <HoverPopover
      slot={slot}
      label={`About ${subject}`}
      panelLabel={subject}
      side="bottom"
      align={align}
      triggerClassName="text-hint transition-colors duration-fast ease-standard is-hover:text-foreground"
      panelClassName="w-max max-w-[300px] rounded-[9px] border-0 bg-accent px-[12px] py-[10px]"
      trigger={
        <HelpCircle aria-hidden="true" className="size-[14px] shrink-0" />
      }>
      <div className="flex flex-col gap-[6px] text-[12.5px] leading-[1.5] text-muted-foreground">
        {children}
      </div>
    </HoverPopover>
  );
}

/** One titled part of a {@link HelpHint}'s explanation. */
export function HelpHintPart({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[2px]">
      <span className="font-semibold text-foreground">{title}</span>
      <p>{children}</p>
    </div>
  );
}
