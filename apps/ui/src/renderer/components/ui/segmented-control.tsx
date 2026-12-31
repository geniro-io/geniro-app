import { cva, type VariantProps } from 'class-variance-authority';
import type React from 'react';

import { TOUCH_REACH_SEGMENT_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * A small run of mutually exclusive options, all of them always visible.
 *
 * Not `select`, which is the app's one DROPDOWN: there are two to four
 * choices, they are worth showing at rest, and switching between them is a
 * thing the reader does constantly — a dropdown hides them behind a click
 * each time. Not `chip` either: a chip states one value, this states a set
 * and which of them is current.
 *
 * `aria-pressed` toggles rather than `role="tab"`: nothing here owns a tab
 * panel — the region below changes CONTENTS — and calling them tabs would
 * promise arrow-key roving this does not implement.
 *
 * The sheet's segment: 24px, padding 0 10, radius 6, 12.5px. The selected one
 * takes the chips tone, ink and weight 500; the rest are secondary text whose
 * hover changes tone only. The phone's are 30px and share the width; a label
 * longer than its share wraps and the track grows. On a
 * touch screen each reaches 44px: the row that scrolls pads 8px above and
 * below for it, over the lines around, so the drawn track keeps its height.
 */
const segmentVariants = cva(
  'inline-flex items-center justify-center gap-[6px] rounded-md whitespace-nowrap transition-colors duration-fast ease-standard focus-outline-inset [&>svg]:size-[14px] [&>svg]:shrink-0',
  {
    variants: {
      size: {
        default: 'h-[24px] px-[10px] text-[12.5px]',
        sm: 'h-[24px] px-[10px] text-[12.5px]',
        touch:
          'min-h-[26px] flex-1 px-[10px] py-[4px] text-center text-[14px] leading-[18px] whitespace-normal',
      },
      selected: {
        true: 'bg-accent font-medium text-foreground',
        false: 'text-muted-foreground is-hover:text-foreground',
      },
    },
    defaultVariants: { size: 'default', selected: false },
  },
);

export function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onSelect,
  size,
  disabled = false,
  className,
}: {
  ariaLabel: string;
  /** `icon` is optional — the Usage page's options are words alone. */
  options: readonly { id: T; label: React.ReactNode; icon?: React.ReactNode }[];
  value: T;
  onSelect: (id: T) => void;
  /** Every option stays drawn with its current value, and none can be picked. */
  disabled?: boolean;
  className?: string;
} & Pick<VariantProps<typeof segmentVariants>, 'size'>): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-slot="segmented-control"
      // `w-fit`: the track hugs its options. Stretched to its container it
      // leaves dead box to the right of the last segment, which reads as a
      // half-drawn control rather than a chosen width.
      className={cn(
        'flex w-fit max-w-full min-w-0 rounded-lg bg-card',
        size === 'touch' && 'w-full',
        className,
      )}>
      {/* A set too wide for its column scrolls inside itself, never past it. */}
      <div className="flex min-w-0 flex-auto items-center gap-[2px] overflow-x-auto overflow-y-hidden rounded-lg p-[2px] [scrollbar-width:none] pointer-coarse:-my-[8px] pointer-coarse:py-[10px]">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.id === value}
            disabled={disabled}
            onClick={() => onSelect(option.id)}
            className={cn(
              'shrink-0',
              TOUCH_REACH_SEGMENT_CLASS,
              segmentVariants({ size, selected: option.id === value }),
              'disabled:cursor-not-allowed disabled:fade-but-logo-45',
            )}>
            {option.icon}
            {option.icon === undefined ? (
              option.label
            ) : (
              <span className="min-w-0">{option.label}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
