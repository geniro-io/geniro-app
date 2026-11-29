import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from './utils';

/**
 * The sheet's switch: a 28×16 track with a 12px knob, the phone's 40×24 with
 * a 20px knob. Off is the chips tone with a hint-coloured knob, on is the
 * primary ink with its foreground knob, in the fast step.
 *
 * The SIZE is a variant rather than something a caller shrinks with utility
 * classes: the knob's travel is a fixed distance per size, so a track resized
 * from outside would leave the knob travelling the old distance.
 */
const switchVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center rounded-full transition-colors duration-fast ease-standard focus-outline disabled:cursor-not-allowed disabled:opacity-45',
  {
    variants: {
      size: {
        default: 'h-4 w-7',
        sm: 'h-4 w-7',
        touch: 'h-6 w-10',
      },
    },
    defaultVariants: { size: 'default' },
  },
);

/**
 * The knob sits 2px from the left and travels to 2px from the right:
 * default 28-12-2 = 14 (`translate-x-3.5`), touch 40-20-2 = 18
 * (`translate-x-4.5`).
 */
const switchThumbVariants = cva(
  'pointer-events-none block rounded-full transition-[transform,background-color] duration-fast ease-standard',
  {
    variants: {
      size: { default: 'size-3', sm: 'size-3', touch: 'size-5' },
      checked: {
        true: 'bg-primary-foreground',
        false: 'translate-x-0.5 bg-hint',
      },
    },
    compoundVariants: [
      { size: ['default', 'sm'], checked: true, class: 'translate-x-3.5' },
      { size: 'touch', checked: true, class: 'translate-x-4.5' },
    ],
    defaultVariants: { size: 'default', checked: false },
  },
);

/**
 * A token-driven on/off toggle built on a native `<button role="switch">`.
 * Pick a `size`; never resize it through `className`.
 */
function Switch({
  checked,
  onCheckedChange,
  className,
  disabled,
  size,
  ...props
}: Omit<React.ComponentProps<'button'>, 'onChange' | 'type' | 'size'> &
  VariantProps<typeof switchVariants> & {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
  }): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-slot="switch"
      data-state={checked ? 'checked' : 'unchecked'}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        switchVariants({ size }),
        checked ? 'bg-primary' : 'bg-accent',
        className,
      )}
      {...props}>
      <span className={cn(switchThumbVariants({ size, checked }))} />
    </button>
  );
}

export { Switch };
