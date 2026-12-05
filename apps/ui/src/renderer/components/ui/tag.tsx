import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';

import { cn } from './utils';

export type TagHue =
  'sky' | 'green' | 'violet' | 'caramel' | 'crimson' | 'neutral';

const tagVariants = cva('inline-flex shrink-0 items-center whitespace-nowrap', {
  variants: {
    variant: {
      neutral:
        'h-[18px] gap-[5px] rounded-sm px-[6px] text-[11px] font-medium leading-none text-muted-foreground',
      type: 'h-[18px] gap-[5px] rounded-sm px-[6px] text-[11px] font-medium leading-none text-foreground',
      kind: 'h-[22px] gap-[6px] rounded-md pl-[6px] pr-[8px] text-[12px]/[16px] font-semibold text-foreground',
      solid:
        'h-[18px] gap-[5px] rounded-sm bg-primary px-[6px] text-[11px] font-semibold leading-none text-primary-foreground',
    },
    hue: {
      sky: 'bg-info-soft',
      green: 'bg-success-soft',
      violet: 'bg-violet-soft',
      caramel: 'bg-attention-soft',
      crimson: 'bg-destructive-soft',
      neutral: 'bg-accent',
    },
  },
  compoundVariants: [
    { variant: 'type', hue: 'neutral', className: 'text-muted-foreground' },
  ],
  defaultVariants: { variant: 'neutral', hue: 'neutral' },
});

const markVariants = cva('size-[6px] shrink-0 rounded-full', {
  variants: {
    hue: {
      sky: 'bg-info',
      green: 'bg-success',
      violet: 'bg-violet',
      caramel: 'bg-attention',
      crimson: 'bg-destructive',
      neutral: 'bg-hint',
    },
  },
  defaultVariants: { hue: 'neutral' },
});

const iconVariants = cva(
  'inline-flex size-[14px] shrink-0 items-center justify-center [&>svg]:size-[14px] [&>svg]:shrink-0',
  {
    variants: {
      hue: {
        sky: 'text-info',
        green: 'text-success',
        violet: 'text-violet',
        caramel: 'text-attention',
        crimson: 'text-destructive',
        neutral: 'text-muted-foreground',
      },
    },
    defaultVariants: { hue: 'neutral' },
  },
);

export type TagProps = Omit<React.ComponentProps<'span'>, 'color'> &
  VariantProps<typeof tagVariants> & {
    hue?: TagHue | null;
    icon?: React.ReactNode;
  };

/** A tag's look chosen from a table: spread onto `Tag`. */
export type TagTone = Pick<TagProps, 'variant' | 'hue'>;

/**
 * A short label on a row: a neutral word, a memory type with its dot, a
 * change kind with its icon, or one solid word that marks the item it sits on
 * as the one to open first. Colour is the meaning's: the hue stands on the dot,
 * the icon and the soft ground, never on the words.
 */
function Tag({
  className,
  variant,
  hue,
  icon,
  children,
  ...props
}: TagProps): React.JSX.Element {
  const tone: TagHue = variant === 'neutral' || !hue ? 'neutral' : hue;
  return (
    <span
      data-slot="tag"
      className={cn(
        tagVariants({ variant, hue: variant === 'solid' ? null : tone }),
        className,
      )}
      {...props}>
      {variant === 'type' ? (
        <span aria-hidden="true" className={markVariants({ hue: tone })} />
      ) : null}
      {icon === undefined ? null : (
        <span aria-hidden="true" className={iconVariants({ hue: tone })}>
          {icon}
        </span>
      )}
      {children}
    </span>
  );
}

export { Tag, tagVariants };
