import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { useNarrowViewport } from '../use-narrow-viewport';
import { BottomSheet, BottomSheetOptions } from './bottom-sheet';
import { ChipChevron, chipVariants } from './chip';
import { Menu, type MenuGroup } from './menu';
import { cn } from './utils';
import {
  VALUE_ROW_CLASS,
  VALUE_ROW_PRESS_CLASS,
  ValueRowBody,
} from './value-row';

export type { MenuGroup as SelectGroup };

/**
 * A form field's trigger: 28px, radius 7, the chips tone, 12.5px, padding
 * 0 8 0 10; open, a 1.5px inset in the hint colour. On a phone 34px at 14px.
 * The select and the time and date fields share it.
 */
export const FIELD_TRIGGER_CLASS =
  'inline-flex min-w-0 cursor-pointer items-center outline-none disabled:cursor-not-allowed h-control gap-[6px] rounded-control bg-accent pr-[8px] pl-[10px] text-[12.5px] text-foreground transition-[background-color,box-shadow] duration-fast ease-standard focus-outline is-hover:bg-card is-hover:shadow-[inset_0_0_0_1px_var(--border)] aria-expanded:shadow-[inset_0_0_0_1.5px_var(--hint)] aria-expanded:is-hover:shadow-[inset_0_0_0_1.5px_var(--hint)] disabled:opacity-45 max-sm:h-[34px] max-sm:text-[14px]';

const triggerVariants = cva(
  'inline-flex min-w-0 cursor-pointer items-center outline-none disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        default: cn(
          FIELD_TRIGGER_CLASS,
          'w-full justify-between aria-invalid:shadow-[inset_0_0_0_1.5px_var(--destructive)] aria-invalid:is-hover:shadow-[inset_0_0_0_1.5px_var(--destructive)]',
        ),
        /** The composer footer's flat picker chip — see `chip.tsx`. */
        ghost: '',
        /** A whole value row of a settings block (`value-row.tsx`): `rowLabel` at the left, the value at the right. */
        row: cn(VALUE_ROW_CLASS, VALUE_ROW_PRESS_CLASS),
        /** A value read as plain text that opens its menu, its chevron shown on hover and focus. */
        plain:
          'group/plain -mx-[6px] h-[26px] max-w-[calc(100%+12px)] gap-[4px] rounded-control px-[6px] text-[12px] text-muted-foreground transition-colors duration-fast ease-standard is-hover:bg-accent is-hover:text-foreground focus-outline aria-expanded:bg-accent aria-expanded:text-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

/** The label the trigger shows for the current value. */
function labelOf(groups: MenuGroup[], value: string | null): string | null {
  for (const group of groups) {
    for (const item of group.items) {
      if (!item.action && item.value === value) {
        return item.label;
      }
    }
  }
  return null;
}

/**
 * The app's one dropdown control.
 *
 * It is deliberately NOT a native `<select>`. macOS draws that as an Aqua popup
 * button whose menu is an OS surface: it ignores every design token, cannot
 * show section headers, leading icons, a checkmark on the current value or a
 * search field, and is invisible to the DOM — so it can be neither
 * screenshotted nor asserted on in a test. Everything below the trigger is
 * therefore ours; see `menu.tsx`.
 *
 * `default` is the bordered form field, `ghost` the composer's flat chip. Both
 * open the same menu, so a picker behaves identically wherever it appears.
 */
