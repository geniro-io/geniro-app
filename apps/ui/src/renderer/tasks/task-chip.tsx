import { cn } from '../components/ui/utils';
import { labelDotClass } from './task-labels';

function TaskChip({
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
    <TaskChip
      className={cn(
        'max-w-full gap-[6px] border-transparent bg-transparent px-0 text-[13px] text-foreground max-sm:text-[15px]',
        className,
      )}>
      <span
        className={cn('size-[7px] shrink-0 rounded-full', labelDotClass(label))}
        aria-hidden
      />
      <span className="truncate">{label}</span>
      {children}
    </TaskChip>
  );
}
