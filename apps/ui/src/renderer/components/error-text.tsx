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
