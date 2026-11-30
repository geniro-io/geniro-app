import * as React from 'react';

import { cn } from './utils';

/**
 * The sheet's text field: 32px, radius 8, the page ground inside a 1px inset
 * hairline. Focus thickens the inset (`focus-field`), an error turns it
 * crimson; neither changes the box. The error line itself is `FieldError`.
 * `max-sm:text-[16px]` is iOS's no-zoom floor, in px because this app's rem
 * is 15px.
 */
const FIELD_SURFACE =
  'bg-card text-[13px] text-foreground shadow-[inset_0_0_0_1px_var(--border)] placeholder:text-hint selection:bg-primary selection:text-primary-foreground transition-shadow duration-fast ease-standard focus-field aria-invalid:shadow-[inset_0_0_0_1.5px_var(--destructive)] disabled:cursor-not-allowed disabled:opacity-45 max-sm:text-[16px]';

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
        FIELD_SURFACE,
        'flex h-field w-full min-w-0 rounded-lg px-[10px] file:inline-flex file:h-[28px] file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground max-sm:h-[34px]',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The 12px crimson line 5px under a field. Its row is always there, empty
 * when the field is fine, so an error never pushes what follows.
 */
function FieldError({
  id,
  children,
  className,
}: {
  id?: string;
  children?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <p
      id={id}
      data-slot="field-error"
      aria-live="polite"
      className={cn(
        'mt-[5px] min-h-[17px] text-[12px] leading-[17px] text-destructive',
        className,
      )}>
      {children}
    </p>
  );
}

export { FIELD_SURFACE, FieldError, Input };
