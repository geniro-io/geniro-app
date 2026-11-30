import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from './utils';

/**
 * The one row: whatever stands in it shares one centre line. Its items are
 * centred, never given a vertical margin, and a text in it gives way with an
 * ellipsis (`RowText`) rather than wrapping under its neighbours.
 */
const rowVariants = cva('flex min-w-0 items-center [&>*]:my-0', {
  variants: {
    gap: {
      0: 'gap-0',
      1: 'gap-[4px]',
      1.5: 'gap-[6px]',
      2: 'gap-[8px]',
      2.5: 'gap-[10px]',
      3: 'gap-[12px]',
      4: 'gap-[16px]',
    },
  },
  defaultVariants: { gap: 2 },
});

function Row({
  className,
  gap,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof rowVariants>): React.JSX.Element {
  return (
    <div
      data-slot="row"
      className={cn(rowVariants({ gap }), className)}
      {...props}
    />
  );
}

/** A text item of a {@link Row}: one line, cut with an ellipsis. */
function RowText({
  className,
  ...props
}: React.ComponentProps<'span'>): React.JSX.Element {
  return (
    <span
      data-slot="row-text"
      className={cn('min-w-0 truncate', className)}
      {...props}
    />
  );
}

export { Row, RowText, rowVariants };
