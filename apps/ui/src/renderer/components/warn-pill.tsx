import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';

import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

const warnPillVariants = cva(
  'inline-flex h-[22px] items-center gap-[6px] whitespace-nowrap rounded-md px-[8px] text-[12px]/[16px] font-medium',
  {
    variants: {
      tone: {
        attention: 'bg-attention-soft text-attention',
        destructive: 'bg-destructive-soft text-destructive',
      },
      asButton: {
        true: `focus-outline transition-colors duration-fast ${PHONE_TOUCH_REACH_TALL_CLASS}`,
        false: '',
      },
    },
    compoundVariants: [
      {
        tone: 'attention',
        asButton: true,
        className:
          'is-hover:bg-[color-mix(in_srgb,var(--attention)_20%,transparent)]',
      },
      {
        tone: 'destructive',
        asButton: true,
        className:
          'is-hover:bg-[color-mix(in_srgb,var(--destructive)_20%,transparent)]',
      },
    ],
    defaultVariants: { tone: 'attention', asButton: false },
  },
);

export type WarnPillProps = VariantProps<typeof warnPillVariants> &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'color'> & {
    icon?: React.ReactNode;
    ref?: React.Ref<HTMLButtonElement>;
  };

/**
 * A warning in a pill: a state the user should look at, in the attention tone
 * (or the failure tone). As a button it takes its hover from the tone alone and
 * never shifts on press.
 */
function WarnPill({
  tone,
  asButton = false,
  icon,
  className,
  children,
  ...props
}: WarnPillProps): React.JSX.Element {
  const classes = cn(warnPillVariants({ tone, asButton }), className);
  if (asButton) {
    return (
      <button
        type="button"
        data-slot="warn-pill"
        className={classes}
        {...props}>
        {icon}
        {children}
      </button>
    );
  }
  return (
    <span data-slot="warn-pill" className={classes}>
      {icon}
      {children}
    </span>
  );
}

export { WarnPill };
