import { cn } from './ui/utils';

/**
 * The straight 3px bar that marks a row or a card as waiting on the user. Its
 * parent must be positioned: the bar sits at the parent's left edge, inset 13px
 * from the top and the bottom, with no radius, so the accent never follows a
 * rounded corner.
 */
export function AttentionBar({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="attention-bar"
      className={cn(
        'pointer-events-none absolute bottom-[13px] left-0 top-[13px] w-[3px] bg-attention',
        className,
      )}
    />
  );
}
