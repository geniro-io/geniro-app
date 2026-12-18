import { HelpCircle } from 'lucide-react';

import { HINT_PANEL_CLASS, HoverPopover } from './hover-popover';
import { PHONE_TOUCH_REACH_TIGHT_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/**
 * A "?" beside a setting or a button, with the longer explanation behind it:
 * shown on hover or keyboard focus, pinned by a press. Below `sm` an invisible
 * box 40px tall stretches its press target, so the glyph and the line around it
 * keep their size; it is as wide as the glyph and the 6px gap either side
 * because the label before a "?" and the button after it are press targets too.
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
      triggerClassName={cn(
        PHONE_TOUCH_REACH_TIGHT_CLASS,
        'text-hint transition-colors duration-fast ease-standard is-hover:text-foreground',
      )}
      panelClassName={HINT_PANEL_CLASS}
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
