import type { Dispatch, SetStateAction } from 'react';

import type { ChatsSplit, PaneId, SplitState } from './chats-split';
import { columnsPaneOf, isPair, otherPane } from './chats-split';
import type { SplitRoom } from './split-room';
import type { CallMessageQueues } from './use-call-message-queues';
import type { WindowSends } from './use-window-sends';

/** One pane of the Chats page: what the page lends the chat drawn in it. */
export interface SplitPane {
  id: PaneId;
  split: ChatsSplit;
  state: SplitState;
  room: SplitRoom;
  /** What goes out of this window, held once for both panes. */
  sends: WindowSends;
  calls: CallMessageQueues;
  /** The chat list beside the panes, which the page's own pane draws. */
  list: {
    autoHidden: boolean;
    setAutoHidden: Dispatch<SetStateAction<boolean>>;
    pinned: boolean;
    setPinned: Dispatch<SetStateAction<boolean>>;
    /** The list is on show only while a name is typed in it. */
    renaming: boolean;
    setRenaming: (renaming: boolean) => void;
    width: number;
    setWidth: (width: number) => void;
  };
  /** The width of the page's columns together; 0 until it is measured. */
  width: number;
  /** That width is today's: false while the page is off screen, when which halves show is not known. */
  measured: boolean;
  /** The page's columns, as the page's own pane draws them. */
  setGrid: (grid: HTMLElement | null) => void;
  /** Where the second pane stands among them. */
  setHost: (place: HTMLElement | null) => void;
  /** Where the manager's own Details stand beside the pair. */
  detailsPlace: HTMLElement | null;
  setDetailsPlace: (place: HTMLElement | null) => void;
}

/** A pane's place on the page, read off the one state. */
export interface PaneView {
  /** The pane with the chat list: everything that is the whole page's is done here. */
  ownsList: boolean;
  /** Two halves are open. */
  pair: boolean;
  /** The other pane has the page, or the manager stands here. */
  parked: boolean;
  /** Keys go here. */
  focused: boolean;
  /** Its half waits for room. */
  hidden: boolean;
  /** Its half is the leftmost on screen, next to the chat list. */
  leftmost: boolean;
  /** Its thread's browser stands beside the chat. */
  ownsColumns: boolean;
  /** So do its Details, unless the manager's took their place. */
  ownsDetails: boolean;
  /** Where its half stands; null while the page holds one chat. */
  half: 'left' | 'right' | null;
}

const ALONE: PaneView = {
  ownsList: true,
  pair: false,
  parked: false,
  focused: true,
  hidden: false,
  leftmost: true,
  ownsColumns: true,
  ownsDetails: true,
  half: null,
};

/** The page is laid out by name: two halves, or the second pane alone on it. */
export const isSplitLayout = (state: SplitState): boolean =>
  isPair(state) || state.panes[0] === 'side';

export function halfOf(
  state: SplitState,
  pane: PaneId,
): 'left' | 'right' | null {
  return !isPair(state) || !state.panes.includes(pane)
    ? null
    : state.panes[0] === pane
      ? 'left'
      : 'right';
}

export function paneViewOf(
  pane: Pick<SplitPane, 'id' | 'state' | 'room'> | null,
  isHosted: boolean,
): PaneView {
  if (pane === null) {
    return { ...ALONE, ownsList: !isHosted };
  }
  const { id, state, room } = pane;
  const pair = isPair(state);
  const here = state.panes.includes(id) && state.manager !== id;
  const hidden = pair && !room.both && state.active !== id;
  const half = halfOf(state, id);
  return {
    ownsList: id === 'main',
    pair,
    parked: !state.panes.includes(id) || (pair && state.manager === id),
    focused: state.active === id && (here || !pair),
    hidden,
    leftmost: half !== 'right' || !room.both,
    ownsColumns: columnsPaneOf(state) === id,
    ownsDetails: columnsPaneOf(state) === id && !state.managerDetails,
    half,
  };
}

/** The pane that waits for room, or null. */
export const hiddenPaneOf = (
  state: SplitState,
  room: SplitRoom,
): PaneId | null =>
  isPair(state) && !room.both ? otherPane(state.active) : null;

/** Where things stand in the page's grid while it is laid out by name. */
export const PANE_PLACE = {
  list: { gridColumn: 'list', gridRow: '1 / -1' },
  left: { gridColumn: 'left', gridRow: 'halves' },
  right: { gridColumn: 'right', gridRow: 'halves' },
  /** The right half with what stands beside it. */
  beside: { gridColumn: 'right / -1', gridRow: '1 / -1' },
  strip: { gridColumn: 'left', gridRow: 'strip' },
  foot: { gridColumn: 'left / browser', gridRow: 'foot' },
  browser: { gridColumn: 'browser', gridRow: '1 / -1' },
  inspector: { gridColumn: 'inspector', gridRow: '1 / -1' },
} as const satisfies Record<string, React.CSSProperties>;

/** What the root of a half takes: its place and its name. */
export function halfPropsOf(
  pane: Pick<SplitPane, 'state'> | null,
  id: PaneId,
  title: string,
): React.ComponentPropsWithoutRef<'section'> & {
  'data-half'?: string;
  'data-half-active'?: '';
} {
  if (pane === null || !isSplitLayout(pane.state)) {
    return {};
  }
  const half = halfOf(pane.state, id);
  return half === null
    ? { style: PANE_PLACE.left }
    : {
        style: PANE_PLACE[half],
        'data-half': half,
        'data-half-active': pane.state.active === id ? '' : undefined,
        'aria-label': `${half === 'left' ? 'Left' : 'Right'} chat: ${title}`,
      };
}

/** The page's columns and rows by name. A half that waits for room has no track, and the one left takes both names. */
export function splitGridOf(
  state: SplitState,
  room: SplitRoom,
  list: { shown: boolean; width: number },
): React.CSSProperties {
  const halves =
    isPair(state) && room.both
      ? `[left] minmax(0,${room.left ?? state.share}fr) [right] minmax(0,${room.right ?? 1 - state.share}fr)`
      : '[left right] minmax(0,1fr)';
  return {
    gridTemplateColumns: `${list.shown ? `[list] ${list.width}px ` : ''}${halves} [browser] auto [inspector] auto`,
    gridTemplateRows: '[strip] auto [halves] minmax(0,1fr) [foot] auto',
    // The keyboard goes through the page as it is seen, whichever pane came first.
    ...({ readingFlow: 'grid-columns' } as React.CSSProperties),
  };
}
