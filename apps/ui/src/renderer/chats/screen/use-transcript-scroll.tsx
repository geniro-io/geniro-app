import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { cssZoomOf } from '../../components/ui/css-zoom';
import { focusOnNothing } from '../../components/ui/return-focus';
import { useLatestCallback } from '../../components/use-latest-callback';
import { followTail, setScrollTop } from '../../scroll-to-bottom';
import { withCleanup } from '../../with-cleanup';
import { isChatApprovalMode } from '../composer-values';
import { skipOffscreenRows } from '../offscreen-rows';
import { awaitsOlderRows, holdReadingPlace } from '../reading-anchor';
import {
  applyFrameGesture,
  FRAME_GESTURE_EVENT,
  frameGestureOf,
  isScrolledToBottom,
  nextFollowState,
  shouldLoadNewer,
  shouldLoadOlder,
  TOUCH_SETTLE_MS,
} from '../scroll-follow';
import type { SteadyReader } from '../steady-transcript';
import { type TranscriptEntry, transcriptEntryKey } from '../transcript-groups';
import {
  NEW_MESSAGES_MARGIN_PX,
  newMessagesLineOffset,
} from '../use-new-messages-line';
import { JUMP_MARK_MS } from '../use-transcript-jump';
import type { ChatsScreen } from './chats-screen';
import { FOLDER_PROJECT, NEW_CHAT_DRAFT } from './chats-shared';
import type { AgentFactsPart } from './use-agent-facts';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerRecipientPart } from './use-composer-recipient';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { RunGroupsPart } from './use-run-groups';

/**
 * How often the archive sweep re-checks, once a window is set.
 *
 * Six hours rather than daily: the app is routinely left running for days, and
 * a 24-hour timer means a retention window is enforced at whatever time of day
 * the app last started — so a chat can sit a day past the window purely
 * because of when somebody launched it. Rather than hourly, because nothing
 * about this is urgent and each tick is a request plus, on the tick that
 * matters, a real teardown per row.
 */
const ARCHIVE_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * How many pages ONE press of `Load earlier messages` may walk back while the
 * transcript does not grow upward — see `pageOlderUntilVisible`.
 *
 * Bounded because a press is a person waiting: five pages is `HISTORY_PAGE`
 * five times over, which on the run this was measured against reaches the seed
 * message from anywhere in the conversation, while a conversation whose every
 * page folds away entirely is one where paging further answers nothing either.
 */
const OLDER_PAGES_PER_PRESS = 5;

/** The identity of the top entry on screen, or null when there is none. */
function topEntryKey(entries: readonly TranscriptEntry[]): string | null {
  const first = entries[0];
  return first === undefined ? null : transcriptEntryKey(first);
}

