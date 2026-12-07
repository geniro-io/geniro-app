import { MoreHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from './ui/button';
import { Menu, type MenuItem } from './ui/menu';
import { cn } from './ui/utils';

/**
 * The ⋯ menu of one row: the row's secondary actions, out of its line.
 *
 * A row holds at most one primary control beside its state; everything else
 * (sign out, remove) waits behind this trigger, so the line keeps one centre
 * and never grows a second button. Nothing renders for an empty list.
 */
export function RowActionsMenu({
  slot,
  label,
  items,
  onSelect,
  disabled = false,
  className,
}: {
  /** The trigger's accessible name and tooltip, naming the row it belongs to. */
  label: string;
  items: MenuItem[];
  onSelect: (value: string) => void;
  /** The trigger's data-slot. */
  slot?: string;
  disabled?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  if (items.length === 0) {
    return null;
  }
  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        data-slot={slot}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        className={cn(
          'shrink-0 rounded-control text-hint is-hover:text-muted-foreground [&_svg]:size-4',
          className,
        )}
        onClick={() => setOpen((next) => !next)}>
        <MoreHorizontal aria-hidden="true" />
      </Button>
      <Menu
        open={open}
        align="end"
        side="bottom"
        anchor="viewport"
        triggerRef={triggerRef}
        className="w-56 min-w-0"
        groups={[{ items }]}
        onSelect={(value) => {
          setOpen(false);
          onSelect(value);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
