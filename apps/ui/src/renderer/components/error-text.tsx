import * as React from 'react';

import { readableDaemonError } from '../daemon-api';
import { cn } from './ui/utils';

/**
 * An inline error line — destructive-tinted small text. The single component for
 * surfacing recoverable errors (onboarding footer, chat error strip, forms).
 */
export function ErrorText({
  className,
  children,
  ...props
}: React.ComponentProps<'p'>): React.JSX.Element {
  return (
    <p
      role="alert"
      className={cn('text-sm break-words text-destructive', className)}
      {...props}>
      {typeof children === 'string' ? readableDaemonError(children) : children}
    </p>
  );
}

/**
 * The place a form keeps for its refusal beside its buttons, two lines tall
 * whether it holds one or not, so a refused press never moves the button it
 * was made on; a longer message scrolls. Where the row is too narrow it wraps
 * to a line of its own.
 */
export function ErrorSlot({
  children,
}: {
  children: string | null;
}): React.JSX.Element {
  return (
    <div
      data-slot="error-slot"
      className="flex h-[32px] min-w-0 flex-[1_1_280px] overflow-y-auto">
      {children === null ? null : (
        <ErrorText className="my-auto min-w-0 text-[12.5px]/[16px]">
          {children}
        </ErrorText>
      )}
    </div>
  );
}
