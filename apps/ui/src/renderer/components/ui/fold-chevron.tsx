import { ChevronDown } from 'lucide-react';
import type * as React from 'react';

import { cn } from './utils';

export const FOLD_CHEVRON_MOTION =
  'transition-transform duration-fast ease-standard motion-reduce:transition-none';

/**
 * The one fold chevron: down while its block is folded (a press opens it), up
 * while it is open. `open` turns it; the caller sets the size and colour.
 */
function FoldChevron({
  open,
  className,
  slot,
}: {
  open: boolean;
  className?: string;
  slot?: string;
}): React.JSX.Element {
  return (
    <ChevronDown
      aria-hidden="true"
      data-slot={slot ?? 'fold-chevron'}
      data-state={open ? 'open' : 'closed'}
      className={cn(
        'shrink-0',
        FOLD_CHEVRON_MOTION,
        open && 'rotate-180',
        className,
      )}
    />
  );
}

export { FoldChevron };
