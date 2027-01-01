import type { ReactNode } from 'react';

import { FoldChevron } from './ui/fold-chevron';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { WRITTEN_NAME_CLASS } from './ui/written-name';

/**
 * A titled block at the foot of a side panel — Artifacts, Pull requests.
 *
 * The heading is ONE string used as both the visible label and the section's
 * accessible name, so the two cannot drift into disagreeing about what the block
 * is called.
 *
 * `count` is drawn beside the label, in the caption's own muted colour: a
 * folded or scrolled block still says how much it holds, and the same number
 * a reader would otherwise count by eye.
 *
 * With `onToggle` the heading folds the section: a chevron before the label
 * says which way, and `open` is the caller's.
 *
 * `written` says the label is a name someone wrote, which keeps its own case.
 */
export function PanelSection({
  label,
  written = false,
  count,
  action,
  open,
  onToggle,
  children,
}: {
  label: string;
  written?: boolean;
  count?: number;
  /** A control for the whole section — a filter — at the heading's end. */
  action?: ReactNode;
  /** Whether a foldable section is open; read only with `onToggle`. */
  open?: boolean;
  onToggle?: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const caption = (
    <>
      <span className={cn(written && WRITTEN_NAME_CLASS)}>{label}</span>
      {count === undefined ? null : (
        <span
          data-slot="panel-section-count"
          className="font-normal tabular-nums">
          {count}
        </span>
      )}
    </>
  );
  const captionClass =
    'flex items-baseline gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase';
  // A mouse press keeps focus where it was, so a key pressed afterwards (a
  // screenshot shortcut's modifiers) cannot light a focus ring on the caption.
  const heading =
    onToggle === undefined ? (
      <span className={captionClass}>{caption}</span>
    ) : (
      <button
        type="button"
        data-slot="panel-section-toggle"
        aria-expanded={open ?? false}
        className={cn(
          captionClass,
          PHONE_TOUCH_REACH_TALL_CLASS,
          'min-w-0 rounded-control text-left focus-outline hover:text-foreground',
        )}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onToggle}>
        <FoldChevron open={open === true} className="size-3 self-center" />
        <span className={cn('truncate', written && WRITTEN_NAME_CLASS)}>
          {label}
        </span>
        {count === undefined ? null : (
          <span
            data-slot="panel-section-count"
            className="font-normal tabular-nums">
            {count}
          </span>
        )}
      </button>
    );
  return (
    <section
      aria-label={label}
      className="flex shrink-0 flex-col gap-1.5 border-t border-border px-[12px] py-2.5">
      {action === undefined ? (
        heading
      ) : (
        <div className="flex min-w-0 items-center justify-between gap-2">
          {heading}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
