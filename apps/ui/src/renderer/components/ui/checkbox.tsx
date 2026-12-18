import { cva } from 'class-variance-authority';
import { Check } from 'lucide-react';
import * as React from 'react';

import { PHONE_TOUCH_REACH_TALL_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * The 14px mark of a pickable option. `square` ("as many as apply") fills
 * with the primary ink and a 10px check, radius 4; `round` ("one of these")
 * closes its 1.5px ring to a 4.5px one. Both are inset shadows, so the box
 * never changes size between off and on.
 */
const checkIndicatorVariants = cva(
  'flex size-[14px] shrink-0 items-center justify-center transition-[background-color,box-shadow] duration-fast ease-standard',
  {
    variants: {
      shape: {
        square: 'rounded-sm',
        round: 'rounded-full',
      },
      checked: {
        true: '',
        false: 'shadow-[inset_0_0_0_1.5px_var(--hint)]',
      },
    },
    compoundVariants: [
      {
        shape: 'square',
        checked: true,
        class: 'bg-primary text-primary-foreground',
      },
      {
        shape: 'round',
        checked: true,
        class: 'shadow-[inset_0_0_0_4.5px_var(--primary)]',
      },
    ],
    defaultVariants: { shape: 'square', checked: false },
  },
);

function CheckIndicator({
  checked,
  shape,
  className,
  ...props
}: Omit<React.ComponentProps<'span'>, 'children'> & {
  checked: boolean;
  shape: 'square' | 'round';
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="check-indicator"
      className={cn(checkIndicatorVariants({ shape, checked }), className)}
      {...props}>
      {checked && shape === 'square' ? (
        <Check className="size-[10px]" strokeWidth={3} />
      ) : null}
    </span>
  );
}

const OPTION_CLASS =
  'inline-flex max-w-full cursor-pointer items-center gap-[8px] rounded-md text-left text-[13px] focus-outline disabled:cursor-not-allowed disabled:opacity-45';

const PHONE_ROW_CLASS = 'max-sm:min-h-touch';

/**
 * A square checkbox with its label beside it, as a native `<button role="checkbox">`.
 *
 * Space and Enter toggle it through the button's own activation, which every
 * browser fires as a click; a handler of its own would toggle twice on the same key.
 */
function Checkbox({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  compact = false,
  id,
  'aria-label': ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  label: React.ReactNode;
  /** A muted line under the label, inside the same press target. */
  description?: React.ReactNode;
  disabled?: boolean;
  /** One control of a line of others: on a phone it keeps its own height and only its press target grows to 40px. */
  compact?: boolean;
  id?: string;
  /** For a short label that only makes sense beside what it ticks. */
  'aria-label'?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="checkbox"
      id={id}
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      data-slot="checkbox"
      data-state={checked ? 'checked' : 'unchecked'}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        OPTION_CLASS,
        compact ? PHONE_TOUCH_REACH_TALL_CLASS : PHONE_ROW_CLASS,
        description !== undefined && 'items-start',
      )}>
      <CheckIndicator
        checked={checked}
        shape="square"
        className={description !== undefined ? 'mt-[3px]' : undefined}
      />
      {description === undefined ? (
        <span className="min-w-0 break-words">{label}</span>
      ) : (
        <span className="flex min-w-0 flex-col gap-[2px]">
          <span className="break-words">{label}</span>
          <span
            data-slot="checkbox-description"
            className="break-words text-[12px] text-muted-foreground">
            {description}
          </span>
        </span>
      )}
    </button>
  );
}

/** One option of a "one of these" choice: the round mark and its label. */
function Radio({
  checked,
  onSelect,
  label,
  disabled = false,
  id,
}: {
  checked: boolean;
  onSelect: () => void;
  label: React.ReactNode;
  disabled?: boolean;
  id?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="radio"
      id={id}
      aria-checked={checked}
      disabled={disabled}
      data-slot="radio"
      data-state={checked ? 'checked' : 'unchecked'}
      onClick={onSelect}
      className={cn(OPTION_CLASS, PHONE_ROW_CLASS)}>
      <CheckIndicator checked={checked} shape="round" />
      <span className="min-w-0 break-words">{label}</span>
    </button>
  );
}

export { Checkbox, CheckIndicator, Radio };
