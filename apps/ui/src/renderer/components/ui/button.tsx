import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { Spinner } from './spinner';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * The sheet's button: 28px, radius 7, 12.5/500. Hover and press change tone
 * only (opacity on primary, a ground on the rest), never size or position.
 * `destructive` is the sheet's danger kind: crimson text with no fill;
 * `solid-destructive` is the same danger filled, for an action that deletes.
 * `touch` is the phone's full-width 44px button. `bar` is a page or toolbar
 * header's icon action, 28px and a 44px tile on a phone; `bar-label` is a
 * worded one, 28px tall and at least 44 by 44 on a phone. On a phone a `default`, `sm` or
 * `lg` button presses 44px tall, as wide as it is, through an invisible box
 * unless `reach` is false, where a neighbour stands closer than 6px above or
 * below.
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
        bar: 'size-control rounded-control text-muted-foreground max-sm:size-touch max-sm:focus-visible:outline-offset-[-2px]',
        'bar-label':
          'h-control rounded-control px-[8px] max-sm:h-touch max-sm:min-w-touch max-sm:focus-visible:outline-offset-[-2px]',
      },
    },
    compoundVariants: [
      {
        variant: ['ghost', 'destructive'],
        size: ['default', 'sm'],
        class: 'px-[8px]',
      },
      {
        variant: 'ghost',
        size: ['icon', 'bar'],
        class: 'is-hover:text-foreground',
      },
    ],
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

const REACHING_SIZES = new Set<string>(['default', 'sm', 'lg']);

function Button({
  className,
  variant,
  size,
  asChild = false,
  busy = false,
  busyLabel,
  caption,
  disabled,
  children,
  onClick,
  onBusyPress,
  'aria-disabled': ariaDisabled,
  reach = true,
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
    /** Answers a press while busy, for a button that can say why it is held. */
    onBusyPress?: () => void;
    /**
     * Muted words after the label that say why the button is withheld ("On
     * your Mac"). A disabled button dims as a whole, which would take the
     * caption below readable contrast, so a captioned one dims its label
     * and icon and leaves the caption at full strength.
     */
    caption?: React.ReactNode;
    /** False drops the phone's 44px press box of a `default`, `sm` or `lg` button. */
    reach?: boolean;
  }): React.JSX.Element {
  const Comp = asChild ? Slot : 'button';
  const spinning = busy && !asChild;
  const holdsPress = spinning && disabled !== true;
  const captioned = caption !== undefined && caption !== null && !spinning;
  return (
    <Comp
      data-slot="button"
      data-size={size ?? 'default'}
      aria-busy={busy || undefined}
      aria-disabled={holdsPress ? true : ariaDisabled}
      disabled={disabled === true || (busy && asChild)}
      onClick={
        holdsPress
          ? (event: React.MouseEvent<HTMLButtonElement>) => {
              event.preventDefault();
              onBusyPress?.();
            }
          : onClick
      }
      className={cn(
        buttonVariants({ variant, size }),
        reach &&
          REACHING_SIZES.has(size ?? 'default') &&
          PHONE_TOUCH_REACH_TALL_CLASS,
        captioned && 'group/button disabled:opacity-100',
        className,
        spinning && busyLabel === undefined && 'relative',
      )}
      {...props}>
      {captioned ? (
        <>
          <span
            data-slot="button-label"
            className="inline-flex items-center gap-[6px] group-disabled/button:opacity-45">
            {children}
          </span>
          <span data-slot="button-caption" className="text-muted-foreground">
            {caption}
          </span>
        </>
      ) : !spinning ? (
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
