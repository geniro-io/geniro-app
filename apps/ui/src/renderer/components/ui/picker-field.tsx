import type { LucideIcon } from 'lucide-react';
import * as React from 'react';

import { useNarrowViewport } from '../use-narrow-viewport';
import { BottomSheet } from './bottom-sheet';
import { FIELD_SURFACE } from './input';
import { Popover } from './popover';
import { cn } from './utils';

/** One row of a picker, at the menu item's height on a desktop and a tap target on a phone. */
export const PICKER_ROW_CLASS = 'h-menu-item max-sm:h-[44px]';

/** One option of a picker: an hour, a minute or a day. */
export const PICKER_CELL_CLASS = cn(
  'relative flex w-full shrink-0 cursor-pointer items-center justify-center rounded-lg text-[13px] tabular-nums text-foreground transition-colors duration-fast ease-standard is-hover:bg-accent focus-outline max-sm:text-[15px]',
  PICKER_ROW_CLASS,
);

export const PICKER_SELECTED_CLASS =
  'bg-accent font-medium text-accent-foreground';

/**
 * A field that opens a picker: the trigger in the field's look, and the picker
 * in a popover on a desktop or in a bottom sheet on a phone. `panel` draws the
 * picker; it receives `close`, which the picker calls once it has committed.
 */
export function PickerField({
  slot,
  id,
  label,
  icon,
  text,
  placeholder,
  disabled,
  className,
  panel,
}: {
  slot: string;
  id?: string;
  label: string;
  icon: LucideIcon;
  text: string;
  placeholder: boolean;
  disabled: boolean;
  className?: string;
  panel: (close: () => void) => React.ReactNode;
}): React.JSX.Element {
  const Icon = icon;
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const shown = open && !disabled;

  const close = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        data-slot={slot}
        data-menu-trigger
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          setOpen((current) => !current);
        }}
        className={cn(
          FIELD_SURFACE,
          'inline-flex h-field w-auto shrink-0 cursor-pointer items-center gap-[6px] rounded-lg px-[10px] is-hover:bg-accent aria-expanded:shadow-[inset_0_0_0_1.5px_var(--hint)] max-sm:h-[34px]',
          className,
        )}>
        <Icon aria-hidden="true" className="size-[14px] shrink-0 text-hint" />
        <span className={cn('tabular-nums', placeholder && 'text-hint')}>
          {text}
        </span>
      </button>
      <PickerPanel
        open={shown}
        label={label}
        triggerRef={triggerRef}
        onClose={close}>
        {panel(close)}
      </PickerPanel>
    </>
  );
}

function PickerPanel({
  open,
  label,
  triggerRef,
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  triggerRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  if (phone) {
    return (
      <BottomSheet open={open} onClose={onClose} title={label}>
        {children}
      </BottomSheet>
    );
  }
  return (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      anchor="viewport"
      side="bottom"
      align="start"
      label={label}>
      {children}
    </Popover>
  );
}
