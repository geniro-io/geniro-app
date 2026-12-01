import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { Spinner } from './spinner';
import { cn } from './utils';

/**
 * The sheet's button: 28px, radius 7, 12.5/500. Hover and press change tone
 * only (opacity on primary, a ground on the rest), never size or position.
 * `destructive` is the sheet's danger kind: crimson text with no fill.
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
  disabled,
  children,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /**
     * Working on its press: the spinner before its label, dimmed like a
     * disabled button, and never narrower than it stood before the press.
     */
    busy?: boolean;
  }): React.JSX.Element {
  const Comp = asChild ? Slot : 'button';
  const spinning = busy && !asChild;
  const { ref: outerRef, ...rest } = props;
  const node = React.useRef<HTMLButtonElement | null>(null);
  const idleWidth = React.useRef(0);
  React.useLayoutEffect(() => {
    const el = node.current;
    if (el === null || asChild) {
      return;
    }
    if (!busy) {
      el.style.minWidth = '';
      idleWidth.current = el.offsetWidth;
    } else if (idleWidth.current > 0) {
      el.style.minWidth = `${idleWidth.current}px`;
    }
  });
  const setRef = (el: HTMLButtonElement | null): void => {
    node.current = el;
    if (typeof outerRef === 'function') {
      outerRef(el);
    } else if (outerRef) {
      outerRef.current = el;
    }
  };
  return (
    <Comp
      data-slot="button"
      data-size={size ?? 'default'}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cn(buttonVariants({ variant, size, className }))}
      ref={setRef}
      {...rest}>
      {spinning ? (
        <span
          data-slot="button-label"
          className="inline-flex items-center justify-center gap-[6px]">
          <Spinner className="size-[14px] text-current" />
          {children}
        </span>
      ) : (
        children
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
