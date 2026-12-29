import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';

import { BottomSheet } from '../components/ui/bottom-sheet';
import { tabStops } from '../components/ui/focus-trap';
import { pointerWasLastInput } from '../components/ui/last-input';
import { Popover } from '../components/ui/popover';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';

/** A panel of the board's own controls: at its trigger on a Mac, a bottom sheet on a phone. */
export function BoardPanel({
  open,
  onClose,
  triggerRef,
  label,
  titled = true,
  done = true,
  align = 'end',
  className = 'w-[300px]',
  children,
}: {
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  label: string;
  /** False where the content has a heading of its own. */
  titled?: boolean;
  /** False where one pick closes the sheet, which then needs no Done. */
  done?: boolean;
  align?: 'start' | 'end';
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  return phone ? (
    <BottomSheet
      open={open}
      onClose={onClose}
      {...(titled ? { title: label, done } : { label })}>
      {children}
    </BottomSheet>
  ) : (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      anchor="viewport"
      side="bottom"
      align={align}
      focusInside
      label={label}
      className={className}>
      {children}
    </Popover>
  );
}

export const PANEL_ROW_CLASS =
  'flex min-h-menu-item w-full min-w-0 items-center gap-[9px] rounded-lg px-[9px] py-[4px] text-left text-[13px] font-normal text-foreground max-sm:min-h-[46px] max-sm:gap-[12px] max-sm:rounded-card max-sm:px-[12px] max-sm:text-[15px]';

const PRESS_CLASS =
  'cursor-pointer transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45';

/** The list of rows of a panel: the up and down arrows walk its controls. */
export function PanelRows({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="menu"
      aria-label={label}
      onKeyDown={(event) => {
        const step =
          event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (
          step === 0 ||
          event.defaultPrevented ||
          event.target instanceof HTMLInputElement
        ) {
          return;
        }
        const stops = tabStops(event.currentTarget);
        const at = stops.findIndex((stop) => stop === document.activeElement);
        event.preventDefault();
        stops[(at + step + stops.length) % stops.length]?.focus();
      }}
      className={cn('flex flex-col p-[4px] max-sm:p-0', className)}>
      {children}
    </div>
  );
}

export function PanelGroup({
  label,
  children,
}: {
  label?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-col [&+&]:mt-[4px] [&+&]:border-t [&+&]:border-border [&+&]:pt-[4px]">
      {label === undefined ? null : (
        <span className="px-[9px] pt-[6px] pb-[4px] text-[12px]/[16px] text-hint max-sm:px-[12px] max-sm:text-[13px]">
          {label}
        </span>
      )}
      {children}
    </div>
  );
}

export function PanelRowIcon({
  children,
}: {
  children: React.ReactNode;
}): React.ReactNode {
  return children === undefined ? null : (
    <span
      aria-hidden="true"
      className="flex size-[16px] shrink-0 items-center justify-center text-muted-foreground max-sm:size-[18px] [&>svg]:size-[15px] max-sm:[&>svg]:size-[17px]">
      {children}
    </span>
  );
}

export function PanelRow({
  icon,
  label,
  note,
  value,
  checked,
  opens = false,
  disabled,
  destructive = false,
  className,
  onPress,
  ...props
}: {
  icon?: React.ReactNode;
  label: string;
  note?: string;
  value?: string;
  checked?: boolean;
  /** It leads to a page of the same panel. */
  opens?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
  onPress: () => void;
  'data-panel-row'?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      disabled={disabled}
      onClick={onPress}
      className={cn(
        PANEL_ROW_CLASS,
        PRESS_CLASS,
        checked === true && 'bg-accent',
        destructive && 'text-destructive',
        className,
      )}
      {...props}>
      <PanelRowIcon>{icon}</PanelRowIcon>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="wrap-anywhere">{label}</span>
        {note === undefined ? null : (
          <span className="text-[12px]/[16px] text-hint max-sm:text-[13px]/[18px]">
            {note}
          </span>
        )}
      </span>
      {value === undefined ? null : (
        <span className="max-w-[55%] min-w-0 truncate text-muted-foreground">
          {value}
        </span>
      )}
      {opens ? (
        <ChevronRight className="size-[14px] shrink-0 text-hint" aria-hidden />
      ) : checked === true ? (
        <Check
          className="size-[14px] shrink-0 text-muted-foreground max-sm:size-[16px]"
          aria-hidden
        />
      ) : null}
    </button>
  );
}

/** A row that holds a control of its own (a switch) in place of a press. */
export function PanelControlRow({
  icon,
  label,
  htmlFor,
  children,
}: {
  icon?: React.ReactNode;
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={PANEL_ROW_CLASS}>
      <PanelRowIcon>{icon}</PanelRowIcon>
      <label
        htmlFor={htmlFor}
        className="min-w-0 flex-1 cursor-pointer [font:inherit]">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A page inside a panel: its name leads back to the page before it. */
export function PanelPage({
  title,
  count,
  onBack,
  children,
}: {
  title: string;
  /** How many choices the page holds, so that a list cut by its fold says so. */
  count?: number;
  onBack: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const back = useRef<HTMLButtonElement | null>(null);
  const page = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    // A page of one field takes the focus into the field itself, and a press
    // leaves the way back unringed.
    if (page.current?.contains(document.activeElement) !== true) {
      (pointerWasLastInput() ? page.current : back.current)?.focus({
        preventScroll: true,
      });
    }
  }, []);
  return (
    <div
      ref={page}
      tabIndex={-1}
      className="flex min-w-0 flex-col outline-none">
      <div className="border-b border-border p-[4px] max-sm:p-0 max-sm:pb-[4px]">
        <button
          ref={back}
          type="button"
          aria-label={`Back from ${title}`}
          onClick={onBack}
          className={cn(PANEL_ROW_CLASS, PRESS_CLASS, 'font-medium')}>
          <PanelRowIcon>
            <ChevronLeft />
          </PanelRowIcon>
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {count === undefined ? null : (
            <span className="shrink-0 font-normal text-hint tabular-nums">
              {count}
            </span>
          )}
        </button>
      </div>
      {children}
    </div>
  );
}
