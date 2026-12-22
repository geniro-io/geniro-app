import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { Popover } from '../components/ui/popover';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { shelfChip } from './shelf-chip';
import { markShelfMirror, SHELF_MORE_SLOT, type ShelfFit } from './shelf-fit';

/** A control that takes the reader elsewhere carries it: its press closes the list. */
const LEAVES_SELECTOR = '[data-shelf-leaves]';

/** A touch chip reaches 44px, so two lines of the list stand 20px apart there. */
const LIST_CLASS =
  'flex flex-col items-start gap-1.5 p-2 pointer-coarse:gap-y-[20px] pointer-coarse:py-[10px] [&>*]:max-w-full [&>[data-shelf-mirrored]]:hidden [&>[data-slot=chat-actions]]:border-l-0 [&>[data-slot=chat-actions]]:pl-0';

const InShelfList = createContext(false);

/** What a counter says only in the overflow list, where no neighbour explains its figure. */
export function ShelfListOnly({
  children,
}: {
  children: React.ReactNode;
}): React.ReactNode {
  return useContext(InShelfList) ? children : null;
}

/**
 * "N more" and the list it opens: a second, live copy of the shelf's items with
 * the ones the row shows left out, so each hidden chip is pressed and opens its
 * panel there as it would in the row. Once the row has taken every chip back,
 * the list stays only for a panel open in it, and the control stays unseen as
 * its anchor.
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
  const close = useLatestCallback(() => setOpen(false), []);
  const anchorOnly = fit.hidden === 0;
  if (anchorOnly && !open) {
    return null;
  }
  const label = anchorOnly
    ? undefined
    : `Show ${fit.hidden} more ${fit.hidden === 1 ? 'item' : 'items'} on the shelf`;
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
        inert={anchorOnly}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          shelfChip({
            role: 'action',
            tone: fit.needsUser ? 'attention' : 'neutral',
          }),
          'shrink-0 cursor-pointer tabular-nums',
          anchorOnly && 'invisible',
        )}>
        <FoldChevron open={open} />
        {anchorOnly ? null : `${fit.hidden} more`}
      </button>
      <Popover
        open={open}
        onClose={close}
        triggerRef={trigger}
        side="top"
        align="start"
        anchor="viewport"
        focusInside
        panelTabIndex={-1}
        label="More on the shelf"
        className="w-max max-w-[calc(100vw-2rem)]">
        <ShelfOverflowList shown={fit.shown} onClose={close}>
          {children}
        </ShelfOverflowList>
      </Popover>
    </span>
  );
}

function ShelfOverflowList({
  shown,
  onClose,
  children,
}: {
  shown: ReadonlySet<string>;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = list.current;
    if (node === null) {
      return undefined;
    }
    const apply = (): void => {
      if (markShelfMirror(node, shown) === 0) {
        onClose();
      }
    };
    apply();
    const mutations = new MutationObserver(apply);
    mutations.observe(node, { childList: true, subtree: true });
    return () => mutations.disconnect();
  }, [shown, onClose]);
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
          onClose();
        }
      }}>
      <InShelfList.Provider value={true}>{children}</InShelfList.Provider>
    </div>
  );
}
