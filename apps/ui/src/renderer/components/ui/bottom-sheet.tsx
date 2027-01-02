import { Check } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';

import {
  aboveTabBarClass,
  heldTabBarStyle,
  TabBarScrim,
  useBottomTabBarShown,
  useHeldTabBar,
} from '../bottom-tab-bar';
import { useReportOverlayOpen } from '../browser-occlusion';
import { registerOverlayCloser } from '../overlay-closers';
import {
  BOTTOM_SHEET_BACK_OWNER,
  usePhoneBackEntry,
} from '../use-phone-back-entry';
import { KEYBOARD_MIN_PX } from '../use-soft-keyboard-open';
import { VISIBLE_VIEWPORT_BOX } from '../use-visible-viewport';
import { DialogTakesBackContext } from './dialog';
import { pushEscapeLayer } from './escape-layers';
import { trapTab } from './focus-trap';
import { useReturnFocus } from './return-focus';
import { Row, RowText } from './row';
import { showInTopLayer } from './top-layer';
import { useBackdropPress } from './use-backdrop-press';
import { PANEL_EXIT_MS, usePresence } from './use-presence';
import { useSheetDrag } from './use-sheet-drag';
import { cn } from './utils';

/**
 * The phone's sheet from the bottom edge: the block tone with its top corners
 * at the sheet radius, a 36×4 grip, an optional 13px title, then its content.
 * It rises over a scrim in the panel step and leaves a third faster; reduced
 * motion only fades it. Shown in the top layer, so nothing paints over it.
 *
 * Back, Escape, a press on the scrim, a swipe down and its Done (`done`) close
 * it, each once: it holds a browser history entry while open and every way out
 * pops that entry; a pick that closes it from its caller leaves the entry,
 * and the Back that later pops it goes on to the page under it.
 *
 * Modal for the keyboard too: it takes focus as it opens (unless a control
 * inside already took it), keeps Tab inside, and gives focus back once it has
 * gone. It is named by its title, else by `label`.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  label,
  done = false,
  onKeyDown,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  /** The sheet's name for assistive tech while it shows no title. */
  label?: string;
  /** A Done press in the title row, for a sheet whose picks leave it open. */
  done?: boolean;
  /** Hears every key pressed in the sheet, for a list its arrows move through. */
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element | null {
  const { mounted, leaving } = usePresence(open, PANEL_EXIT_MS);
  const tabBarShown = useBottomTabBarShown();
  const heldTabBar = useHeldTabBar();
  const close = usePhoneBackEntry(BOTTOM_SHEET_BACK_OWNER, open, onClose, {
    passWhenClosed: true,
  });
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  useReportOverlayOpen(open);
  // On unmount, not on close: React gives focus back to a field of the sheet
  // while it is still on screen, leaving.
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  useReturnFocus(mounted, undefined, () => rootRef.current);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const scrimRef = React.useRef<HTMLDivElement | null>(null);
  const scrimPress = useBackdropPress(panelRef, close);
  const titleId = React.useId();
  useSheetDrag({
    panel: panelRef,
    scrim: scrimRef,
    enabled: mounted && !leaving,
    onDismiss: close,
  });

  React.useEffect(() => {
    if (!open) {
      return;
    }
    return pushEscapeLayer({ close });
  }, [open, close]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    return registerOverlayCloser(() => onCloseRef.current());
  }, [open]);

  React.useEffect(() => {
    const panel = panelRef.current;
    if (open && panel !== null && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }
  }, [open]);

  if (!mounted) {
    return null;
  }

  return createPortal(
    <div
      ref={(node) => {
        rootRef.current = node;
        if (node !== null) {
          showInTopLayer(node);
        }
      }}
      popover="manual"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title === undefined ? undefined : titleId}
      aria-label={title === undefined ? label : undefined}
      data-slot="bottom-sheet"
      data-covers-browser=""
      data-visible-viewport={tabBarShown ? undefined : ''}
      data-state={leaving ? 'closed' : 'open'}
      style={heldTabBarStyle(heldTabBar)}
      className={cn(
        'app-no-drag fixed inset-0 z-50 m-0 flex h-dvh w-full items-end overflow-visible border-0 bg-transparent p-0 text-foreground',
        tabBarShown && ['max-sm:h-auto', aboveTabBarClass(heldTabBar)],
        !tabBarShown && VISIBLE_VIEWPORT_BOX,
      )}
      {...scrimPress}
      onKeyDown={(event) => {
        if (panelRef.current !== null) {
          trapTab(panelRef.current, event);
        }
        onKeyDown?.(event);
      }}>
      <div
        ref={scrimRef}
        aria-hidden="true"
        className={cn(
          'absolute inset-0 bg-overlay',
          leaving ? 'animate-fade-out' : 'animate-fade-in',
        )}
      />
      <TabBarScrim
        className={leaving ? 'animate-fade-out' : 'animate-fade-in'}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          'relative z-10 flex max-h-[85dvh] w-full flex-col rounded-t-sheet bg-card outline-none px-[8px] pt-[8px] pb-[max(22px,env(safe-area-inset-bottom))]',
          // Grows only by what the window gave the keyboard, so a tap resizes nothing.
          'max-sm:max-h-[min(100%,calc(85dvh+var(--keyboard-taken,0px)))]',
          leaving ? 'animate-sheet-out-down' : 'animate-sheet-in-up',
          (heldTabBar ?? 0) < KEYBOARD_MIN_PX && 'max-sm:pb-[22px]',
          className,
        )}
        onClick={(event) => event.stopPropagation()}>
        <span
          aria-hidden="true"
          data-slot="bottom-sheet-grip"
          className="mx-auto mb-[8px] h-[4px] w-[36px] shrink-0 rounded-[2px] bg-hint/50"
        />
        {title === undefined && !done ? null : (
          <Row
            gap={2}
            className={cn(
              'px-[12px] pt-[4px] pb-[8px]',
              done && 'pt-0 pr-[2px] pb-[2px]',
            )}>
            <RowText
              id={titleId}
              data-slot="bottom-sheet-title"
              className="flex-1 text-[13px] text-muted-foreground">
              {title}
            </RowText>
            {done ? (
              <button
                type="button"
                data-slot="bottom-sheet-done"
                className="h-touch shrink-0 rounded-control px-[10px] text-[15px] font-semibold text-foreground transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent"
                onClick={close}>
                Done
              </button>
            ) : null}
          </Row>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
          <DialogTakesBackContext.Provider value>
            {children}
          </DialogTakesBackContext.Provider>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** One choice of a {@link BottomSheet}'s list. */
export interface BottomSheetOption {
  value: string;
  label: string;
  /** A second line under the label, muted: `MenuItem.subLabel`. */
  subLabel?: string;
  /** Muted text at the row's right: a qualifier, a count, where the row works. */
  hint?: string;
  disabled?: boolean;
}

/**
 * The sheet's list of values: each at least 46px, radius 10, 15px; the chosen
 * one in the hover tone with a check at its right. A long label wraps, since a
 * touch screen has no tooltip to show its end. A hint stands before the
 * check in the muted ink, 13px, cut by an ellipsis at 45% of the row. A
 * disabled row dims its label only, never its hint or second line: they say why.
 */
export function BottomSheetOptions({
  options,
  value,
  onSelect,
}: {
  options: readonly BottomSheetOption[];
  value: string | null;
  onSelect: (value: string) => void;
}): React.JSX.Element {
  return (
    <div role="listbox" className="flex flex-col">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={selected}
            disabled={option.disabled}
            onClick={() => onSelect(option.value)}
            className={cn(
              'group/option flex min-h-[46px] w-full cursor-pointer items-center gap-[12px] rounded-card px-[12px] text-left text-[15px] text-foreground transition-colors duration-fast ease-standard focus-outline disabled:cursor-not-allowed',
              selected && 'bg-accent',
            )}>
            <span className="flex min-w-0 flex-1 flex-col py-[10px] break-words">
              <span className="group-disabled/option:opacity-45">
                {option.label}
              </span>
              {option.subLabel === undefined ? null : (
                <span
                  data-slot="bottom-sheet-option-sublabel"
                  className="text-[13px]/[18px] text-muted-foreground">
                  {option.subLabel}
                </span>
              )}
            </span>
            {option.hint === undefined ? null : (
              <span
                data-slot="bottom-sheet-option-hint"
                className="max-w-[45%] shrink-0 truncate text-[13px] text-muted-foreground">
                {option.hint}
              </span>
            )}
            {selected ? (
              <Check
                aria-hidden="true"
                className="size-[16px] shrink-0 text-muted-foreground"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
