import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Menu, type MenuItem } from '../components/ui/menu';
import { cn } from '../components/ui/utils';

/** The "+ Add" chip of a chip list: a menu of what the list can still take. */
export function AddChipMenu({
  id,
  label,
  items,
  onSelect,
}: {
  id?: string;
  /** The button's accessible name, such as "Add a responsible member". */
  label: string;
  items: MenuItem[];
  onSelect: (value: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        id={id}
        type="button"
        variant="ghost"
        size="sm"
        data-menu-trigger
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className="gap-[4px] rounded-control"
        onClick={() => setOpen((wasOpen) => !wasOpen)}>
        <Plus aria-hidden="true" className="size-[13px]" />
        Add
      </Button>
      <Menu
        open={open}
        side="bottom"
        align="start"
        anchor="viewport"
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
        'inline-flex size-[18px] shrink-0 items-center justify-center rounded-full text-hint focus-outline is-hover:bg-accent/60 is-hover:text-foreground disabled:pointer-events-none disabled:opacity-40',
        className,
      )}>
      {icon}
    </button>
  );
}
