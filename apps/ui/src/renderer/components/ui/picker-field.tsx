import type { LucideIcon } from 'lucide-react';
import * as React from 'react';

import { useNarrowViewport } from '../use-narrow-viewport';
import { BottomSheet } from './bottom-sheet';
import { trapTab } from './focus-trap';
import { Popover } from './popover';
import { FIELD_TRIGGER_CLASS } from './select';
import { cn } from './utils';

/** One row of a picker, at the menu item's height on a desktop and a tap target on a phone. */
export const PICKER_ROW_CLASS = 'h-menu-item max-sm:h-[44px]';

/** One option of a picker: an hour, a minute or a day. */
export const PICKER_CELL_CLASS = cn(
  'relative flex w-full shrink-0 cursor-pointer items-center justify-center rounded-lg text-[13px] tabular-nums text-foreground transition-colors duration-fast ease-standard is-hover:bg-accent/60 focus-outline-inset max-sm:text-[15px]',
  PICKER_ROW_CLASS,
);

/** The picked option: the primary fill, which a hover never takes from it. */
export const PICKER_SELECTED_CLASS =
  'bg-primary font-semibold text-primary-foreground is-hover:bg-primary';

/** Content a `<label>` never forwards a press from. */
const INTERACTIVE_SELECTOR =
  'a[href], button, input, select, textarea, [contenteditable="true"]';

/**
 * What every picker's panel is drawn in. Tab stays inside it, and a press on
 * a non-interactive part of it (an hour, a minute) is not forwarded to a
 * `<label>` the field sits in, which would otherwise click the label's first
 * control: the field's own trigger, or another field's.
 */
export function PickerSurface({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="picker-surface"
      onKeyDown={(event) => {
        trapTab(event.currentTarget, event);
      }}
      onClick={(event) => {
        const target =
          event.target instanceof Element
            ? event.target.closest(INTERACTIVE_SELECTOR)
            : null;
        if (target === null || !event.currentTarget.contains(target)) {
          event.preventDefault();
        }
      }}>
      {children}
    </div>
  );
}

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
  alert = false,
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
  /** The value needs attention (a day past due): it reads in the destructive tone. */
  alert?: boolean;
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
        className={cn(FIELD_TRIGGER_CLASS, 'w-auto shrink-0', className)}>
        <Icon aria-hidden="true" className="size-[14px] shrink-0 text-hint" />
        <span
          className={cn(
            'tabular-nums',
            placeholder && 'text-hint',
            alert && 'text-destructive',
          )}>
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
        <PickerSurface>{children}</PickerSurface>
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
      <PickerSurface>{children}</PickerSurface>
    </Popover>
  );
}
