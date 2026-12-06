import { cn } from './ui/utils';

/**
 * The straight 3px bar that marks a row or a card as waiting on the user. Its
 * parent must be positioned: the bar sits at the parent's left edge with no
 * radius, so the accent never follows a rounded corner. A row insets it 13px
 * from the top and the bottom, a card 11px.
 */
const TONE_FILL = {
  attention: 'bg-attention',
  violet: 'bg-violet',
  destructive: 'bg-destructive',
} as const;

export function AttentionBar({
  inset = 'row',
  tone = 'attention',
  className,
}: {
  inset?: 'row' | 'card';
  tone?: keyof typeof TONE_FILL;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="attention-bar"
      className={cn(
        'pointer-events-none absolute left-0 w-[3px]',
        TONE_FILL[tone],
        inset === 'card'
          ? 'top-[11px] bottom-[11px]'
          : 'top-[13px] bottom-[13px]',
        className,
      )}
    />
  );
}
