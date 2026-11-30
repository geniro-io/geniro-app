import { cn } from '../components/ui/utils';

/**
 * A line of transcript chrome set in the middle of the reading column: a date,
 * a compaction, a model change, a load control. Every divider shares this one
 * style — a hairline on each side and the words centred between them.
 */
export function TranscriptDivider({
  children,
  className,
  ...props
}: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="transcript-divider"
      {...props}
      className={cn(
        'flex min-w-0 items-center gap-[10px] whitespace-nowrap text-[11.5px] text-hint',
        className,
      )}>
      <span aria-hidden className="h-px min-w-0 flex-1 bg-border" />
      {children}
      <span aria-hidden className="h-px min-w-0 flex-1 bg-border" />
    </div>
  );
}
