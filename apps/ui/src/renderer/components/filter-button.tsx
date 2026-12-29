import { ChevronDown, ListFilter } from 'lucide-react';

import { Button } from './ui/button';
import { cn } from './ui/utils';

/**
 * The one button that opens a page's filter: the glyph, the words of what it
 * shows and a chevron, or the glyph alone where there is no room for words.
 * A filter that hides something is marked by a dot on the glyph, never by the
 * ground, which belongs to hover and to the open menu.
 */
export function FilterButton({
  label,
  glyph,
  words,
  narrowed,
  open = false,
  className,
  wordsClassName,
  ...props
}: {
  /** The accessible name; `words` are said after it. */
  label: string;
  /** In place of the funnel: what the filter chooses, such as a project. */
  glyph?: React.ReactNode;
  /** Drawn beside the glyph; null draws the glyph alone. */
  words: string | null;
  /** Something is hidden by the filter now. */
  narrowed: boolean;
  open?: boolean;
  wordsClassName?: string;
} & Omit<
  React.ComponentProps<typeof Button>,
  'children' | 'variant' | 'size' | 'aria-label'
>): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size={words === null ? 'icon' : 'bar-label'}
      aria-label={words === null ? label : `${label}: ${words}`}
      aria-expanded={open}
      data-slot="filter-button"
      data-narrowed={narrowed ? '' : undefined}
      className={cn(
        'min-w-0 text-foreground max-sm:text-[15px]',
        open && 'bg-accent',
        className,
      )}
      {...props}>
      <span className="relative flex shrink-0" aria-hidden>
        {glyph ?? <ListFilter className="size-[14px] max-sm:size-[18px]" />}
        {narrowed ? (
          <span
            data-slot="filter-dot"
            className="absolute -top-[3px] -right-[3px] size-[7px] rounded-full bg-info ring-2 ring-background"
          />
        ) : null}
      </span>
      {words === null ? null : (
        <>
          <span
            className={cn('min-w-0 truncate leading-[20px]', wordsClassName)}>
            {words}
          </span>
          <ChevronDown className="size-[12px] shrink-0 text-hint" aria-hidden />
        </>
      )}
    </Button>
  );
}
