import { MoreHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';

import { ActionMenu } from './action-menu';
import { Button } from './ui/button';
import type { MenuItem } from './ui/menu';
import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';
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
  wrapLabel,
  items,
  note,
  onSelect,
  held = false,
  onHeldClose,
  disabled = false,
  variant = 'ghost',
  className,
  menuClassName = 'w-56',
}: {
  /** The trigger's accessible name and tooltip, naming the row it belongs to. */
  label: string;
  /** Shows the whole label over a phone's menu, where it would be cut. */
  wrapLabel?: boolean;
  items: MenuItem[];
  /** A quiet line over the items: a fact about the row that needs no place on it. */
  note?: string;
  /** With the trigger, for a pick whose result takes it off the row. */
  onSelect: (value: string, trigger: HTMLButtonElement | null) => void;
  /** Keeps the menu open after a pick while the screen reads what the pick needs. */
  held?: boolean;
  /** A held menu was dismissed: the pick is taken back. */
  onHeldClose?: () => void;
  /** The trigger's data-slot. */
  slot?: string;
  disabled?: boolean;
  /** `secondary` draws the trigger as a filled tile, for a row of filled buttons. */
  variant?: 'ghost' | 'secondary';
  className?: string;
  /** The open menu's width, for a list whose words need more than the usual. */
  menuClassName?: string;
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
        variant={variant}
        size="icon"
        data-slot={slot ?? 'button'}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open || held}
        title={label}
        className={cn(
          'shrink-0 rounded-control [&_svg]:size-4',
          variant === 'ghost'
            ? cn(
                'text-hint is-hover:text-muted-foreground',
                PHONE_TOUCH_REACH_TALL_CLASS,
              )
            : 'text-foreground',
          className,
        )}
        onClick={() => {
          if (held) {
            onHeldClose?.();
          } else {
            setOpen((next) => !next);
          }
        }}>
        <MoreHorizontal aria-hidden="true" />
      </Button>
      <ActionMenu
        open={open || held}
        title={label}
        wrapTitle={wrapLabel}
        triggerRef={triggerRef}
        className={cn('min-w-0', menuClassName)}
        groups={[{ items, note }]}
        onSelect={(value) => {
          setOpen(false);
          onSelect(value, triggerRef.current);
        }}
        onClose={() => {
          setOpen(false);
          if (held) {
            onHeldClose?.();
          }
        }}
      />
    </>
  );
}
