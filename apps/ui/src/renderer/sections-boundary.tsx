import type React from 'react';

import { ErrorBoundary } from './components/error-boundary';
import { DialogTakesBackContext } from './components/ui/dialog';

/** What stands round every section: a section that breaks keeps the navigation, and going to another one draws it afresh. */
export function SectionsBoundary({
  section,
  narrow,
  children,
}: {
  section: string;
  narrow: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ErrorBoundary resetKey={section}>
      <DialogTakesBackContext.Provider value={narrow}>
        {children}
      </DialogTakesBackContext.Provider>
    </ErrorBoundary>
  );
}
