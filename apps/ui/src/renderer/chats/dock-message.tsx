import { createContext, useContext } from 'react';

import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';

/**
 * Puts the request that took the message box's place on one line and brings the
 * box back, focused; null where a card did not take it.
 */
export const DockMessageContext = createContext<(() => void) | null>(null);

/** The last action of a card that stands in the message box's place. */
export function DockMessageButton({
  className,
}: {
  className?: string;
}): React.JSX.Element | null {
  const write = useContext(DockMessageContext);
  return write === null ? null : (
    <Button
      type="button"
      variant="ghost"
      data-slot="dock-write-message"
      className={cn(
        'font-normal text-muted-foreground in-data-answering:hidden max-sm:h-touch max-sm:text-[15px]',
        className,
      )}
      onClick={write}>
      Write a message instead
    </Button>
  );
}