export function Select({
  groups,
  value,
  onValueChange,
  variant,
  placeholder,
  triggerLabel,
  rowLabel,
  searchPlaceholder,
  leadingIcon,
  disabled = false,
  flexible = false,
  className,
  id,
  title,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  side,
  align,
  stayOpenOnPick = false,
}: {
  groups: MenuGroup[];
  value: string | null;
  onValueChange: (value: string) => void;
  /** Shown when `value` matches no option (an unset value). */
  placeholder?: string;
  /**
   * Overrides what the TRIGGER shows, when a compact form of the value reads
   * better there than the menu row does — the folder picker lists full paths
   * (two checkouts of one repo share a leaf name) but the chip shows the leaf.
   *
   * A NODE rather than a string, so a trigger can set part of the value in a
   * quieter treatment — the board's project switcher names the project and its
   * folder, and the folder is the smaller of the two facts. It is rendered
   * inside the trigger's own truncating span, so a node passed here brings its
   * own `min-w-0` if it needs to give up width.
   */
  triggerLabel?: React.ReactNode;
  /** What a `row` trigger's row is called; the other variants draw none. */
  rowLabel?: React.ReactNode;
  /** Provided = the menu gets a filter field. */
  searchPlaceholder?: string;
  /** Glyph on the TRIGGER itself (the folder chip's folder icon). */
  leadingIcon?: React.ReactNode;
  disabled?: boolean;
  /**
   * This chip may give up width when its row runs short, truncating its label
   * instead of pushing a neighbour onto a second line.
   *
   * A PROP rather than something the caller can pass through `className`,
   * because the two classes it needs go on the WRAPPER and `className` reaches
   * the trigger — a caller writing `shrink` there sets it on an element whose
   * parent still has `min-width: auto`, which is inert and looks like the rule
   * simply not working. It was, until this existed.
   *
   * Off by default: a chip whose label is a fixed word (`auto-approve`, a model
   * alias) has nothing to gain from an ellipsis, and the row reads best when
   * the width comes off whichever chip holds USER DATA.
   */
  flexible?: boolean;
  className?: string;
  id?: string;
  title?: string;
  'aria-label'?: string;
  /** The value is refused: the field's error state, its line the caller's. */
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
  /** See `Menu`'s `stayOpenOnPick`: for a picker holding several settings at once. */
  stayOpenOnPick?: boolean;
} & VariantProps<typeof triggerVariants>): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const ghost = variant === 'ghost';
  const plain = variant === 'plain';
  const row = variant === 'row';
  const phone = useNarrowViewport();
  const label = labelOf(groups, value);
  // Handed to the menu so it can measure this trigger when it has to escape a
  // clipping container (`MenuAnchorContext`) — every Select gets that for free
  // rather than each caller wiring a ref through the chip that renders it.
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  return (
    <span
      data-slot={ghost ? 'select-chip' : 'select'}
      className={cn(
        'relative inline-flex',
        ghost || plain ? 'w-auto' : 'w-full',
        plain && 'max-w-full min-w-0',
        flexible && 'min-w-0 shrink',
      )}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        data-menu-trigger
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        title={title}
        disabled={disabled}
        className={cn(
          ghost
            ? chipVariants({ interactive: true, tone: 'active' })
            : triggerVariants({ variant }),
          // Both halves are needed and neither works alone. The wrapper shrinks
          // (above); this makes the button FOLLOW it instead of keeping its
          // content width and spilling out — measured without it, a 460px row
          // shrank the wrappers on schedule while the buttons overlapped each
          // other's text, which looks worse than the wrapping it replaced.
          flexible && 'w-full min-w-0',
          className,
        )}
        onClick={() => setOpen((current) => !current)}>
        {row ? (
          <ValueRowBody
            icon={leadingIcon}
            label={rowLabel}
            value={triggerLabel ?? label ?? placeholder ?? ''}
            opens="menu"
          />
        ) : (
          <>
            {leadingIcon}
            <span
              className={cn(
                'truncate',
                !ghost && !plain && 'flex-1 text-left',
              )}>
              {triggerLabel ?? label ?? placeholder ?? ''}
            </span>
            <ChipChevron
              className={cn(
                !ghost && !plain && 'size-[14px] text-hint opacity-100',
                plain &&
                  'opacity-0 group-focus-visible/plain:opacity-100 group-aria-expanded/plain:opacity-100 group-hover/plain:opacity-100',
              )}
            />
          </>
        )}
      </button>
      {phone ? (
        <BottomSheet
          open={open && !disabled}
          onClose={() => setOpen(false)}
          title={ariaLabel}
          label={title}>
          <BottomSheetOptions
            options={groups.flatMap((group) =>
              group.items
                .filter((item) => item.submenu === undefined)
                .map((item) => ({
                  value: item.value,
                  label: item.label,
                  hint: item.hint,
                  disabled: item.disabled,
                })),
            )}
            value={value}
            onSelect={(next) => {
              setOpen(false);
              onValueChange(next);
            }}
          />
        </BottomSheet>
      ) : null}
      <Menu
        open={open && !disabled && !phone}
        groups={groups}
        value={value ?? undefined}
        searchPlaceholder={searchPlaceholder}
        side={side ?? (row ? 'bottom' : undefined)}
        align={align ?? (row ? 'end' : undefined)}
        triggerRef={triggerRef}
        labelledBy={id}
        stayOpenOnPick={stayOpenOnPick}
        onSelect={onValueChange}
        onClose={() => setOpen(false)}
      />
    </span>
  );
}
