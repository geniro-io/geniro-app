import { ChevronDown } from 'lucide-react';
import * as React from 'react';

import { Button } from './ui/button';
import { Menu, type MenuGroup } from './ui/menu';
import { cn } from './ui/utils';

/**
 * One primary action whose label names what it does, with a menu beside it
 * that picks what the button does next. Picking an item never runs it: it
 * changes the button, so the press that acts is always the visible label.
 * Without a `value` the items are further actions of their own, and picking one
 * runs it.
 */
export function SplitButton({
  children,
  groups,
  value,
  menuLabel,
  disabled = false,
  busy = false,
  held = false,
  menuDisabled = disabled,
  onClick,
  onSelect,
  onMenuOpen,
  variant = 'default',
  label,
  title,
  className,
  menuClassName,
}: {
  children: React.ReactNode;
  groups: MenuGroup[];
  /** The item the button currently runs — gets the checkmark. */
  value?: string;
  /** Names the menu trigger for assistive technology and tests. */
  menuLabel: string;
  disabled?: boolean;
  /** The labelled half is working on its press: it spins, keeping its width and its focus. */
  busy?: boolean;
  /** Unavailable for a moment: both halves are dimmed and take no press, yet keep their focus. */
  held?: boolean;
  menuDisabled?: boolean;
  onClick: () => void;
  onSelect: (value: string) => void;
  /** Called as the menu is about to open, for a caller that reads its items lazily. */
  onMenuOpen?: () => void;
  /** The primary ink, or the chips tone of a second action. */
  variant?: 'default' | 'secondary';
  /** The labelled half's accessible name, when its text is not enough. */
  label?: string;
  /** The labelled half's hover sentence. */
  title?: string;
  className?: string;
  menuClassName?: string;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuHeld = busy || menuDisabled;

  return (
    <span
      data-slot="split-button"
      className={cn('relative inline-flex max-w-full min-w-0', className)}>
      <Button
        type="button"
        size="sm"
        variant={variant}
        className="min-w-0 rounded-r-none pr-[10px]"
        busy={busy}
        disabled={disabled}
        aria-disabled={held || undefined}
        aria-label={label}
        title={title}
        onClick={held ? undefined : onClick}>
        <span className="truncate">{children}</span>
      </Button>
      <Button
        ref={triggerRef}
        type="button"
        size="sm"
        variant={variant}
        data-menu-trigger
        aria-label={menuLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          'relative w-[26px] rounded-l-none px-0 before:absolute before:top-[6px] before:bottom-[6px] before:left-0 before:w-px',
          variant === 'secondary'
            ? 'before:bg-foreground/8'
            : 'before:bg-primary-foreground/25',
          menuClassName,
        )}
        disabled={menuHeld}
        aria-disabled={held || undefined}
        onPointerDown={onMenuOpen}
        onFocus={onMenuOpen}
        onClick={() => {
          if (!held) {
            onMenuOpen?.();
            setOpen((current) => !current);
          }
        }}>
        <ChevronDown aria-hidden="true" className="size-[12px]" />
      </Button>
      <Menu
        open={open && !menuHeld}
        groups={groups}
        value={value}
        side="bottom"
        align="start"
        triggerRef={triggerRef}
        onSelect={(next) => {
          setOpen(false);
          onSelect(next);
        }}
        onClose={() => setOpen(false)}
      />
    </span>
  );
}