/** Following the tail, paging in history and revealing a row. */
export function useTranscriptScroll({
  screen,
  shell,
  composerDrafts,
  choices,
  place,
  openRun,
  recipient,
  runGroups,
  agentFacts,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  openRun: OpenRunPart;
  recipient: ComposerRecipientPart;
  runGroups: RunGroupsPart;
  agentFacts: AgentFactsPart;
}) {
  const { client } = screen;
  const { chatApi, isHosted, readsGroups, pane } = shell;
  const { composerMemory } = composerDrafts;
  const {
    startPicksRead,
    setSettingsRead,
    setFolder,
    setComposerProject,
    setRecentFolders,
    setConfigProfiles,
    setFastActions,
    setRunConfigs,
    setRunConfigsLoaded,
    setTarget,
    setApprovalMode,
    setAutoCompactPercent,
    setCliDetections,
  } = choices;
  const {
    transcriptEndRef,
    shownRef,
    settlingRef,
    followingRef,
    touchGuardRef,
    loadOlderRef,
    openedAtKeptPlaceRef,
    landingHeldRef,
    lastScrollTopRef,
    setAboveTail,
    upwardIntentRef,
    landingSettledRef,
    settleRef,
  } = place;
  const {
    refreshRuns,
    addItem,
    activateRun,
    pendingScrollRef,
    items,
    liveText,
    activeRunId,
    liveStore,
    loadNewerRef,
  } = openRun;
  const { rememberedRef, defaultDueRef, pickedHereRef } = recipient;
  const { refreshGroups } = runGroups;
  const { folderPicksRef } = agentFacts;

  /**
   * Delete the chats that have outstayed the archive retention the user set.
   *
   * HERE rather than in the daemon's own boot, and the reason is where the
   * policy lives: the window is a key in `settings.json`, which the daemon
   * never opens — so a sweep it started for itself would need the setting
   * mirrored into a second store, and the two would disagree the first time
   * somebody changed it. The daemon owns the destructive half and nothing else;
   * this decides whether it happens at all. A user who has not set a window is
   * simply a client that never calls the route.
   *
   * The setting is re-read on every tick rather than captured: this screen
   * stays mounted for the life of the app, so a window switched off at noon
   * must not go on sweeping until the next launch.
   *
   * The list is refreshed only when something was ACTUALLY deleted, because a
   * teardown announces nothing — the sidebar would otherwise keep offering rows
   * whose runs are gone until the next listing for some other reason. In the
   * steady state the answer is zero and this costs one request a day.
   */
  useEffect(() => {
    if (!chatApi || !pane.ownsList) {
      return;
    }
    let cancelled = false;
    const sweep = async (): Promise<void> => {
      const settings = await window.geniro.getSettings();
      const olderThanDays = settings.archiveRetentionDays;
      // A NUMBER is what arms the delete, so anything else — the `null` a user
      // who keeps their archive stores, and the `undefined` a settings.json
      // written before this key existed reads back as — leaves it disarmed.
      // Testing `!== null` alone would have handed the route an `undefined`
      // window, which is the one mistake this whole feature cannot afford.
      if (cancelled || typeof olderThanDays !== 'number') {
        return;
      }
      const { deleted } = await chatApi.sweepArchivedChats({
        sweepArchivedDto: { olderThanDays },
      });
      if (!cancelled && deleted > 0) {
        refreshRuns();
      }
    };
    // Swallowed rather than surfaced: this is housekeeping nobody asked for
    // right now, and an error strip about it would interrupt whatever the user
    // opened the app to do. A failed sweep costs nothing — the next tick
    // retries, and the rows it did not take are still in the archive.
    const run = (): void => {
      void sweep().catch(() => undefined);
    };
    run();
    const timer = setInterval(run, ARCHIVE_SWEEP_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [chatApi, refreshRuns, pane.ownsList]);

  useEffect(() => {
    const takePicks = startPicksRead();
    const folderPicksAtStart = folderPicksRef.current.started;
    const read = window.geniro.getSettings();
    const reveal = (): void => setSettingsRead(true);
    void read.then(reveal, reveal);
    void read.then((s) => {
      // The second half joins a new chat already set up.
      const startsNewChat = pane.ownsList || isHosted;
      if (
        startsNewChat &&
        folderPicksRef.current.started === folderPicksAtStart
      ) {
        setFolder(s.projectFolder);
        const kept = composerMemory.project();
        if (kept !== null && kept.folder !== s.projectFolder) {
          setComposerProject(FOLDER_PROJECT);
        }
      }
      if (folderPicksRef.current.started === folderPicksAtStart) {
        setRecentFolders(s.recentFolders ?? []);
      }
      takePicks(s);
      setConfigProfiles(s.configProfiles ?? []);
      setFastActions(s.fastActions ?? []);
      setRunConfigs(s.runConfigs ?? []);
      setRunConfigsLoaded(true);
      if (!startsNewChat) {
        return;
      }
      if (s.lastChatTarget) {
        rememberedRef.current = s.lastChatTarget;
      }
      // A draft that came back keeps who it was written for.
      const picked = composerMemory.drafts.has(NEW_CHAT_DRAFT)
        ? composerMemory.picked()
        : null;
      if (picked !== null) {
        defaultDueRef.current = false;
      }
      const start = picked ?? s.lastChatTarget;
      if (start && !pickedHereRef.current.has('target')) {
        setTarget(start);
      }
      // settings.json is a file the user can edit, and the mode vocabulary
      // lives in the daemon — so the stored string is checked against the
      // generated enum rather than trusted into a run's approval setting.
      if (
        isChatApprovalMode(s.lastApprovalMode) &&
        !pickedHereRef.current.has('approval')
      ) {
        setApprovalMode(s.lastApprovalMode);
      }
      if (!pickedHereRef.current.has('autoCompact')) {
        setAutoCompactPercent(s.lastAutoCompactPercent ?? null);
      }
    });
    // Which CLIs are actually on this machine. The picker used to offer every
    // known kind unconditionally, so an agent that is not installed — or whose
    // binary is too old to be driven — looked exactly like a working one and
    // failed only AFTER a run had been created, as "exited with code 1".
    if (!isHosted) {
      void window.geniro.detectClis().then(setCliDetections);
    }
    if (readsGroups) {
      refreshGroups();
    }
  }, [
    client,
    chatApi,
    addItem,
    activateRun,
    refreshRuns,
    refreshGroups,
    readsGroups,
    isHosted,
    composerMemory,
    startPicksRead,
  ]);

  useLayoutEffect(() => {
    // Follow the tail only when the user is already AT it. Scrolling them back
    // down while they are reading something further up is the whole complaint;
    // suppression is silent by design — no "jump to latest" affordance.
    //
    // No extra ref: the sentinel is a direct child of the `overflow-y-auto`
    // container, so its parent IS the scroll box.
    const scroller = transcriptEndRef.current?.parentElement;
    // A freshly opened run is landed by the effect beside `transcriptEntries`.
    if (!scroller || pendingScrollRef.current) {
      return;
    }
    if (
      !shownRef.current ||
      settlingRef.current !== null ||
      !followingRef.current ||
      touchGuardRef.current.active(Date.now())
    ) {
      return;
    }
    followTail(scroller);
  }, [items, liveText]);

  useEffect(() => {
    const scroller = transcriptEndRef.current?.parentElement;
    return scroller
      ? skipOffscreenRows(scroller, () =>
          // The first scroll away from the tail comes before the follow lets go.
          followingRef.current && isScrolledToBottom(scroller)
            ? null
            : holdReadingPlace(scroller, undefined, () =>
                touchGuardRef.current.active(Date.now()),
              ),
        )
      : undefined;
  }, [activeRunId]);

  const [steadyReader] = useState((): SteadyReader => ({
    scroller: () => transcriptEndRef.current?.parentElement ?? null,
    heldElsewhere: () =>
      followingRef.current ||
      settlingRef.current !== null ||
      landingHeldRef.current !== null,
    gestureOwnsScroll: () => touchGuardRef.current.active(Date.now()),
  }));

  // A live row grows with every delta while the screen redraws only when the
  // stream's shape changes, so the tail is followed off the live plane itself.
  useEffect(() => {
    let frame: number | null = null;
    const off = liveStore.subscribe(() => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        const scroller = transcriptEndRef.current?.parentElement;
        if (
          !scroller ||
          pendingScrollRef.current ||
          !shownRef.current ||
          settlingRef.current !== null ||
          !followingRef.current ||
          touchGuardRef.current.active(Date.now())
        ) {
          return;
        }
        followTail(scroller);
      });
    });
    return () => {
      off();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [liveStore]);

  /**
   * Fetch the page before the oldest item on screen, and hold the reader's
   * place while it lands. Three callers: the scroll listener, the notice's own
   * button, and the fill effect below `transcriptEntries` — the last two exist
   * because a transcript that does not overflow its pane can never be scrolled.
   *
   * Hold the reader's place. Prepending a page inserts rows ABOVE the viewport,
   * which pushes everything they were reading down by exactly the height that
   * arrived — so the scroll offset is moved by the same amount, and nothing
   * appears to move at all.
   *
   * Over SEVERAL FRAMES, and that is the whole of a reported defect. The promise
   * resolves when the state is set, not when React has committed the rows and
   * the browser has laid them out — so a single correction here reads a
   * `scrollHeight` that has barely moved, applies almost nothing, and the page
   * then grows underneath the reader with nothing left to compensate. Measured
   * in the running app on a 30k-row thread: the transcript grew 42,865px →
   * 74,092px across one older page while `scrollTop` stayed put, which puts the
   * reader 31,227px away from what they were reading. REPORTED as "он обрезает
   * беседу почему-то" — the conversation had not been cut, they had been moved
   * off it.
   *
   * It anchors on a ROW rather than the total height (`holdReadingPlace`), so
   * growth BELOW the reader — a streaming reply — is not paid back as well.
   */
  const pageOlder = useLatestCallback(
    async (scroller: HTMLElement): Promise<boolean> => {
      const load = loadOlderRef.current;
      if (load === null) {
        return false;
      }
      const hold = holdReadingPlace(scroller, undefined, () =>
        touchGuardRef.current.active(Date.now()),
      );
      return withCleanup(
        async () => {
          return await load();
        },
        () => {
          hold.release();
        },
      );
    },
    [],
  );

  /**
   * The entries as they were last DRAWN, so a press can tell whether the page
   * it just loaded put anything on screen. Written from an effect rather than
   * during render: the question is what the reader can see, which is only
   * answerable after React has committed.
   */
  const drawnEntriesRef = useRef<readonly TranscriptEntry[]>([]);

  /**
   * Page back until the transcript actually GROWS UPWARD, or the conversation
   * runs out — the press behind `Load earlier messages`.
   *
   * One page is not one answer on a team run. Every row a callee streams
   * carries its call's id and is claimed by that call's block, so a page made
   * entirely of them extends a card that is already on screen — and usually a
   * COLLAPSED one — leaving the top-level list byte for byte what it was.
   * REPORTED for the third time as "it still cant load earlier message", and
   * measured on the reporter's own run `8ad93b70`: the newest 1,000 items fold
   * to 103 entries, and the 1,000 older ones (984 of them `call-2`'s, with no
   * user message and no `call_started` among them) fold to the same 103 — same
   * kinds, same first entry. The press worked, the rows arrived, and nothing
   * whatever changed on screen.
   *
   * So the loop is what the label promises, and it stops on the first page that
   * adds an entry ABOVE the ones already drawn. `OLDER_PAGES_PER_PRESS` bounds
   * it: a press is a person waiting, and a conversation whose every page folds
   * away is one where paging further is not what they need either.
   */
  const pageOlderUntilVisible = useLatestCallback(
    async (scroller: HTMLElement): Promise<void> => {
      for (let page = 0; page < OLDER_PAGES_PER_PRESS; page += 1) {
        const before = topEntryKey(drawnEntriesRef.current);
        if (!(await pageOlder(scroller))) {
          return;
        }
        // A macrotask, not a microtask: the prepend has to be COMMITTED and the
        // effect below run before the entries can be compared again.
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
        if (topEntryKey(drawnEntriesRef.current) !== before) {
          return;
        }
      }
    },
    [pageOlder],
  );

  /** Ends a landing's hold; at its natural end a reader left at the tail follows it again. */
  const letGoOfLanding = useLatestCallback((atEnd: boolean): void => {
    settlingRef.current = null;
    if (!atEnd) {
      openedAtKeptPlaceRef.current = null;
    }
    const held = landingHeldRef.current;
    if (held === null) {
      return;
    }
    landingHeldRef.current = null;
    const scroller = transcriptEndRef.current?.parentElement;
    if (atEnd && scroller && isScrolledToBottom(scroller)) {
      followingRef.current = true;
    }
  }, []);
  // A layout cleanup runs before the next thread's landing in the same commit;
  // a passive one would end that landing's hold.
  useLayoutEffect(() => {
    if (activeRunId === null) {
      return;
    }
    return () => letGoOfLanding(false);
  }, [activeRunId, letGoOfLanding]);

  /** The reader's own hand moves the transcript, or asks to be moved. */
  const readerMoves = useLatestCallback(
    (): void => letGoOfLanding(false),
    [letGoOfLanding],
  );

  /**
   * Keep the tail glued to the bottom when a block grows AFTER it rendered.
   *
   * The effect above runs once per React commit, which is too early for the
   * cases the user actually hit: a thinking block that fills in, a code block
   * that gets highlighted, an image that finishes loading. All of them change
   * the transcript's HEIGHT with no new item and no new live text, so the
   * commit-time scroll lands short and the tail sits just below the fold.
   *
   * A `ResizeObserver` is what closes that gap — it fires on the layout change
   * itself rather than on the render that preceded it. It watches the scroller's
   * children (the scroller's own box never changes size; only its content does),
   * and is re-pointed whenever the child list changes.
   *
   * The `scroll` listener beside it owns the follow decision, so that a resize
   * arriving while the user is reading further up never yanks them down; see
   * `nextFollowState` for why the naive at-bottom read was not enough.
   */
  useEffect(() => {
    const scroller = transcriptEndRef.current?.parentElement;
    if (!scroller) {
      return;
    }
    lastScrollTopRef.current = scroller.scrollTop;
    // A freshly opened transcript is at its tail (`pendingScrollRef`), so the
    // control starts hidden rather than flashing on until the first scroll.
    setAboveTail(false);
    let olderAfterGesture: ReturnType<typeof setTimeout> | null = null;
    const pageOlderOnceLetGo = (): void => {
      if (olderAfterGesture !== null) {
        return;
      }
      if (!touchGuardRef.current.active(Date.now())) {
        void pageOlder(scroller);
        return;
      }
      olderAfterGesture = setTimeout(() => {
        olderAfterGesture = null;
        if (
          loadOlderRef.current !== null &&
          shouldLoadOlder(scroller, scroller.scrollTop)
        ) {
          pageOlderOnceLetGo();
        }
      }, TOUCH_SETTLE_MS);
    };
    const onScroll = (): void => {
      // Read ONCE, up front: both decisions below are about the direction this
      // scroll moved, and the ref is overwritten a few lines down. Passing the
      // ref itself to the second reader hands it `scrollTop === previous`,
      // which reads as "did not move" and silently disables the guard.
      const previousScrollTop = lastScrollTopRef.current;
      const now = Date.now();
      touchGuardRef.current.scrolled(now);
      const readerScrollingUp =
        upwardIntentRef.current.active(now) ||
        touchGuardRef.current.active(now);
      followingRef.current =
        landingHeldRef.current === null &&
        nextFollowState(
          followingRef.current,
          scroller,
          previousScrollTop,
          readerScrollingUp,
        );
      if (
        followingRef.current &&
        !readerScrollingUp &&
        scroller.scrollTop < previousScrollTop &&
        !isScrolledToBottom(scroller)
      ) {
        followTail(scroller);
      }
      lastScrollTopRef.current = scroller.scrollTop;
      // Deliberately NOT `!followingRef.current`: the follow is sticky through
      // content that grows under a reader who never moved, which is exactly
      // when the tail runs away from them — the button is about where the
      // viewport IS, not about what the transcript intends to do next.
      setAboveTail(!isScrolledToBottom(scroller));
      // …and PAGE, once the reader is most of the way up AND still heading
      // that way. A chat opens on its newest 1,000 items (see `HISTORY_PAGE`),
      // so the rest is fetched only if somebody actually goes looking for it —
      // which a viewport travelling DOWN is not doing. See `shouldLoadOlder`
      // for the threshold, and for what reading position alone did to the
      // "Latest" button. Not while a finger or a fling owns the scroll: the
      // page lands above the reader and `holdReadingPlace` would have to move
      // them mid-gesture, which mobile WebKit fights.
      if (
        readerScrollingUp &&
        loadOlderRef.current !== null &&
        !awaitsOlderRows(scroller) &&
        shouldLoadOlder(scroller, previousScrollTop)
      ) {
        pageOlderOnceLetGo();
      }
      // …and FORWARD, off a window a jump left the reader in. Appending below
      // the viewport moves nothing the reader is looking at, so it needs no
      // place-holding the way a prepend does.
      if (
        loadNewerRef.current !== null &&
        shouldLoadNewer(scroller, previousScrollTop)
      ) {
        void loadNewerRef.current();
      }
    };
    // A finger's scroll is announced to the follow logic BEFORE its first
    // `scroll` event — see `createTouchScrollGuard` for what reacting only to
    // `scroll` did on a phone.
    const guard = touchGuardRef.current;
    const onTouchStart = (): void => {
      readerMoves();
      guard.touchStart(Date.now());
    };
    const onTouchEnd = (): void => guard.touchEnd(Date.now());
    const onScrollEnd = (): void => guard.scrollEnded();
    const intent = upwardIntentRef.current;
    const onWheel = (event: WheelEvent): void => {
      readerMoves();
      intent.wheel(event.deltaY, Date.now());
    };
    const onFrameGesture = (event: Event): void => {
      const gesture = frameGestureOf((event as CustomEvent<unknown>).detail);
      if (gesture !== null) {
        applyFrameGesture(gesture, guard, intent, Date.now());
      }
    };
    const onPointerDown = (): void => {
      readerMoves();
      intent.press();
    };
    const onPointerUp = (): void => intent.release(Date.now());
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        focusOnNothing(event.target) ||
        (event.target instanceof Node && scroller.contains(event.target))
      ) {
        readerMoves();
        intent.key(event.key, event.shiftKey, Date.now());
      }
    };
    // The END is heard on the WINDOW, not the scroller: a touch that began on
    // the live row keeps its target when that row is replaced by its durable
    // one, and the detached node's `touchend` never reaches the scroller — the
    // guard would then read "touching" until the next touch, and the tail
    // would stop following for good.
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('scrollend', onScrollEnd, { passive: true });
    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, {
      passive: true,
      capture: true,
    });
    window.addEventListener('touchcancel', onTouchEnd, {
      passive: true,
      capture: true,
    });
    scroller.addEventListener('wheel', onWheel, { passive: true });
    scroller.addEventListener(FRAME_GESTURE_EVENT, onFrameGesture);
    scroller.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { capture: true });
    window.addEventListener('pointercancel', onPointerUp, { capture: true });
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      if (olderAfterGesture !== null) {
        clearTimeout(olderAfterGesture);
      }
      guard.scrollEnded();
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('scrollend', onScrollEnd);
      scroller.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd, { capture: true });
      window.removeEventListener('touchcancel', onTouchEnd, { capture: true });
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener(FRAME_GESTURE_EVENT, onFrameGesture);
      scroller.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('pointercancel', onPointerUp, {
        capture: true,
      });
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
    // Its OWN effect, keyed on the run alone. The listener is on the scroller,
    // which does not change as rows arrive — re-adding it per transcript change
    // was pure churn, and per streaming TOKEN it was churn at token rate.
  }, [activeRunId]);

  useEffect(() => {
    const scroller = transcriptEndRef.current?.parentElement;
    if (!scroller) {
      return;
    }
    const relandOnNewMessages = (): boolean => {
      const held = landingHeldRef.current;
      if (held === null) {
        return false;
      }
      const offset = newMessagesLineOffset(scroller);
      if (offset === null) {
        letGoOfLanding(false);
        followingRef.current = true;
        return false;
      }
      if (landingSettledRef.current && held.left === 0) {
        letGoOfLanding(true);
        return false;
      }
      const moved = Math.abs(offset - NEW_MESSAGES_MARGIN_PX) > 1;
      if (held.left > 0 && (moved || landingSettledRef.current)) {
        held.left -= 1;
      }
      if (moved) {
        scroller.scrollTop += offset - NEW_MESSAGES_MARGIN_PX;
      }
      setAboveTail(!isScrolledToBottom(scroller));
      return true;
    };
    // jsdom has no ResizeObserver, and neither does an old runtime — the
    // commit-time effect above is still the baseline behaviour without it.
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (settlingRef.current !== null) {
              settleRef.current();
              return;
            }
            if (relandOnNewMessages()) {
              return;
            }
            if (
              !shownRef.current ||
              !followingRef.current ||
              touchGuardRef.current.active(Date.now())
            ) {
              // Growth fires no `scroll` event, so this is the only moment the
              // control can learn that the tail has run away from a reader who
              // never moved — which is precisely the case it exists for: a
              // tool that renders half a screen of output while you are
              // reading further up.
              setAboveTail(!isScrolledToBottom(scroller));
              return;
            }
            followTail(scroller);
            setAboveTail(false);
          });
    const repoint = (): void => {
      observer?.disconnect();
      // The scroller's OWN box first, and it is not redundant beside its
      // children: the tail can be pushed off-screen by the VIEWPORT shrinking
      // just as easily as by the content growing, and that half had no watcher
      // at all. Everything below this box in the column takes its height from
      // content — the composer growing as a message is typed, the attachment
      // strip appearing, an approval card opening, the fast-action bar — and
      // each of them shortens the transcript by exactly that much.
      //
      // Nothing else notices. No child resizes, so the child observations do
      // not fire; `scrollTop` does not move, so no `scroll` event is emitted;
      // and the commit-time effect is keyed on items and live text, neither of
      // which changed. The distance to the bottom simply grows and the newest
      // message slides out of view under the composer, with `aboveTail` still
      // reading false so the "Latest" button does not even offer a way back.
      // The next streamed token hides it again by re-following — which is what
      // made it "sometimes".
      observer?.observe(scroller);
      for (const child of Array.from(scroller.children)) {
        observer?.observe(child);
      }
    };
    repoint();
    // The element set is WATCHED rather than guessed at from a dependency list.
    //
    // This used to key on `liveText`, which is a fresh Map per streamed token
    // while the daemon coalesces nothing — so every token cost a `disconnect()`
    // plus one `observe()` per row in an unvirtualized transcript. But no
    // dependency list can stand in for the element set either: transcript rows
    // are derived from durable items, live text AND working agents, and a
    // single row's top-level block identity flips as it becomes a thinking or
    // working block. A `childList` observation is exactly the question — "did
    // the children change" — so it catches all of those and none of the text
    // deltas, which mutate character data rather than the child list.
    const children =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(repoint);
    children?.observe(scroller, { childList: true });
    return () => {
      observer?.disconnect();
      children?.disconnect();
    };
  }, [activeRunId]);

  /**
   * Take the reader back to the tail, and RE-ARM the follow.
   *
   * Both halves, because the button answers a state with two parts: the
   * viewport is above the bottom, and the transcript has stopped chasing it.
   * Scrolling alone would land at the tail and then let the next streamed token
   * leave it behind again — which is the same complaint one message later.
   *
   * `smooth`, unlike the open-a-thread jump: this one the user asked for, and
   * the movement is what tells them where they were taken from.
   */
  /**
   * Take the reader to one card in the transcript — a team's, or a call's.
   *
   * Arithmetic on the SCROLLER's own `scrollTop`, never `scrollIntoView` —
   * which is specified to move every scrollable ancestor and is what once
   * scrolled the whole window off the top (`scroll-to-bottom.ts` records the
   * measurement). `revealWithinBox` is the same rule expressed in `offsetTop`,
   * which cannot be used here: a team card sits many levels deep inside
   * turn blocks, so its `offsetTop` is measured against whichever ancestor
   * happens to be positioned rather than against the scroller.
   *
   * The tail-follow is switched OFF by the press: without that, the next
   * streamed token of a running turn drags the reader straight back down —
   * which for a card of a team that is still running is every second.
   *
   * The card is MARKED for as long as a search hit is (`data-revealed`, drawn
   * by `REVEALABLE_CARD_CLASS`): moved to a screen of look-alike cards, the
   * reader otherwise has to work out which of them they were sent to. Written
   * on the DOM node rather than through state — the card is several memoized
   * shells deep and React leaves an attribute it does not manage alone.
   */
  const revealMarkRef = useRef<{
    card: HTMLElement;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  useEffect(
    () => () => {
      if (revealMarkRef.current !== null) {
        clearTimeout(revealMarkRef.current.timer);
      }
    },
    [],
  );
  const revealInTranscript = useLatestCallback((selector: string): void => {
    const scroller = transcriptEndRef.current?.parentElement;
    const card = scroller?.querySelector<HTMLElement>(selector);
    if (!scroller || !card) {
      return;
    }
    if (revealMarkRef.current !== null) {
      clearTimeout(revealMarkRef.current.timer);
      delete revealMarkRef.current.card.dataset.revealed;
    }
    card.dataset.revealed = 'true';
    revealMarkRef.current = {
      card,
      timer: setTimeout(() => {
        delete card.dataset.revealed;
        revealMarkRef.current = null;
      }, JUMP_MARK_MS),
    };
    followingRef.current = false;
    // A margin above the card so it does not land flush against the top edge,
    // where a header would otherwise read as the card's own first line.
    setScrollTop(
      scroller,
      scroller.scrollTop +
        (card.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top) /
          cssZoomOf(scroller) -
        24,
    );
    setAboveTail(!isScrolledToBottom(scroller));
  }, []);
  const revealWorkflow = useLatestCallback(
    (workflowId: string): void =>
      revealInTranscript(
        `[data-slot="workflow-card"][data-workflow="${CSS.escape(workflowId)}"]`,
      ),
    [revealInTranscript],
  );
  /**
   * The same jump to a CALL card, from the row an earlier call of its
   * conversation leaves behind (`CallContinuedRow`), which is the only way
   * that row can say where the work went.
   */
  const revealCallBlock = useLatestCallback(
    (cardId: string): void =>
      revealInTranscript(
        `[data-role="call-block"][data-call-block="${CSS.escape(cardId)}"]`,
      ),
    [revealInTranscript],
  );

  return {
    steadyReader,
    readerMoves,
    drawnEntriesRef,
    letGoOfLanding,
    pageOlder,
    revealCallBlock,
    pageOlderUntilVisible,
    revealWorkflow,
  };
}

export type TranscriptScrollPart = ReturnType<typeof useTranscriptScroll>;
