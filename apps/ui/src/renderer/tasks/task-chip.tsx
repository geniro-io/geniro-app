import { X } from 'lucide-react';

import { PHONE_TOUCH_REACH_TIGHT_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { labelDotClass } from './task-labels';

/** The bordered pill a label is drawn with in the label editor. */
export function TaskChip({
  tone,
  title,
  className,
  children,
}: {
  /** `alarm` is for a fact that is WRONG rather than merely coloured. */
  tone?: 'alarm';
  title?: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-slot="task-chip"
      title={title}
      className={cn(
        'inline-flex min-w-0 shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-4',
        tone === 'alarm'
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-border bg-muted/50 text-muted-foreground',
        className,
      )}>
      {children}
    </span>
  );
}

/**
 * A label, which is a {@link TaskChip} whose mark is the label's own colour.
 *
 * The colour is DERIVED from the text (see `labelColor`) — the daemon stores
 * none — so the same label is the same colour on every card, in every project.
 */
export function TaskLabel({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  /** A trailing control, for the editor's remove button. */
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <TaskChip className={cn('text-foreground/80', className)}>
      <span
        className={cn('size-1.5 shrink-0 rounded-full', labelDotClass(label))}
        aria-hidden
      />
      <span className="truncate">{label}</span>
      {children}
    </TaskChip>
  );
}

/** The ✕ at the end of a label in the label editor: a 40px press on a phone, as wide as the ✕ and 6px either side. */
export function TaskLabelRemove({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-slot="task-label-remove"
      aria-label={`Remove label ${label}`}
      className={cn(
        'rounded-full p-0.5 opacity-70 hover:bg-accent hover:opacity-100',
        PHONE_TOUCH_REACH_TIGHT_CLASS,
      )}
      onClick={onRemove}>
      <X className="size-3" aria-hidden />
    </button>
  );
}

/**
 * One fact on a card's meta row: a glyph, a dot or a word, with no border, so
 * the row reads as text beside the title rather than as a row of pills.
 */
export function TaskMetaItem({
  tone,
  title,
  className,
  children,
}: {
  tone?: 'alarm';
  title?: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-slot="task-meta"
      title={title}
      className={cn(
        'inline-flex min-w-0 shrink-0 items-center gap-[4px] text-[11.5px] leading-none text-muted-foreground',
        tone === 'alarm' && 'text-destructive',
        className,
      )}>
      {children}
    </span>
  );
}

/** A label on a card's meta row: its colour dot, then its name. */
export function TaskMetaLabel({
  label,
  className,
}: {
  label: string;
  className?: string;
}): React.JSX.Element {
  return (
    <TaskMetaItem className={className}>
      <span
        aria-hidden
        className={cn('size-[6px] shrink-0 rounded-full', labelDotClass(label))}
      />
      <span className="min-w-0 truncate">{label}</span>
    </TaskMetaItem>
  );
}
