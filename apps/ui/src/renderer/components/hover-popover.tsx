import { useEffect, useId, useRef, useState } from 'react';

import { BottomSheet } from './ui/bottom-sheet';
import { tabStops } from './ui/focus-trap';
import { swallowHeldKey } from './ui/held-key';
import { Popover, POPOVER_PANEL_SELECTOR } from './ui/popover';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';
import { useNarrowViewport } from './use-narrow-viewport';
import { type Point, pointOf, usePointerGrace } from './use-pointer-grace';

/**
 * How long a pointer must REST on the trigger before the panel opens.
 *
 * Opening is not always free — the context meter's readout is a control write
 * onto the live agent's stdin, measured at 1.2–3.3s — so a pointer that merely
 * crossed the trigger on its way somewhere else must not put that question to
 * anybody: five sweeps across the composer queued five of them, and the CLI
 * serialises them.
 *
 * Only the HOVER path waits. A press and a keyboard focus are both deliberate,
 * and open at once.
 */
const HOVER_OPEN_DELAY_MS = 250;

/**
 * Whether the most recent input was a key rather than a pointer press — the
 * rule `:focus-visible` follows, recorded here so a focus can be judged by the
 * input that caused it. A dialog focuses its first control on open and gives
 * focus back to its opener on close; neither is the user reaching for a panel.
 */
let lastInputWasKey = false;
if (typeof document !== 'undefined') {
  const pointer = (): void => {
    lastInputWasKey = false;
  };
  document.addEventListener(
    'keydown',
    () => {
      lastInputWasKey = true;
    },
    true,
  );
  document.addEventListener('pointerdown', pointer, true);
  document.addEventListener('mousedown', pointer, true);
}

/** The panels a press holds open now: while one stands, a hover or a key focus elsewhere opens none over it. */
const pinnedPanels = new Set<string>();

/** The panel a list's row holds open by hovering, and the row that waits for the pointer to leave its way there. */
interface OpenInList {
  id: string;
  covers: (point: Point) => boolean;
  close: () => void;
  waiting: { id: string; open: () => void } | null;
}

/** By list: with one row's panel open, the next row's takes its place at once. */
const openInLists = new Map<string, OpenInList>();

/** The panel of a hint that says a sentence or two: the look `HelpHint` and `ErrorLine` share. */
export const HINT_PANEL_CLASS =
  'w-max max-w-[300px] rounded-[9px] border-0 bg-accent px-[12px] py-[10px]';

/**
 * A small control that reveals a panel on hover, and PINS it on a press.
 *
 * The app's one implementation of that behaviour. It began as the context
 * meter's own — the pin/hover pair took two attempts to get right — and became
 * shared the moment a second readout wanted it (the chat header's sub-agent and
 * task counts, which say a number and hold the list behind it). A second copy
 * would be a second chance to get the same four timers wrong.
 *
 * What it owns: the open state, the two timers, and the rule that every path
 * out of "open" cancels both. What the CALLER owns: what the trigger looks
 * like, what the panel says, and where it opens — none of which this can know.
 */
