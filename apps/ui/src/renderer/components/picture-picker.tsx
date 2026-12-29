import { Check } from 'lucide-react';
import type React from 'react';

import { cn } from './ui/utils';

export interface PictureOption<V extends string> {
  value: V;
  label: string;
  picture: React.ReactNode;
}

/*
 * A card's parts read `--pick-run` as their animation's iteration count: one
 * run when the card is chosen, endless while it is pointed at, none otherwise.
 */
const CARD_CLASS =
  'flex h-[64px] min-w-0 cursor-pointer flex-col gap-[6px] rounded-control border-2 border-border bg-background pt-[8px] pb-[6px] text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:border-muted-foreground/40 is-hover:text-foreground is-hover:[--pick-ring:var(--muted-foreground)] is-active:bg-muted aria-checked:border-primary aria-checked:text-foreground aria-checked:is-hover:border-primary aria-checked:[--pick-run:1] is-hover:[--pick-run:infinite] [&:focus-visible]:[--pick-run:infinite] disabled:cursor-default disabled:opacity-50 max-sm:h-[72px]';

/**
 * One way to set a choice, drawn: a picture of what it does over its name and a
 * mark. The mark stands in every card, so choosing moves nothing.
 */
export function PictureCard({
  label,
  picture,
  selected,
  flush = false,
  className,
  ...props
}: {
  label: string;
  picture: React.ReactNode;
  selected: boolean;
  /** The picture reaches the card's edges and top, as a window does. */
  flush?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-slot="picture-card"
      className={cn(CARD_CLASS, flush && 'pt-0', className)}
      {...props}>
      <span
        aria-hidden="true"
        data-slot="picture-card-picture"
        className={cn(
          'flex items-center',
          flush
            ? 'h-[32px] overflow-hidden rounded-t-[5px] border-b border-border max-sm:h-[36px]'
            : 'mx-[10px] h-[24px] max-sm:mx-[12px] max-sm:h-[28px]',
        )}>
        {picture}
      </span>
      <span
        data-slot="picture-card-label"
        className="flex h-[16px] items-center justify-center gap-[5px] text-[12px] leading-[16px] font-medium whitespace-nowrap max-sm:h-[20px] max-sm:gap-[6px] max-sm:text-[13px] max-sm:leading-[20px]">
        <span
          aria-hidden="true"
          data-slot="picture-card-mark"
          className={cn(
            'grid size-[12px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors duration-fast ease-standard max-sm:size-[14px]',
            selected
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-[var(--pick-ring,var(--border-strong))]',
          )}>
          {selected ? <Check className="size-[8px]" strokeWidth={4} /> : null}
        </span>
        {label}
      </span>
    </button>
  );
}

/**
 * A choice of two or three, each drawn as a card: a radio group with one tab
 * stop, where the arrows and Home and End move to a card and choose it. Beside
 * its label while the panel is wide, and across the whole panel under it once
 * it is narrow. Only for names no longer than "Saved at once"; a longer or a
 * larger choice is a list.
 */
export function PicturePicker<V extends string>({
  id,
  label,
  value,
  options,
  flush,
  disabled,
  onSelect,
}: {
  id?: string;
  /** The setting's name, read out for the group. */
  label: string;
  value: V;
  options: readonly PictureOption<V>[];
  flush?: boolean;
  disabled?: boolean;
  onSelect: (next: V) => void;
}): React.JSX.Element {
  const choose = (next: V): void => {
    if (next !== value) {
      onSelect(next);
    }
  };
  const move = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const count = options.length;
    const at = options.findIndex((option) => option.value === value);
    const to =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? (at + 1) % count
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? (at - 1 + count) % count
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? count - 1
              : null;
    if (to === null) {
      return;
    }
    event.preventDefault();
    const radios =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="radio"]',
      );
    radios?.[to]?.focus();
    choose(options[to]!.value);
  };
  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      data-slot="picture-picker"
      className="grid shrink-0 auto-cols-[120px] grid-flow-col gap-[8px] @max-[520px]:w-full @max-[520px]:auto-cols-[minmax(0,1fr)]">
      {options.map((option) => (
        <PictureCard
          key={option.value}
          label={option.label}
          picture={option.picture}
          selected={option.value === value}
          flush={flush}
          disabled={disabled}
          tabIndex={option.value === value ? 0 : -1}
          onClick={() => choose(option.value)}
          onKeyDown={move}
        />
      ))}
    </div>
  );
}
