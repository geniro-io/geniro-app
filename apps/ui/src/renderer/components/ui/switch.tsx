import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { DESKTOP_REACH_CLASS, PHONE_TOUCH_REACH_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * The sheet's switch: a 28×16 track with a 12px knob, the phone's 40×24 with
 * a 20px knob — `default` takes the phone size below `sm` by itself, `sm`
 * stays small everywhere. Off is the chips tone with a hint-coloured knob, on is the
 * primary ink with its foreground knob, in the fast step.
 *
 * The SIZE is a variant rather than something a caller shrinks with utility
 * classes: the knob's travel is a fixed distance per size, so a track resized
 * from outside would leave the knob travelling the old distance.
 */
const switchVariants = cva(
  `inline-flex shrink-0 cursor-pointer items-center rounded-full transition-colors duration-fast ease-standard focus-outline disabled:cursor-not-allowed disabled:opacity-45 ${PHONE_TOUCH_REACH_CLASS}`,
  {
    variants: {
      size: {
        default: `h-[16px] w-[28px] max-sm:h-[24px] max-sm:w-[40px] ${DESKTOP_REACH_CLASS}`,
        sm: `h-[16px] w-[28px] ${DESKTOP_REACH_CLASS}`,
        touch: 'h-[24px] w-[40px]',
      },
    },
    defaultVariants: { size: 'default' },
  },
);

/**
 * The knob sits 2px from the left and travels to 2px from the right:
 * default 28-12-2 = 14 (`translate-x-[14px]`), touch 40-20-2 = 18
 * (`translate-x-[18px]`).
 */
const switchThumbVariants = cva(
  'pointer-events-none block rounded-full transition-[transform,background-color] duration-fast ease-standard',
  {
    variants: {
      size: {
        default: 'size-[12px] max-sm:size-[20px]',
        sm: 'size-[12px]',
        touch: 'size-[20px]',
      },
      checked: {
        true: 'bg-primary-foreground',
        false: 'translate-x-[2px] bg-hint',
      },
    },
    compoundVariants: [
      {
        size: 'default',
        checked: true,
        class: 'translate-x-[14px] max-sm:translate-x-[18px]',
      },
      { size: 'sm', checked: true, class: 'translate-x-[14px]' },
      { size: 'touch', checked: true, class: 'translate-x-[18px]' },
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

/** The switch's drawing for a row that is itself the press, where a second button may not stand. */
function SwitchMark({ checked }: { checked: boolean }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="switch-mark"
      data-state={checked ? 'checked' : 'unchecked'}
      className={cn(
        'pointer-events-none inline-flex h-[16px] w-[28px] shrink-0 items-center rounded-full transition-colors duration-fast ease-standard max-sm:h-[24px] max-sm:w-[40px]',
        checked ? 'bg-primary' : 'bg-accent',
      )}>
      <span className={cn(switchThumbVariants({ checked }))} />
    </span>
  );
}

export { Switch, SwitchMark };
