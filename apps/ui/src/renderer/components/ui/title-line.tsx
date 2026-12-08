import * as React from 'react';

import { cn } from './utils';

/**
 * One title line tall (22px). A control taller than the line that sits in it
 * overflows evenly, so it centres on the title and not on the title's subline.
 */
export function TitleLine({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="title-line"
      className={cn(
        'flex h-[22px] shrink-0 items-center gap-[6px]',
        className,
      )}>
      {children}
    </div>
  );
}
