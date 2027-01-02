import { useRef, useState } from 'react';

import { DEFAULT_HISTORY_PAGE_SIZE } from '../../../shared/contracts';
import type { ReadingPlace } from '../reading-anchor';
import {
  createTouchScrollGuard,
  createUpwardScrollIntent,
} from '../scroll-follow';
import type { LandingHold } from '../use-new-messages-line';
import type { ChatsShellPart } from './use-chats-shell';

/** Where the reader stands in the transcript: the refs the scrolling parts share. */
export function useReaderPlace({ shell }: { shell: ChatsShellPart }) {
  const { shown } = shell;

  /**
   * How many times a press wrote into the new-chat box: a fast action, or an
   * unsent message opened again. Not a statistic — it is what the caret effect
   * below keys on, since the interesting moment is "another press happened"
   * and two presses of the same action are two of them.
   */
  const [composerFocusRequests, setComposerFocusRequests] = useState(0);
  /** The new-chat textarea, so a pressed action can put the cursor back in it. */
  const composerFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  /**
   * Is the reader above the tail? The one piece of scroll position that is
   * STATE rather than a ref, because a control renders from it
   * ({@link JumpToLatest}).
   *
   * Written from the scroll listener, which fires at frame rate — so it is
   * written with the value itself and React bails out of the re-render whenever
   * it has not flipped. Only the transitions cost anything.
   */
  const [aboveTail, setAboveTail] = useState(false);
  const [awayFromSeq, setAwayFromSeq] = useState<number | null>(null);
  /**
   * Whether a turn's tool rows start folded (`Settings.collapseToolSteps`).
   *
   * Re-read whenever this tab becomes VISIBLE rather than once at mount, on the
   * same reasoning as the team library beside it: the switch lives on the
   * Settings screen while this one stays mounted, so a mount-only read would
   * leave the transcript folding by yesterday's answer until the app restarted.
   */
  const [collapseToolSteps, setCollapseToolSteps] = useState(false);
  /**
   * How many transcript items a page brings back (`Settings.historyPageSize`),
   * read when the tab becomes active like the switch above, so a size changed
   * in Settings applies to the next page fetched.
   */
  const [historyPageSize, setHistoryPageSize] = useState<number>(
    DEFAULT_HISTORY_PAGE_SIZE,
  );
  /**
   * Whether the transcript is currently glued to its tail.
   *
   * A ref, not state: it is read inside a `scroll` listener and a
   * `ResizeObserver` callback, both of which fire far more often than a render
   * should, and none of its readers need to re-render when it flips.
   */
  const followingRef = useRef(true);
  /** Whether this screen shows the open thread to the reader right now: shown and the page visible. */
  const shownRef = useRef(shown && document.visibilityState === 'visible');
  const settlingRef = useRef<ReadingPlace | null>(null);
  const leavePlaceRef = useRef<ReadingPlace | null>(null);
  /** The place read just before the half was taken off the page: a hidden transcript has none. */
  const hidingPlaceRef = useRef<ReadingPlace | null>(null);
  const settleRef = useRef<() => void>(() => {});
  /**
   * A landing on the New messages line that still owns the scroll position:
   * from the landing until the opening's rows have all been read and the line
   * stands where it landed, the reader's own touch, wheel, press or key, or a
   * jump. While it holds, the transcript does not follow its tail — a landing
   * that hit the bottom of a window whose newer rows are still arriving is not
   * a reader at the tail — and each change of the rows' height lands on the
   * line again.
   */
  /** The thread opened at the place the reader left it, until they move: rows that come in its opening still land on the line. */
  const openedAtKeptPlaceRef = useRef<string | null>(null);
  const landingHeldRef = useRef<LandingHold | null>(null);
  /** Whether the open thread's opening has read all its rows, so a landing may let go. */
  const landingSettledRef = useRef(false);
  /**
   * Whether a finger owns the scroll position — while it does, the tail is not
   * followed (see `createTouchScrollGuard`). Created once: its state is two
   * numbers read from listeners, and nothing re-renders on it.
   */
  const touchGuardRef = useRef(createTouchScrollGuard('onscrollend' in window));
  const upwardIntentRef = useRef(createUpwardScrollIntent());
  /**
   * `loadOlder`, or null when this thread has nothing older to load.
   *
   * A ref because the scroll listener is deliberately keyed on the run alone —
   * re-arming it per streamed token was measured churn — so it cannot close
   * over a value that changes as pages arrive.
   */
  const loadOlderRef = useRef<(() => Promise<boolean>) | null>(null);
  /** Previous `scrollTop`, so a scroll can be told to have moved UP. */
  const lastScrollTopRef = useRef(0);

  return {
    historyPageSize,
    followingRef,
    touchGuardRef,
    loadOlderRef,
    setCollapseToolSteps,
    setHistoryPageSize,
    transcriptEndRef,
    shownRef,
    settlingRef,
    openedAtKeptPlaceRef,
    landingHeldRef,
    lastScrollTopRef,
    setAboveTail,
    upwardIntentRef,
    landingSettledRef,
    settleRef,
    collapseToolSteps,
    setComposerFocusRequests,
    composerFocusRequests,
    composerFieldRef,
    setAwayFromSeq,
    aboveTail,
    awayFromSeq,
    leavePlaceRef,
    hidingPlaceRef,
  };
}

export type ReaderPlacePart = ReturnType<typeof useReaderPlace>;
