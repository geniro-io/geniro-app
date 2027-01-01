import * as React from 'react';

import { cn } from './utils';

function Card({
  className,
  ...props
}: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="card"
      className={cn(
        'bg-card text-card-foreground flex flex-col rounded-card',
        className,
      )}
      {...props}
    />
  );
}

export { Card };