export function HoverPopover({
  trigger,
  label,
  title,
  panelLabel,
  side = 'bottom',
  sideGap,
  align = 'end',
  list,
  pinned: heldPinned,
  onPinnedChange,
  slot,
  className,
  triggerClassName,
  panelClassName,
  onOpenChange,
  onPress,
  openOn = 'hover',
  contentScrolls,
  sheetTitle,
  children,
}: {
  /** What the trigger button draws — a ring, a glyph and a count, … */
  trigger: React.ReactNode;
  /**
   * The trigger's accessible name. It carries the whole reading where there is
   * one, so a screen-reader user gets it without opening anything.
   */
  label: string;
  /** The trigger's tooltip, for a trigger that draws no words of its own. */
  title?: string;
  /** Names the panel itself, for the same reason. */
  panelLabel: string;
  /**
   * Which way the panel opens. `Popover` does no collision detection — its
   * placement is two static ternaries — so a caller near an edge has to say.
   */
  side?: 'top' | 'bottom' | 'left';
  /** See `Popover`. */
  sideGap?: number;
  align?: 'start' | 'end';
  /**
   * The list this trigger is a row of: while one row's panel stands open by
   * hovering, another row opens its own in its place without a wait of its own,
   * unless the pointer only crosses it on the way to that panel.
   */
  list?: string;
  /** Whether a press holds the panel open, for a caller that opens it from elsewhere too; it hears every change. */
  pinned?: boolean;
  onPinnedChange?: (pinned: boolean) => void;
  /** `data-slot` for the wrapper, so a test can find this one by name. */
  slot?: string;
  className?: string;
  triggerClassName?: string;
  panelClassName?: string;
  /**
   * Told when the panel opens and closes — for a caller whose CONTENT depends
   * on it. The context meter fetches its breakdown on open and never polls,
   * which is only expressible if the open state reaches it.
   *
   * Must be stable (a `useLatestCallback`, or a setter): it is a dependency of the
   * effect that reports the change.
   */
  onOpenChange?: (open: boolean) => void;
  /**
   * What a PRESS does, for a trigger that is a control of its own — the task
   * panel's Folder row, whose press opens the folder picker while its hover
   * shows the whole path.
   *
   * Given, a press runs it and closes the panel instead of pinning it, so the
   * panel belongs to the hover and to keyboard focus alone. Absent, a press
   * pins, as it always has.
   */
  onPress?: () => void;
  /**
   * What opens the panel. `hover` (the default) is the hover-then-pin
   * behaviour described above; `click` opens it on a press ALONE — no hover
   * timer, no focus opening, no blur closing — and the panel then stays until
   * a second press, a press outside it, or Escape.
   *
   * `click` is for a trigger whose panel holds CONTROLS: the composer shelf's
   * chips, whose rows reveal a card or open a dialog. There the hover path
   * was not just noise but broken — pressing a row moves focus off the
   * trigger, and its blur closed a hover-opened panel between the row's
   * mousedown and its click, so the press landed on nothing. REPORTED as
   * "открываются по hoverу, а должны открываться только по клику … нажимаю на
   * одного из агентов, ничего не происходит".
   */
  openOn?: 'hover' | 'click';
  /** The panel's content holds the scroller; see `Popover`. */
  contentScrolls?: boolean;
  /** Given, a phone draws the panel of a `click` trigger as a sheet from the bottom edge under this title. */
  sheetTitle?: React.ReactNode;
  /**
   * The panel. A function is handed `close`, for a row whose action takes the
   * reader somewhere else — leaving a pinned panel standing over the card it
   * just revealed would hide the very thing it pointed at.
   */
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}): React.JSX.Element {
  const hoverOpens = openOn === 'hover';
  const phone = useNarrowViewport();
  const id = useId();
  const [ownPinned, setOwnPinned] = useState(false);
  const pinned = heldPinned ?? ownPinned;
  const setPinned = (next: boolean): void => {
    setOwnPinned(next);
    if (next !== pinned) {
      onPinnedChange?.(next);
    }
  };
  const [hovered, setHovered] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurClose = useRef<ReturnType<typeof setTimeout> | null>(null);
  const grace = usePointerGrace();
  const open = pinned || hovered;
  // Set by a dismissal, so the focus it hands back to the trigger does not reopen what it closed.
  const dismissed = useRef(false);
  // Every path OUT of the open state cancels the pending hover, including the
  // two that close an already-open panel: a timer left running fires after the
  // close and reopens the panel the user just dismissed.
  const cancelHoverOpen = useLatestCallback(() => {
    if (hoverTimer.current !== null) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  }, []);
  useEffect(() => cancelHoverOpen, [cancelHoverOpen]);
  useEffect(() => {
    if (!pinned) {
      return;
    }
    pinnedPanels.add(id);
    return () => {
      pinnedPanels.delete(id);
    };
  }, [pinned, id]);
  const inList = (): OpenInList | null =>
    list === undefined ? null : (openInLists.get(list) ?? null);
  const hoveredOnly = hovered && !pinned;
  useEffect(() => {
    if (list === undefined || !hoveredOnly) {
      return;
    }
    const entry: OpenInList = {
      id,
      covers: grace.covers,
      close: () => setHovered(false),
      waiting: null,
    };
    openInLists.set(list, entry);
    return () => {
      if (openInLists.get(list) === entry) {
        openInLists.delete(list);
      }
      // The pointer left the way to this panel over another row: that row's turn.
      entry.waiting?.open();
    };
  }, [list, id, hoveredOnly, grace.covers]);
  const otherPinned = (): boolean =>
    [...pinnedPanels].some((other) => other !== id);
  useEffect(
    () => () => {
      if (blurClose.current !== null) {
        clearTimeout(blurClose.current);
      }
    },
    [],
  );
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);
  const close = useLatestCallback(() => {
    dismissed.current = true;
    cancelHoverOpen();
    grace.stop();
    setPinned(false);
    setHovered(false);
  }, [cancelHoverOpen, grace.stop]);
  const content = typeof children === 'function' ? children(close) : children;
  return (
    <span
      data-slot={slot}
      data-open={open ? 'true' : undefined}
      className={cn('relative flex items-center', className)}
      // The pointer handlers belong to the WRAPPER, not to the trigger inside
      // it: the panel is a DOM child of this span (`Popover` renders in place
      // and positions itself `fixed`), so moving from the trigger onto the
      // panel stays inside this element's subtree, and only the 6px anchor gap
      // between them registers as a leave — which the close grace covers. Hung
      // off the button instead, every reading ended the moment the pointer left
      // a target smaller than the cursor.
      onMouseEnter={(event) => {
        if (!hoverOpens) {
          return;
        }
        grace.stop();
        // Already open on the hover term — re-arming would queue a second
        // timer per crossing between the trigger and the panel.
        if (hovered) {
          return;
        }
        cancelHoverOpen();
        const other = inList();
        if (other !== null && other.id !== id && !otherPinned()) {
          if (other.covers(pointOf(event))) {
            other.waiting = {
              id,
              open: () => {
                if (!otherPinned()) {
                  setHovered(true);
                }
              },
            };
          } else {
            other.close();
            setHovered(true);
          }
          return;
        }
        hoverTimer.current = setTimeout(() => {
          hoverTimer.current = null;
          if (!otherPinned()) {
            setHovered(true);
          }
        }, HOVER_OPEN_DELAY_MS);
      }}
      onMouseLeave={(event) => {
        if (!hoverOpens) {
          return;
        }
        cancelHoverOpen();
        const other = inList();
        if (other?.waiting?.id === id) {
          other.waiting = null;
        }
        grace.start(
          event.nativeEvent,
          event.currentTarget.querySelector(POPOVER_PANEL_SELECTOR),
          () => setHovered(false),
        );
      }}
      // A press inside a hover-opened panel pins it: the press moves focus off
      // the trigger, and its blur would otherwise unmount the row before the
      // click lands.
      onMouseDownCapture={(event) => {
        if (
          hoverOpens &&
          open &&
          event.target instanceof Element &&
          event.target.closest(POPOVER_PANEL_SELECTOR) !== null
        ) {
          setPinned(true);
        }
      }}
      // And so does focus moving into it, or a Tab off the trigger would unmount
      // the row that just took it.
      onFocusCapture={(event) => {
        if (
          hoverOpens &&
          open &&
          event.target.closest(POPOVER_PANEL_SELECTOR) !== null
        ) {
          setPinned(true);
        }
      }}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-label={label}
        title={title}
        className={cn(
          'flex cursor-pointer items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
          triggerClassName,
        )}
        onBlur={(event) => {
          dismissed.current = false;
          // A click-opened panel is not the focus's to close: pressing a row
          // inside it moves focus off this button, and closing here unmounted
          // the row before its click arrived.
          if (!hoverOpens) {
            return;
          }
          cancelHoverOpen();
          grace.stop();
          if (event.relatedTarget === null) {
            setHovered(false);
            return;
          }
          // Focus moving to another control: closed once it has landed, so the
          // panel's return of focus never takes back a Tab that is moving on.
          blurClose.current = setTimeout(() => {
            blurClose.current = null;
            setHovered(false);
          }, 0);
        }}
        // A press on an UNPINNED panel pins it; a press on a pinned one closes
        // it, clearing the hover term too.
        //
        // Both halves matter. A press that beats `HOVER_OPEN_DELAY_MS` arrives
        // with `hovered` still false, and one that follows a resting pointer
        // arrives with it true — so a toggle of `pinned` alone would close what
        // the user was reaching for in the second case. And on the way back
        // out, unpinning without clearing `hovered` leaves `pinned || hovered`
        // true, so the press the user reads as "close this" does nothing until
        // the pointer wanders off. A jsdom `.click()` neither hovers nor
        // focuses, which is why the first spec written here missed both.
        onClick={() => {
          const panel = lastInputWasKey
            ? triggerRef.current?.parentElement?.querySelector<HTMLElement>(
                POPOVER_PANEL_SELECTOR,
              )
            : null;
          if (list !== undefined && panel) {
            // A key focus has opened the panel already: Enter goes into it.
            setPinned(true);
            swallowHeldKey();
            tabStops(panel)[0]?.focus();
            return;
          }
          cancelHoverOpen();
          grace.stop();
          if (onPress !== undefined) {
            // The press is the trigger's own act, so the panel steps aside
            // rather than standing over whatever that act opens.
            setPinned(false);
            setHovered(false);
            onPress();
            return;
          }
          if (pinned) {
            setPinned(false);
            setHovered(false);
            return;
          }
          setPinned(true);
        }}
        // Focus is the keyboard's press, not its hover: it is already
        // deliberate, so it opens without the delay a pointer has to earn.
        // Only a focus that follows a KEY, though — see `lastInputWasKey`.
        onFocus={() => {
          if (blurClose.current !== null) {
            clearTimeout(blurClose.current);
            blurClose.current = null;
          }
          const returning = dismissed.current;
          dismissed.current = false;
          if (hoverOpens && !returning && lastInputWasKey && !otherPinned()) {
            setHovered(true);
          }
        }}>
        {trigger}
      </button>
      {phone && !hoverOpens && sheetTitle !== undefined ? (
        <BottomSheet open={open} onClose={close} title={sheetTitle}>
          {content}
        </BottomSheet>
      ) : (
        <Popover
          open={open}
          onClose={close}
          triggerRef={triggerRef}
          side={side}
          sideGap={sideGap}
          align={align}
          // Callers sit inside clipping ancestors — a scrolling thread list, the
          // composer inside the shell's `overflow-hidden` main — so an
          // ancestor-positioned panel is CUT. It was: the meter's readout is the
          // only place a sighted user gets the figures at all, and it rendered
          // with its first two thirds off-surface.
          anchor="viewport"
          panelTabIndex={-1}
          label={panelLabel}
          contentScrolls={contentScrolls}
          className={cn('px-2.5 py-2', panelClassName)}>
          {content}
        </Popover>
      )}
    </span>
  );
}
