import type { ReactNode } from 'react';

import { DialogTakesBackContext } from '../components/ui/dialog';
import { useNarrowViewport } from '../components/use-narrow-viewport';

/** A screen as `App` draws it, where a phone's Back closes its dialogs first. */
export function InTheShell({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <DialogTakesBackContext.Provider value={useNarrowViewport()}>
      {children}
    </DialogTakesBackContext.Provider>
  );
}
