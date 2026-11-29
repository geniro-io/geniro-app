import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { Spinner } from './spinner';
import { cn } from './utils';

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 focus-outline aria-invalid:border-destructive cursor-pointer",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-primary/85 active:bg-primary/75',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80',
        outline:
          'border border-border bg-card text-foreground hover:bg-accent hover:text-accent-foreground active:bg-secondary',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 active:bg-secondary/65',
        update:
          'bg-update text-update-foreground hover:bg-update/90 active:bg-update/80',
        // A withheld ghost button must not fill on hover: the fill is the only
        // thing that says it is a button, so it would promise a press that
        // does nothing.
        ghost:
          'hover:bg-accent hover:text-accent-foreground active:bg-secondary aria-disabled:hover:bg-transparent aria-disabled:active:bg-transparent',
        link: 'text-foreground underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-control px-3 has-[>svg]:px-2.5',
        sm: 'h-control px-2.5 has-[>svg]:px-2',
        lg: 'h-field px-4 has-[>svg]:px-3',
        icon: 'size-control',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  busy = false,
  disabled,
  children,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Working on its press: a spinner over the label, the width kept. */
    busy?: boolean;
  }): React.JSX.Element {
  const Comp = asChild ? Slot : 'button';
  const spinning = busy && !asChild;
  return (
    <Comp
      data-slot="button"
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cn(
        buttonVariants({ variant, size, className }),
        spinning && 'relative',
      )}
      {...props}>
      {spinning ? (
        <>
          <span data-slot="button-label" className="invisible contents">
            {children}
          </span>
          <Spinner className="absolute inset-0 m-auto size-3.5 text-current" />
        </>
      ) : (
        children
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
