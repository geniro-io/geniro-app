import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';

import { cn } from './utils';

const kbdVariants = cva(
  'inline-flex items-center justify-center font-mono font-medium [font-variant-ligatures:none]',
  {
    variants: {
      variant: {
        line: 'h-[18px] rounded-sm px-[4px] text-[10.5px] leading-[18px] text-hint shadow-[inset_0_0_0_1px_var(--border)]',
        tone: 'h-[19px] rounded-[5px] bg-accent px-[6px] text-[11.5px] leading-none text-muted-foreground',
      },
    },
    defaultVariants: { variant: 'line' },
  },
);

/** A key name in a shortcut: outlined beside a hint, or a filled tone chip. */
function Kbd({
  className,
  variant,
  ...props
}: React.ComponentProps<'kbd'> &
  VariantProps<typeof kbdVariants>): React.JSX.Element {
  return (
    <kbd
      data-slot="kbd"
      className={cn(kbdVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Kbd, kbdVariants };
