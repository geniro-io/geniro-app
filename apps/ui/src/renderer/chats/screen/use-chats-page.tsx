import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { CHAT_LIST_WIDTH } from '../../../shared/contracts';
import { useSideColumnHidden } from '../../components/side-column';
import { useShortcuts } from '../../components/use-global-chord';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useReadNow } from '../../components/use-read-now';
import { useChosenBrowserWidth } from '../browser/browser-column';
import { BROWSER_PANE_OPEN_KEY } from '../browser/browser-pane-store';
import {
  columnsPaneOf,
  createChatsSplit,
  isPair,
  type PaneId,
} from '../chats-split';
import { AGENTS_PANEL_COLLAPSED_FLAG } from '../panel-flags';
import { halfOf, hiddenPaneOf, type SplitPane } from '../split-pane';
import { splitRoomOf } from '../split-room';
import {
  readStoredPair,
  readStoredShare,
  storePair,
  storeShare,
} from '../split-store';
import {
  onSharedFlags,
  readSharedFlag,
  readThreadFlag,
  shareThreadFlags,
  useWatchedThreadFlags,
  writeThreadFlag,
} from '../thread-ui-memory';
import {
  type CallMessageSend,
  useCallMessageQueues,
} from '../use-call-message-queues';
import { useOlderColumn } from '../use-older-column';
import { useSplitState } from '../use-split-state';
import { useWindowSends } from '../use-window-sends';
import type { ChatsScreenInput } from './chats-screen';

const COLUMN_FLAGS = [AGENTS_PANEL_COLLAPSED_FLAG, BROWSER_PANE_OPEN_KEY];

/** The half the cursor is in. */
const cursorHalf = (): string | undefined =>
  document.activeElement?.closest<HTMLElement>('[data-half]')?.dataset.half;

/** Puts the cursor in the message field of one half; where there is none, it leaves the other one's. Whether the field took it. */
function focusField(half: 'left' | 'right'): boolean {
  const field = document.querySelector<HTMLTextAreaElement>(
    `[data-half="${half}"] [data-slot="composer-card"] [data-slot="composer-field"]`,
  );
  if (field !== null) {
    field.focus();
    void window.geniro.takeKeyboard().catch(() => undefined);
  } else if (
    document.activeElement instanceof HTMLElement &&
    cursorHalf() !== half
  ) {
    document.activeElement.blur();
  }
  return field === null || document.activeElement === field;
}

/** The manager's chat is shown by the shell, a few frames after its half. */
const SHOWN_WITHIN_FRAMES = 20;

/** {@link focusField}, tried until the field is on show or another half is in use; the answer gives up. */
function focusFieldOnceShown(half: 'left' | 'right'): () => void {
  let frame = 0;
  const tryIn = (framesLeft: number): void => {
    if (
      document.querySelector(`[data-half="${half}"][data-half-active]`) !==
        null &&
      !focusField(half) &&
      framesLeft > 0
    ) {
      frame = requestAnimationFrame(() => tryIn(framesLeft - 1));
    }
  };
  tryIn(SHOWN_WITHIN_FRAMES);
  return () => cancelAnimationFrame(frame);
}

