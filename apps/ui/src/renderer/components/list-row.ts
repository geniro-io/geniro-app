/** A grouped list, where what the pointer is on and what is open never read as one block: hence the gap, the two grounds and a heading with none. */
export const LIST_CLASS = 'm-0 flex list-none flex-col gap-[2px] p-0';

export const LIST_ROW_CLASS =
  'relative cursor-pointer rounded-lg transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent/50';

export const LIST_ROW_OPEN_CLASS =
  'bg-accent shadow-[inset_0_0_0_1px_var(--border)] is-hover:bg-accent before:absolute before:top-[8px] before:bottom-[8px] before:left-0 before:w-[3px] before:bg-primary';

export const LIST_HEADING_CLASS =
  'cursor-pointer text-muted-foreground transition-colors duration-fast ease-standard focus-outline-inset is-hover:text-foreground';
