import * as React from 'react';

import { cn } from './utils';

/**
 * An open and close region. Its height runs from nothing to its content (grid
 * rows 0fr to 1fr) while it fades in. Under reduced motion only the fade runs.
 * Closed, its content is inert and hidden from assistive technology.
 */
function Expand({
  open,
  children,
  id,
}: {
  open: boolean;
  children: React.ReactNode;
  id?: string;
}): React.JSX.Element {
  return (
    <div
      id={id}
      data-slot="expand"
      data-state={open ? 'open' : 'closed'}
      aria-hidden={open ? undefined : true}
      inert={!open}
      className={cn(
        'grid transition-[grid-template-rows,opacity] duration-base ease-standard motion-reduce:transition-[opacity] motion-reduce:duration-fast',
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

export { Expand };
