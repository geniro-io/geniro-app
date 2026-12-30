import { HelpCircle } from 'lucide-react';

import { HINT_PANEL_CLASS, HoverPopover } from './hover-popover';
import {
  PHONE_TOUCH_REACH_ABOVE_CLASS,
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TIGHT_CLASS,
  TOUCH_REACH_OVER_WORDS_CLASS,
  TOUCH_REACH_PAST_CLASS,
} from './ui/touch-reach';
import { cn } from './ui/utils';

const REACH = {
  tight: PHONE_TOUCH_REACH_TIGHT_CLASS,
  words: TOUCH_REACH_OVER_WORDS_CLASS,
  past: TOUCH_REACH_PAST_CLASS,
  square: PHONE_TOUCH_REACH_CLASS,
  above: PHONE_TOUCH_REACH_ABOVE_CLASS,
};

/**
 * A "?" beside a setting or a button, with the longer explanation behind it:
 * shown on hover or keyboard focus, pinned by a press. Below `sm` an invisible
 * box 44px tall stretches its press target, so the glyph and the line around it
 * keep their size; it is as wide as the glyph and the 6px gap either side
 * because the label before a "?" and the button after it are press targets too.
 * Where one of them is not, `reach` names the side that gives it a full 44px.
 */
export function HelpHint({
  subject,
  align = 'start',
  slot = 'help-hint',
  reach = 'tight',
  children,
}: {
  /** What is explained; the trigger reads "About <subject>". */
  subject: string;
  align?: 'start' | 'end';
  slot?: string;
  /** `words`: the words before it are no press; `past`: nothing is pressed within 26px after it; `square`: nothing is pressed within 15px of it; `above`: a box that scrolls ends right under it. */
  reach?: keyof typeof REACH;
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
        REACH[reach],
        'text-hint transition-colors duration-fast ease-standard is-hover:text-foreground',
      )}
      panelClassName={HINT_PANEL_CLASS}
      trigger={
        <HelpCircle aria-hidden="true" className="size-[14px] shrink-0" />
      }>
      <div className="flex flex-col gap-[6px] text-[12.5px] leading-[1.5] text-muted-foreground max-sm:text-[13px]">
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
