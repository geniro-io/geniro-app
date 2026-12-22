import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { tabStops } from '../components/ui/focus-trap';
import { FoldChevron } from '../components/ui/fold-chevron';
import { swallowHeldKey } from '../components/ui/held-key';
import { Popover } from '../components/ui/popover';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { shelfChip } from './shelf-chip';
import {
  markShelfMirror,
  SHELF_MIRRORED_ATTR,
  SHELF_MORE_SLOT,
  type ShelfFit,
} from './shelf-fit';

/** A control that takes the reader elsewhere carries it: its press closes the list. */
const LEAVES_SELECTOR = '[data-shelf-leaves]';

/** A touch chip reaches 44px, so two lines of the list stand 20px apart there. */
const LIST_CLASS =
  'flex flex-col items-start gap-1.5 p-2 pointer-coarse:gap-y-[20px] pointer-coarse:py-[10px] [&>*]:max-w-full [&>[data-shelf-mirrored]]:hidden [&>[data-slot=chat-actions]]:border-l-0 [&>[data-slot=chat-actions]]:pl-0';

/**
 * "N more" and the list it opens: a second, live copy of the shelf's items with
 * the ones the row shows left out, so each hidden chip is pressed and opens its
 * panel there as it would in the row.
 */
export function ShelfOverflow({
  fit,
  children,
}: {
  fit: ShelfFit;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const byKeyboard = useRef(false);
  const close = useLatestCallback(() => setOpen(false), []);
  if (fit.hidden === 0) {
    if (open) {
      setOpen(false);
    }
    return null;
  }
  const label = `Show ${fit.hidden} more ${fit.hidden === 1 ? 'item' : 'items'} on the shelf`;
  return (
    <span data-slot={SHELF_MORE_SLOT} className="flex shrink-0 items-center">
      <button
        ref={trigger}
        type="button"
        data-slot="shelf-more-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={(event) => {
          byKeyboard.current = event.detail === 0;
          setOpen((current) => !current);
        }}
        className={cn(
          shelfChip({
            role: 'action',
            tone: fit.needsUser ? 'attention' : 'neutral',
          }),
          'shrink-0 cursor-pointer tabular-nums',
        )}>
        <FoldChevron open={open} />
        {fit.hidden} more
      </button>
      <Popover
        open={open}
        onClose={close}
        triggerRef={trigger}
        side="top"
        align="start"
        anchor="viewport"
        panelTabIndex={-1}
        label="More on the shelf"
        className="w-max max-w-[calc(100vw-2rem)]">
        <ShelfOverflowList
          shown={fit.shown}
          focusFirst={byKeyboard}
          onLeave={close}>
          {children}
        </ShelfOverflowList>
      </Popover>
    </span>
  );
}

function ShelfOverflowList({
  shown,
  focusFirst,
  onLeave,
  children,
}: {
  shown: ReadonlySet<string>;
  /** The list was opened from the keyboard, which goes on into it. */
  focusFirst: React.RefObject<boolean>;
  onLeave: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = list.current;
    if (node === null) {
      return undefined;
    }
    const apply = (): void => markShelfMirror(node, shown);
    apply();
    const mutations = new MutationObserver(apply);
    mutations.observe(node, { childList: true, subtree: true });
    return () => mutations.disconnect();
  }, [shown]);
  // Not a layout effect: the panel is not shown in the top layer before it.
  useEffect(() => {
    if (!focusFirst.current || list.current === null) {
      return undefined;
    }
    focusFirst.current = false;
    const first = tabStops(list.current).find(
      (stop) => stop.closest(`[${SHELF_MIRRORED_ATTR}]`) === null,
    );
    if (first === undefined) {
      return undefined;
    }
    first.focus({ preventScroll: true });
    return swallowHeldKey();
  }, [focusFirst]);
  return (
    <div
      ref={list}
      data-slot="shelf-overflow"
      className={LIST_CLASS}
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(LEAVES_SELECTOR) !== null
        ) {
          onLeave();
        }
      }}>
      {children}
    </div>
  );
}
