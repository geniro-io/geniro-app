import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from './utils';

/**
 * The one row: whatever stands in it shares one centre line. Its items are
 * centred, never given a vertical margin, and a text in it gives way with an
 * ellipsis (`RowText`) rather than wrapping under its neighbours.
 */
const rowVariants = cva('flex min-w-0 items-center [&>*]:my-0', {
  variants: {
    gap: {
      0: 'gap-0',
      1: 'gap-[4px]',
      1.5: 'gap-[6px]',
      2: 'gap-[8px]',
      2.5: 'gap-[10px]',
      3: 'gap-[12px]',
      4: 'gap-[16px]',
    },
    /** Below `sm` (a phone-width viewport) the row's actions drop under its first item instead of squeezing it. */
    stackOnPhone: {
      true: 'max-sm:flex-wrap max-sm:gap-y-[6px] max-sm:[&>:first-child]:basis-full',
      false: '',
    },
  },
  defaultVariants: { gap: 2, stackOnPhone: false },
});

function Row({
  className,
  gap,
  stackOnPhone,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof rowVariants>): React.JSX.Element {
  return (
    <div
      data-slot="row"
      className={cn(rowVariants({ gap, stackOnPhone }), className)}
      {...props}
    />
  );
}

/**
 * A text item of a {@link Row}: one line, cut with an ellipsis. `wrapOnPhone`
 * lets it wrap below `sm` instead, for a name or a line a phone would cut to
 * nothing readable beside the row's tag or actions. While a press inside it
 * (`ROW_TEXT_PRESS_CLASS`, which cuts its own words, or a popover trigger that
 * wraps its button) holds the keyboard's focus it stops clipping, or it would
 * cut that press's focus ring away.
 */
function RowText({
  className,
  wrapOnPhone = false,
  ...props
}: React.ComponentProps<'span'> & {
  wrapOnPhone?: boolean;
}): React.JSX.Element {
  return (
    <span
      data-slot="row-text"
      className={cn(
        'min-w-0 truncate has-[button:focus-visible]:overflow-visible',
        wrapOnPhone && 'max-sm:whitespace-normal max-sm:break-words',
        className,
      )}
      {...props}
    />
  );
}

/**
 * A press that holds a {@link RowText}'s words: capped at the text's width, so
 * it is cut with its own ellipsis instead of growing past the row.
 */
const ROW_TEXT_PRESS_CLASS =
  'max-w-full min-w-0 truncate text-left [font:inherit]';

/**
 * The ink of the muted words a row carries at its right (a qualifier, a count,
 * where the row works). A withheld row's words say why it is withheld, so they
 * read in the body's muted ink, never in the lighter hint ink the row's own
 * label takes when it is dimmed.
 */
function rowHintInk(disabled: boolean | undefined): string {
  return disabled === true ? 'text-muted-foreground' : 'text-hint';
}

export { Row, ROW_TEXT_PRESS_CLASS, rowHintInk, RowText, rowVariants };
