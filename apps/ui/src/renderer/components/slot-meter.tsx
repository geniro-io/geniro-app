import type { SlotCell } from './agent-slots';
import { cn } from './ui/utils';

export const SLOT_CELL_CLASS: Record<SlotCell, string> = {
  busy: 'bg-info',
  idle: 'bg-hint',
  free: 'bg-accent',
  over: 'bg-attention',
};

/** A row of cells, one per slot; decorative, since the figures beside it carry the numbers. */
export function SlotMeter({
  cells,
  className,
}: {
  cells: readonly SlotCell[];
  className?: string;
}): React.JSX.Element | null {
  return cells.length === 0 ? null : (
    <div
      aria-hidden="true"
      data-slot="slot-meter"
      className={cn('flex gap-[3px]', className)}>
      {cells.map((cell, index) => (
        <span
          key={index}
          data-cell={cell}
          className={cn(
            'h-[4px] min-w-0 flex-1 rounded-full',
            SLOT_CELL_CLASS[cell],
          )}
        />
      ))}
    </div>
  );
}
