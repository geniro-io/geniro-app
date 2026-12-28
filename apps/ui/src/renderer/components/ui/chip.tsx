import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { ChevronDown } from 'lucide-react';
import * as React from 'react';

import { PHONE_TOUCH_REACH_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * The flat control chip: muted text with a tight leading icon, no border and
 * no fill until hover — the composer footer's one visual language, in the
 * spirit of Cursor's own footer controls.
 *
 * It is the SINGLE source of that look: `Select`'s `ghost` variant is built
 * from these very classes, so a picker chip and a static chip cannot drift
 * apart. A static chip states a fixed choice; an interactive one opens a
 * picker and carries a trailing {@link ChipChevron} — the chevron is what
 * tells the two apart, so never put one on a static chip.
 *
 * `tone` says whether the value is the USER'S to change, and it is the one
 * thing a reader scanning the composer footer needs: the folder and branch a
 * run was started in are facts about it and can never be edited from there,
 * while the model, effort and approval mode are live controls. The two used to
 * render identically, so the row read as five equal pickers of which two
 * silently did nothing.
 *
 * It is a separate axis from `interactive` on purpose. `interactive` is about
 * BEHAVIOUR (does this open a menu, does it take focus); `tone` is about
 * AUTHORITY (is this value yours). A disabled picker is interactive-but-locked
 * and still `active` — greying it would say "not yours to change" about a
 * control that is yours as soon as the turn ends.
 */
const chipVariants = cva(
  "inline-flex h-control w-fit min-w-0 shrink-0 items-center gap-[6px] whitespace-nowrap rounded-control px-[8px] text-[12.5px] font-normal [&>svg]:pointer-events-none [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-[14px]",
  {
    variants: {
      interactive: {
        true: cn(
          'cursor-pointer focus-outline transition-colors duration-fast ease-standard is-hover:bg-accent is-hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-45',
          PHONE_TOUCH_REACH_CLASS,
        ),
        false: '',
      },
      /**
       * The sheet's chip shapes. `flat` takes no ground until hover; `h`
       * stands in the chips tone; `pill` is the composer's "where" pill
       * (radius 14, a hairline inset, its "in" in the hint colour); `suggestion`
       * is a fast action under the composer (26px, radius 13, a hairline inset,
       * secondary text). Both grow on a phone, as the sheet draws them.
       */
      look: {
        flat: 'max-sm:text-[13px]',
        h: 'bg-accent max-sm:text-[13px]',
        pill: 'gap-[7px] rounded-[14px] pr-[9px] pl-[11px] shadow-[inset_0_0_0_1px_var(--border)] max-sm:h-[34px] max-sm:rounded-[17px] max-sm:pr-[12px] max-sm:pl-[14px] max-sm:text-[14.5px]',
        suggestion:
          'h-[26px] rounded-[13px] px-[10px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] max-sm:h-[32px] max-sm:rounded-[16px] max-sm:px-[13px] max-sm:text-[14px]',
      },
      tone: {
        /** The user's to change: full-contrast label. */
        active: 'text-foreground',
        /** Stated for context, not editable here: recedes. */
        muted: 'text-muted-foreground',
      },
    },
    defaultVariants: { interactive: false, tone: 'muted', look: 'flat' },
  },
);

function Chip({
  className,
  interactive,
  tone,
  look,
  asChild = false,
  ...props
}: React.ComponentProps<'span'> &
  VariantProps<typeof chipVariants> & {
    asChild?: boolean;
  }): React.JSX.Element {
  const Comp = asChild ? Slot : 'span';
  return (
    <Comp
      data-slot="chip"
      data-tone={tone ?? 'muted'}
      data-look={look ?? 'flat'}
      className={cn(chipVariants({ interactive, tone, look }), className)}
      {...props}
    />
  );
}

/**
 * The affordance marking a chip as a picker. Sized explicitly so the chip's
 * `[&>svg]` sizing rule leaves it alone, and click-through so it never eats a
 * press meant for the control underneath it.
 */
function ChipChevron({ className }: { className?: string }): React.JSX.Element {
  return (
    <ChevronDown
      aria-hidden
      className={cn(
        'pointer-events-none size-[12px] shrink-0 text-hint',
        className,
      )}
    />
  );
}

export { Chip, ChipChevron, chipVariants };
