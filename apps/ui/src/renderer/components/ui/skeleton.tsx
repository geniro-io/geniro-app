import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from './utils';

/**
 * A stand-in for content that has not arrived yet: a block at its final size in
 * the accent ground. It never animates; the spinner is the only thing that moves
 * while something loads.
 */
const skeletonVariants = cva('block bg-accent', {
  variants: {
    variant: {
      line: 'h-[12px] rounded-sm',
      block: 'rounded-card',
      button: 'h-control w-[80px] rounded-control',
    },
  },
  defaultVariants: { variant: 'line' },
});

function Skeleton({
  className,
  variant,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof skeletonVariants>): React.JSX.Element {
  return (
    <div
      {...props}
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(skeletonVariants({ variant }), className)}
    />
  );
}

export { Skeleton, skeletonVariants };
