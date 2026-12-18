import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { Spinner } from './spinner';
import { cn } from './utils';

/**
 * The sheet's button: 28px, radius 7, 12.5/500. Hover and press change tone
 * only (opacity on primary, a ground on the rest), never size or position.
 * `destructive` is the sheet's danger kind: crimson text with no fill;
 * `solid-destructive` is the same danger filled, for an action that deletes.
 * `touch` is the phone's full-width 40px button.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-[6px] whitespace-nowrap text-[12.5px] leading-none font-medium transition-[background-color,color,opacity,box-shadow] duration-fast ease-standard focus-outline disabled:pointer-events-none disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 is-active:opacity-72 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[14px]",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground is-hover:opacity-88',
        secondary:
          'bg-accent text-foreground is-hover:bg-card is-hover:shadow-[inset_0_0_0_1px_var(--border)]',
        outline:
          'bg-accent text-foreground is-hover:bg-card is-hover:shadow-[inset_0_0_0_1px_var(--border)]',
        ghost:
          'text-muted-foreground is-hover:bg-card is-hover:text-foreground',
        destructive: 'text-destructive is-hover:bg-destructive-soft',
        'solid-destructive':
          'bg-destructive text-destructive-foreground is-hover:opacity-88',
        update: 'bg-update text-update-foreground is-hover:opacity-88',
        link: 'text-foreground underline-offset-4 is-hover:underline',
      },
      size: {
        default: 'h-control rounded-control px-[12px]',
        sm: 'h-control rounded-control px-[12px]',
        lg: 'h-field rounded-control px-[16px]',
        icon: 'size-control rounded-control text-muted-foreground',
        touch: 'h-touch w-full rounded-[11px] px-[16px] text-[15px]',
      },
    },
    compoundVariants: [
      {
        variant: ['ghost', 'destructive'],
        size: ['default', 'sm'],
        class: 'px-[8px]',
      },
      { variant: 'ghost', size: 'icon', class: 'is-hover:text-foreground' },
    ],
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  busy = false,
  busyLabel,
  disabled,
  children,
  onClick,
  'aria-disabled': ariaDisabled,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /**
     * Working on its press, dimmed like a disabled button and taking no press,
     * yet still focusable (`aria-disabled`), so a keyboard keeps its place
     * while it works. Alone, the spinner stands over the label, kept for
     * assistive tech, so the width is the label's to the pixel.
     */
    busy?: boolean;
    /**
     * Words shown after the spinner while busy ("Pairing…"). They share one
     * grid cell with the hidden resting label, so the button is the wider of
     * the two and never narrower than at rest.
     */
    busyLabel?: React.ReactNode;
  }): React.JSX.Element {
  const Comp = asChild ? Slot : 'button';
  const spinning = busy && !asChild;
  const holdsPress = spinning && disabled !== true;
  return (
    <Comp
      data-slot="button"
      data-size={size ?? 'default'}
      aria-busy={busy || undefined}
      aria-disabled={holdsPress ? true : ariaDisabled}
      disabled={disabled === true || (busy && asChild)}
      onClick={
        holdsPress
          ? (event: React.MouseEvent<HTMLButtonElement>) =>
              event.preventDefault()
          : onClick
      }
      className={cn(
        buttonVariants({ variant, size, className }),
        spinning && busyLabel === undefined && 'relative',
      )}
      {...props}>
      {!spinning ? (
        children
      ) : busyLabel === undefined ? (
        <>
          <span
            data-slot="button-label"
            className="contents text-transparent [&>*]:opacity-0">
            {children}
          </span>
          <Spinner className="absolute inset-0 m-auto size-[14px] text-current" />
        </>
      ) : (
        <span className="grid place-items-center">
          <span
            data-slot="button-label"
            className="invisible col-start-1 row-start-1 inline-flex items-center gap-[6px]">
            {children}
          </span>
          <span
            data-slot="button-busy-label"
            className="col-start-1 row-start-1 inline-flex items-center gap-[6px]">
            <Spinner className="size-[14px] text-current" />
            {busyLabel}
          </span>
        </span>
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
