import { cva, type VariantProps } from 'class-variance-authority';

import { TOUCH_REACH_CLASS } from '../components/ui/touch-reach';

/**
 * The composer shelf's one chip look: separate chips with equal gaps, one per
 * kind of thing, in two roles that differ by meaning.
 *
 * Classes rather than a component: the chips are structurally different
 * elements — the pull request is an anchor, the folder chip a button, the
 * counters hover-popover triggers — so there is no one component to wrap them
 * in. They cannot live in `composer-shelf.tsx` either, which imports two of
 * their users: those would import it back, and a cycle through a `const` is a
 * temporal-dead-zone crash rather than a type error.
 */

/**
 * A shelf chip that is a glyph and a figure, folded or never worded: wide enough
 * that, with the 3px its touch target reaches past each side into the 6px gap,
 * the target is 44px and meets its neighbour's.
 */
const SHELF_GLYPH_CHIP_CLASS =
  'in-data-shelf-compact:min-w-[38px] in-data-shelf-compact:justify-center pointer-coarse:in-data-[slot=composer-shelf]:min-w-[38px] pointer-coarse:in-data-[slot=composer-shelf]:justify-center pointer-coarse:in-data-[slot=composer-shelf]:after:-inset-x-[3px] max-sm:text-[13px] max-sm:in-data-[slot=composer-shelf]:h-[32px] max-sm:in-data-[slot=composer-shelf]:px-[10px] max-sm:in-data-[slot=composer-line]:h-[32px] max-sm:in-data-[slot=composer-line]:px-[10px]';

/** A chip's words, which a folded shelf keeps only for a screen reader. */
export const SHELF_LABEL_CLASS = 'in-data-shelf-compact:sr-only';
/** Words that give way before the shelf folds; a folded shelf is always brief too. */
export const SHELF_FIRST_TO_GO_CLASS = 'in-data-shelf-brief:sr-only';
/** What only the wide shelf draws. */
export const SHELF_WIDE_ONLY_CLASS = 'in-data-shelf-compact:hidden';
/** What goes from a row that does not fit even folded, before it scrolls. */
export const SHELF_LAST_TO_GO_CLASS = 'in-data-shelf-tight:hidden';
/** What only the folded shelf draws. */
export const SHELF_COMPACT_ONLY_CLASS =
  'hidden in-data-shelf-compact:inline-block';

/**
 * Every chip is 24px high whatever it holds, so the row's `items-center` puts
 * every label and glyph on one centre line. The shelf row grows to 44px on a
 * touch screen so the row's clipping does not cut the press target.
 */
const SHELF_CHIP_BASE = `${TOUCH_REACH_CLASS} flex h-[24px] min-w-0 focus-outline items-center gap-[5px] rounded-md px-1.5 text-[12px] whitespace-nowrap transition-colors duration-fast ease-standard disabled:pointer-events-none disabled:opacity-45 aria-disabled:opacity-45 [&_svg]:size-3.5 ${SHELF_GLYPH_CHIP_CLASS}`;

const NEEDS_USER_FILL = {
  attention: 'bg-attention-soft',
  destructive: 'bg-destructive-soft',
} as const;

/** Matches a chip whose fill, or a mark on it, says its subject needs the user. */
export const SHELF_NEEDS_USER_SELECTOR = [
  ...Object.values(NEEDS_USER_FILL).map((fill) => `.${fill}`),
  '[data-shelf-needs-user]',
].join(', ');

/**
 * COUNTER — a reading (what the thread produced or runs): the card ground and
 * hairline the composer card and the working-threads pill share, a soft hue
 * fill only while its subject needs the user. The hairline is drawn inside the
 * box, so a group that clips at its edge never cuts it. ACTION — a press that
 * does something: the button sheet's secondary ground, so every action on the
 * shelf reads as one kind of button and none as a reading.
 */
export const shelfChip = cva(SHELF_CHIP_BASE, {
  variants: {
    role: {
      counter:
        'font-normal text-foreground shadow-[inset_0_0_0_1px_var(--border)]',
      action:
        'bg-accent font-medium text-foreground is-hover:bg-card is-hover:shadow-[inset_0_0_0_1px_var(--border)] aria-expanded:bg-card aria-expanded:shadow-[inset_0_0_0_1px_var(--border)]',
    },
    tone: { neutral: '', attention: '', destructive: '' },
    /** A counter nothing opens (a fixed project, the queue's count) takes no hover fill. */
    interactive: { true: '', false: '' },
  },
  compoundVariants: [
    { role: 'counter', tone: 'neutral', class: 'bg-card' },
    { role: 'counter', tone: 'attention', class: NEEDS_USER_FILL.attention },
    {
      role: 'counter',
      tone: 'destructive',
      class: NEEDS_USER_FILL.destructive,
    },
    {
      role: 'counter',
      interactive: true,
      class: 'is-hover:bg-accent aria-expanded:bg-accent',
    },
  ],
  defaultVariants: { role: 'counter', tone: 'neutral', interactive: true },
});

export type ShelfChipTone = NonNullable<VariantProps<typeof shelfChip>['tone']>;

export const SHELF_COUNTER_CLASS = shelfChip({ role: 'counter' });
export const SHELF_ACTION_CLASS = shelfChip({ role: 'action' });
export const SHELF_STATIC_COUNTER_CLASS = shelfChip({
  role: 'counter',
  interactive: false,
});

/**
 * What a `HoverPopover` chip puts on its WRAPPER, and what it puts on the
 * trigger inside it. `HoverPopover` renders a wrapper span around its
 * trigger, and the WRAPPER is what the shelf lays out: with `shrink-0` on the
 * trigger alone the wrapper collapsed under a crowded row while the button
 * inside refused to, so the button spilled out of its own box and overlapped
 * the next chip.
 */
export const SHELF_CHIP_WRAPPER_CLASS = 'shrink-0';
export const SHELF_COUNTER_TRIGGER_CLASS = `${SHELF_COUNTER_CLASS} shrink-0`;

/**
 * The right-hand cluster of status counters (tasks, notes, agents, sub-agents,
 * monitors, terminals, stages): glyph and figure, the name in the tooltip,
 * spaced like every other chip in the row.
 */
export const SHELF_STATUS_GROUP_CLASS =
  'ml-auto flex shrink-0 items-center gap-[6px] empty:hidden';
