import { createContext, useContext } from 'react';

import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';

/**
 * Puts the request that took the message box's place on one line and brings the
 * box back, focused; null where a card did not take it.
 */
export const DockMessageContext = createContext<(() => void) | null>(null);

/** The chat's context ring, which leaves the screen with the message box. */
export const DockMeterContext = createContext<React.ReactNode>(null);

/** The last action of a card that stands in the message box's place, beside the ring, which stays while an answer is typed. */
export function DockMessageButton({
  className,
}: {
  className?: string;
}): React.JSX.Element | null {
  const write = useContext(DockMessageContext);
  const meter = useContext(DockMeterContext);
  return write === null ? null : (
    <div
      className={cn(
        'flex items-center justify-center gap-[4px] in-data-answering:max-sm:justify-end in-data-answering:max-sm:has-[>:nth-child(2)]:min-w-[36px]',
        className,
        !meter && 'in-data-answering:hidden',
      )}>
      {meter}
      <Button
        type="button"
        variant="ghost"
        data-slot="dock-write-message"
        className="font-normal text-muted-foreground in-data-answering:hidden max-sm:h-touch max-sm:text-[15px]"
        onClick={write}>
        Write a message instead
      </Button>
    </div>
  );
}
