import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import { ActionMenu } from '../components/action-menu';
import { Button } from '../components/ui/button';
import type { MenuItem } from '../components/ui/menu';
import { cn } from '../components/ui/utils';

/** A chip that holds a remove press at its end; on a phone both are 44px. */
export const CHIP_CLASS =
  'max-w-full pr-[3px] max-sm:h-touch max-sm:gap-[4px] max-sm:pr-0 max-sm:text-[15px]';

/** The "+ Add" chip of a chip list: a menu of what the list can still take; nothing once it holds everything. */
export function AddChipMenu({
  label,
  text = 'Add',
  items,
  onSelect,
}: {
  /** The button's accessible name, such as "Add an agent". */
  label: string;
  text?: string;
  items: MenuItem[];
  onSelect: (value: string) => void;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  if (items.length === 0) {
    return null;
  }
  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="sm"
        data-menu-trigger
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className="gap-[4px] rounded-control max-sm:h-touch max-sm:text-[15px]"
        onClick={() => setOpen((wasOpen) => !wasOpen)}>
        <Plus aria-hidden="true" className="size-[13px]" />
        {text}
      </Button>
      <ActionMenu
        open={open}
        title={label}
        align="start"
        triggerRef={triggerRef}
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

/** A small icon press inside a chip; its label is its accessible name. */
export function ChipIconButton({
  label,
  icon,
  disabled = false,
  onClick,
  className,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex size-[18px] shrink-0 items-center justify-center rounded-full max-sm:size-touch text-hint focus-outline is-hover:bg-accent/60 is-hover:text-foreground disabled:pointer-events-none disabled:opacity-40',
        className,
      )}>
      {icon}
    </button>
  );
}
