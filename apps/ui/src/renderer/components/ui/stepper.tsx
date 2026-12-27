import { Minus, Plus } from 'lucide-react';

import { Button } from './button';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * A small whole number, changed by pressing − and +.
 *
 * It replaces `<Input type="number">` for the same reason `select.tsx` replaces
 * the native `<select>`: the spinner a browser draws is an OS control. It
 * ignores every token (measured against this palette as two grey chevrons in a
 * light box, on a dark panel), its hit target is a few pixels tall, it is
 * invisible to the DOM so nothing can assert on it, and it comes with a text
 * field that accepts `-4` and `1e9` — so the caller ends up validating input
 * for a control whose whole job is to offer three or four values.
 *
 * There is no text field here at all. That is the point rather than a
 * simplification: a stepper over a bounded range makes an out-of-range value
 * unreachable by construction, where a number field makes it typeable and
 * leaves every call site to refuse it.
 *
 * `role="spinbutton"` is the ARIA role for exactly this, and it is honoured
 * rather than merely spelled — the value is focusable and answers the arrow,
 * page and Home/End keys a screen reader tells its user to press. A role that
 * promises keyboard handling it does not implement is worse for that user than
 * no role at all.
 */
const GROUP_HEIGHT = { default: 'h-control', sm: 'h-[24px]' } as const;
const BUTTON_WIDTH = {
  default: 'w-[26px] max-sm:w-touch',
  sm: 'w-[22px] max-sm:w-touch',
} as const;
const VALUE_WIDTH = { default: 'min-w-[30px]', sm: 'min-w-[24px]' } as const;

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled = false,
  className,
  unit,
  size = 'default',
  'aria-label': ariaLabel,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  className?: string;
  /** The unit after the control, in the hint colour ("min"). */
  unit?: string;
  /** `sm` is the 24px step of a dense 32px row; a phone keeps its 34px. */
  size?: 'default' | 'sm';
  /** Names the VALUE, which is the spinbutton — the buttons derive theirs. */
  'aria-label': string;
}): React.JSX.Element {
  // Clamped rather than trusted: `value` is whatever the caller holds, and a
  // row written by an older build (or a daemon whose ceiling has since moved)
  // must not make the control offer a step it cannot take.
  const current = Math.min(max, Math.max(min, value));
  const atMin = current <= min;
  const atMax = current >= max;

  const move = (next: number): void => {
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped !== current) {
      onChange(clamped);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    // The keys a spinbutton owes its user, per ARIA. Each one PREVENTS the
    // default: ArrowUp/Down would otherwise scroll the panel this sits in.
    const by: Record<string, number> = {
      ArrowUp: step,
      ArrowRight: step,
      ArrowDown: -step,
      ArrowLeft: -step,
      PageUp: step,
      PageDown: -step,
    };
    if (event.key in by) {
      event.preventDefault();
      move(current + (by[event.key] ?? 0));
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      move(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      move(max);
    }
  };

  const control = (
    <div
      data-slot="stepper"
      className={cn(
        'flex shrink-0 items-center rounded-control bg-accent max-sm:h-[34px]',
        GROUP_HEIGHT[size],
        disabled && 'opacity-45',
        className,
      )}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        // `rounded-r-none` so the two ends follow the group's own radius and
        // the middle stays square — three separately rounded controls in a
        // bordered box read as three controls that happen to be adjacent.
        className={cn(
          PHONE_TOUCH_REACH_TALL_CLASS,
          'h-full shrink-0 rounded-r-none text-muted-foreground',
          BUTTON_WIDTH[size],
        )}
        aria-label={`Decrease ${ariaLabel}`}
        disabled={disabled || atMin}
        onClick={() => {
          move(current - step);
        }}>
        <Minus className="size-[12px]" aria-hidden />
      </Button>
      <span
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuenow={current}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-disabled={disabled || undefined}
        onKeyDown={disabled ? undefined : onKeyDown}
        // `tabular-nums` so the group does not change width as the value goes
        // from 9 to 10, which on a proportional face nudges both buttons.
        className={cn(
          'px-[2px] text-center text-[12.5px] max-sm:text-[15px] font-medium tabular-nums focus-outline',
          VALUE_WIDTH[size],
        )}>
        {current}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn(
          PHONE_TOUCH_REACH_TALL_CLASS,
          'h-full shrink-0 rounded-l-none text-muted-foreground',
          BUTTON_WIDTH[size],
        )}
        aria-label={`Increase ${ariaLabel}`}
        disabled={disabled || atMax}
        onClick={() => {
          move(current + step);
        }}>
        <Plus className="size-[12px]" aria-hidden />
      </Button>
    </div>
  );
  if (unit === undefined) {
    return control;
  }
  return (
    <span className="inline-flex items-center gap-[8px]">
      {control}
      <span className="text-[12.5px] text-hint max-sm:text-[13px]">{unit}</span>
    </span>
  );
}
