import type { ReactNode } from 'react';

import { cn } from '../components/ui/utils';

/** The chip beside Queue on a phone: its glyph steps aside and the name keeps every pixel but the 27 of the dot, the gaps and the arrow, so the model is cut first; under 375px, where no letter of the model fits, the name stands alone. */
export const TIGHT_MODEL_CLASS = [
  'max-sm:[&_[data-slot=who-chip]]:gap-[4px]',
  'max-sm:[&_[data-slot=who-chip]>svg:first-child]:hidden',
  'min-[375px]:max-sm:[&_[data-slot=who-chip]>span:first-of-type]:max-w-[calc(100%-27px)]',
  'max-[375px]:[&_[data-slot=who-chip]>span:first-of-type]:max-w-[calc(100%-16px)]',
  'max-[375px]:[&_[data-slot=who-chip]>span:nth-of-type(2)]:hidden',
].join(' ');

/** Holds the model button of a composer; a phone's one-line field has no room for it until something is typed, and offers it in + meanwhile. */
export function ModelSlot({
  tight = false,
  children,
}: {
  /** Queue and Stop stand in the same line. */
  tight?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-slot="composer-model"
      className={cn(
        'inline-flex min-w-0 max-sm:in-data-[empty]:hidden [&>*]:min-w-0',
        tight && TIGHT_MODEL_CLASS,
      )}>
      {children}
    </span>
  );
}
