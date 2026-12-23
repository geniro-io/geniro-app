import { HoverPopover } from '../components/hover-popover';
import { cn } from '../components/ui/utils';
import { SHELF_CHIP_WRAPPER_CLASS } from './shelf-chip';
import { useShelfCompact } from './shelf-fit';

/**
 * A chip that reads or acts at once on the wide shelf and, folded to a glyph,
 * opens a panel with what it holds instead: a glyph alone must not act unseen.
 * The `face` and `className` are those of the `wide` element, so the two are
 * one width and the shelf measures the same in either mode.
 */
export function ShelfFoldable({
  wide,
  face,
  slot,
  label,
  title = label,
  panelLabel,
  className,
  panelClassName,
  children,
}: {
  wide: React.ReactElement;
  face: React.ReactNode;
  slot: string;
  label: string;
  title?: string;
  panelLabel: string;
  className: string;
  panelClassName?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}): React.JSX.Element {
  const compact = useShelfCompact();
  if (!compact) {
    return wide;
  }
  return (
    <HoverPopover
      slot={slot}
      openOn="click"
      label={label}
      title={title}
      panelLabel={panelLabel}
      side="top"
      align="start"
      className={SHELF_CHIP_WRAPPER_CLASS}
      triggerClassName={cn(className, 'shrink-0')}
      panelClassName={cn('max-w-[calc(100vw-2rem)]', panelClassName)}
      trigger={face}>
      {children}
    </HoverPopover>
  );
}
