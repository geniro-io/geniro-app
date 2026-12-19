import { cva, type VariantProps } from 'class-variance-authority';

import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';

const dividerVariants = cva(
  'flex min-w-0 items-center gap-[10px] whitespace-nowrap text-[11.5px] leading-normal',
  {
    variants: { tone: { neutral: 'text-hint', info: 'text-foreground' } },
    defaultVariants: { tone: 'neutral' },
  },
);

const hairlineVariants = cva('h-px min-w-0 flex-1', {
  variants: { tone: { neutral: 'bg-border', info: 'bg-info/40' } },
  defaultVariants: { tone: 'neutral' },
});

/**
 * A line of transcript chrome set in the middle of the reading column: a date,
 * a compaction, a model change, a load control, where new messages start. Every
 * divider shares this one style — a hairline on each side and the words centred
 * between them; `info` marks what is new by setting the words in a sky pill.
 */
export function TranscriptDivider({
  children,
  className,
  tone,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof dividerVariants>): React.JSX.Element {
  return (
    <div
      data-slot="transcript-divider"
      {...props}
      className={cn(dividerVariants({ tone }), className)}>
      <span aria-hidden className={hairlineVariants({ tone })} />
      {tone === 'info' ? (
        <Tag
          variant="type"
          hue="sky"
          className="rounded-full pr-[9px] pl-[7px]">
          {children}
        </Tag>
      ) : (
        children
      )}
      <span aria-hidden className={hairlineVariants({ tone })} />
    </div>
  );
}
