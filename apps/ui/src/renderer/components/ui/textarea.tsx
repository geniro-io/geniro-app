import * as React from 'react';

import { cn } from './utils';

/**
 * `ref` rides the PROPS, which React 19 supports directly — no `forwardRef`,
 * which nothing else in this directory uses either. It exists because
 * `ExpandableTextarea` measures the element to grow it with its text.
 */
function Textarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>): React.JSX.Element {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // `border-border-strong` for the same reason as `Input` — a field's
        // edge is a control boundary, not a divider. See the note there.
        // `max-sm:text-[16px]` is iOS's no-zoom floor, in px because this
        // app's rem is 15px — see `input.spec.tsx`.
        'resize-none border-border-strong placeholder:text-muted-foreground aria-invalid:border-destructive flex min-h-16 w-full rounded-lg border bg-input-background px-2.5 py-2 text-sm transition-colors focus-field disabled:cursor-not-allowed disabled:opacity-50 max-sm:text-[16px]',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