/** The Chats page on a Mac: its own pane with the list, and a second one while two chats are open. */
export function useChatsPage(props: ChatsScreenInput) {
  const {
    client,
    active = true,
    managerOpen = false,
    managerAsks = 0,
    onManagerOpenChange,
    onActiveRunChange,
    onTitleChange,
    onFolderChange,
    onSplitChange,
  } = props;
  const [split] = useState(() => createChatsSplit(readStoredShare()));
  const state = useSplitState(split);
  const pair = isPair(state);

  const sends = useWindowSends({ client, scope: null });
  const sendCall = useLatestCallback<CallMessageSend>(
    (target, ...message) =>
      (split.surfaceOf(target.runId) ?? split.page())?.sendCallMessage(
        target,
        ...message,
      ) ?? Promise.reject(new Error('The chats are not on screen yet.')),
    [split],
  );
  const calls = useCallMessageQueues(sendCall);

  const [autoHidden, setAutoHidden] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [listWidth, setListWidth] = useState(CHAT_LIST_WIDTH);
  const [listHiddenByUser] = useSideColumnHidden('chats');
  // A list brought back before the pair was opened asked for room beside one chat.
  const [pinnedIn, setPinnedIn] = useState(state.pairs);
  if (pinnedIn !== state.pairs) {
    setPinnedIn(state.pairs);
    setPinned(false);
  }

  const [grid, setGrid] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  /** The page's columns have the width they were last measured at: off screen they have none. */
  const [measured, setMeasured] = useState(true);
  const laidOut = pair || state.panes[0] === 'side';
  useLayoutEffect(() => {
    if (grid === null || !laidOut || typeof ResizeObserver === 'undefined') {
      setWidth(0);
      setMeasured(true);
      return;
    }
    const measure = (): void => {
      const { clientWidth } = grid;
      setMeasured(clientWidth > 0);
      if (clientWidth > 0) {
        setWidth(clientWidth);
      }
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid, laidOut, active]);

  const columnsRunId = state.runs[columnsPaneOf(state)];
  useWatchedThreadFlags(columnsRunId, COLUMN_FLAGS);
  const flagOf = (key: string): boolean | null =>
    columnsRunId === null ? null : readThreadFlag(columnsRunId, key);
  const sharedFolded = useSyncExternalStore(onSharedFlags, () =>
    readSharedFlag(AGENTS_PANEL_COLLAPSED_FLAG),
  );
  const ownFolded = useReadNow(() => flagOf(AGENTS_PANEL_COLLAPSED_FLAG));
  const details = (state.managerDetails ? sharedFolded : ownFolded) === false;
  const browser = useReadNow(() => flagOf(BROWSER_PANE_OPEN_KEY)) === true;
  const browserWidth = useChosenBrowserWidth();
  const room = useMemo(
    () =>
      splitRoomOf({
        width,
        listWidth,
        listHiddenByUser: listHiddenByUser && !renaming,
        listPinned: pinned || renaming,
        details,
        browser: browser ? browserWidth : null,
        share: state.share,
      }),
    [
      width,
      listWidth,
      listHiddenByUser,
      pinned,
      renaming,
      details,
      browser,
      browserWidth,
      state.share,
    ],
  );
  const older = useOlderColumn(details, browser);
  useEffect(() => {
    if (!pair || !room.closeOlderColumn || columnsRunId === null) {
      return;
    }
    if (older() === 'details') {
      writeThreadFlag(columnsRunId, AGENTS_PANEL_COLLAPSED_FLAG, true);
    } else {
      writeThreadFlag(columnsRunId, BROWSER_PANE_OPEN_KEY, false);
    }
  }, [pair, room.closeOlderColumn, columnsRunId, older]);

  const tellManager = useLatestCallback(
    (open: boolean): void => onManagerOpenChange?.(open),
    [],
  );
  const closeIfGone = useLatestCallback(
    async (runId: string): Promise<void> => {
      if ((await split.page()?.isGone(runId)) === true) {
        const shown = split.paneOf(runId) !== null;
        if (shown && !split.closeRun(runId)) {
          split.open({ kind: 'new' });
        }
      }
    },
    [split],
  );
  // Before anything is opened: what was open when the window went comes back first.
  const [stored] = useState(readStoredPair);
  useLayoutEffect(() => {
    split.onManager(tellManager);
    if (stored !== null) {
      split.restore(stored);
      for (const content of [stored.left, stored.right]) {
        if (content.kind === 'chat') {
          void closeIfGone(content.runId);
        }
      }
    }
    return () => shareThreadFlags(null);
  }, []);
  const shellSaidRef = useRef({ open: false, asks: managerAsks });
  useLayoutEffect(() => {
    const { open, asks } = shellSaidRef.current;
    if (open !== managerOpen || asks !== managerAsks) {
      shellSaidRef.current = { open: managerOpen, asks: managerAsks };
      split.syncManager(managerOpen, asks !== managerAsks);
    }
  }, [split, managerOpen, managerAsks]);

  useEffect(() => {
    const keep = (): void => {
      storePair(split.stored());
      storeShare(split.get().share);
    };
    keep();
    const offState = split.subscribe(keep);
    const offFlags = onSharedFlags((writer) => {
      split.noteColumns(writer);
      keep();
    });
    return () => {
      offState();
      offFlags();
    };
  }, [split]);

  const managerHidden =
    state.manager !== null && hiddenPaneOf(state, room) === state.manager;
  useEffect(() => {
    onSplitChange?.({ pair, managerHidden });
  }, [pair, managerHidden, onSplitChange]);
  // The second pane is not there to say that the manager took its place.
  const managerBeside = state.manager === 'side' && state.active === 'side';
  useEffect(() => {
    if (managerBeside) {
      onActiveRunChange?.(null);
      onTitleChange?.(null);
      onFolderChange?.(null);
    }
  }, [managerBeside, onActiveRunChange, onTitleChange, onFolderChange]);

  const activeHalf = halfOf(state, state.active);
  // After a dialog that closed in the same press gave the focus back.
  useEffect(
    () =>
      state.visits === 0 || activeHalf === null
        ? undefined
        : focusFieldOnceShown(activeHalf),
    [state.visits],
  );
  // A press that keeps the focus where it was must not leave the cursor in the half left behind.
  useEffect(() => {
    if (activeHalf === null) {
      return;
    }
    const timer = setTimeout(() => {
      const at = cursorHalf();
      if (at !== undefined && at !== activeHalf) {
        focusField(activeHalf);
      }
    });
    return () => clearTimeout(timer);
  }, [activeHalf]);
  const goTo = (half: 'left' | 'right'): void => {
    const pane = state.panes[half === 'left' ? 0 : 1];
    if (pane !== undefined) {
      split.goTo(pane);
    }
  };
  useShortcuts(
    {
      'left-chat': () => goTo('left'),
      'right-chat': () => goTo('right'),
      'focus-composer': () => {
        if (activeHalf === null || state.manager !== state.active) {
          return false;
        }
        focusField(activeHalf);
      },
    },
    active && pair,
  );
  // A press in a half, or Tab that lands in it, makes it the active one; the app moving the focus by itself does not.
  useEffect(() => {
    if (!pair) {
      return;
    }
    const paneAt = (target: EventTarget | null): PaneId | undefined => {
      const half =
        target instanceof Element
          ? target.closest<HTMLElement>('[data-half]')?.dataset.half
          : undefined;
      return half === undefined
        ? undefined
        : split.get().panes[half === 'left' ? 0 : 1];
    };
    const onPress = ({ target }: PointerEvent): void => {
      const pane = paneAt(target);
      if (pane !== undefined) {
        split.press(pane);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      split.keyPressed();
      if (event.key !== 'Tab' || event.ctrlKey || event.metaKey) {
        return;
      }
      setTimeout(() => {
        const pane = paneAt(document.activeElement);
        if (pane !== undefined) {
          split.focus(pane);
        }
      });
    };
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [pair, split]);

  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'contents';
    element.dataset.slot = 'second-pane';
    return element;
  });
  const setHost = useLatestCallback(
    (place: HTMLElement | null): void => place?.append(host),
    [host],
  );
  const [detailsPlace, setDetailsPlace] = useState<HTMLElement | null>(null);
  const shared = useMemo(
    () => ({
      split,
      state,
      room,
      width,
      measured,
      sends,
      calls,
      list: {
        autoHidden,
        setAutoHidden,
        pinned,
        setPinned,
        renaming,
        setRenaming,
        width: listWidth,
        setWidth: setListWidth,
      },
      setGrid,
      setHost,
      detailsPlace,
      setDetailsPlace,
    }),
    [
      split,
      state,
      room,
      width,
      measured,
      sends,
      calls,
      autoHidden,
      pinned,
      renaming,
      listWidth,
      setHost,
      detailsPlace,
    ],
  );
  const mainPane = useMemo(
    (): SplitPane => ({ id: 'main', ...shared }),
    [shared],
  );
  const sidePane = useMemo(
    (): SplitPane => ({ id: 'side', ...shared }),
    [shared],
  );

  const managerPressed = useLatestCallback(
    (open: boolean): void => {
      if (open) {
        split.open({ kind: 'manager' });
      } else if (split.get().manager === 'main') {
        split.leaveManager();
      } else if (split.get().manager === null) {
        onManagerOpenChange?.(false);
      }
    },
    [split],
  );
  const isActive = (pane: PaneId): boolean => state.active === pane;
  const main: ChatsScreenInput = {
    ...props,
    split: mainPane,
    managerOpen: laidOut ? state.manager === 'main' : managerOpen,
    onManagerOpenChange: managerPressed,
    onActiveRunChange: isActive('main') ? onActiveRunChange : undefined,
    onTitleChange: isActive('main') ? props.onTitleChange : undefined,
    onFolderChange: isActive('main') ? props.onFolderChange : undefined,
  };
  const side: ChatsScreenInput | null =
    !state.panes.includes('side') || state.manager === 'side'
      ? null
      : {
          ...props,
          split: sidePane,
          managerOpen: false,
          onManagerOpenChange: undefined,
          managerSlotRef: undefined,
          onActiveRunChange: isActive('side') ? onActiveRunChange : undefined,
          onTitleChange: isActive('side') ? props.onTitleChange : undefined,
          onFolderChange: isActive('side') ? props.onFolderChange : undefined,
          // Each of these is the page's own pane's to take.
          openRunId: null,
          openRunDraft: null,
          onRunOpened: undefined,
          onWaitingChange: undefined,
          firstLaunchAgent: null,
          command: null,
          phoneHomeSignal: 0,
          chatSearchSignal: 0,
          listRefreshSignal: 0,
        };
  return { main, side, host };
}
