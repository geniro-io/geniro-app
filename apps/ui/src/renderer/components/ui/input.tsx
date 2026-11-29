import * as React from 'react';

import { cn } from './utils';

function Input({
  className,
  type,
  ...props
}: React.ComponentProps<'input'>): React.JSX.Element {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // `border-border-strong`: a field's edge is a control boundary, held to
        // 3:1. `max-sm:text-[16px]` is iOS's no-zoom floor, in px because this
        // app's rem is 15px.
        'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground border-border-strong flex h-field w-full min-w-0 rounded-lg border px-2.5 py-1 text-sm bg-input-background transition-colors focus-field file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 max-sm:text-[16px]',
        'aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
