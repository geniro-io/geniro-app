import { useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { useLatestCallback } from '../../components/use-latest-callback';
import { callStandingsOf } from '../agent-standing';
import { liveRunCost } from '../call-context';
import type { CallDetailHost } from '../call-expanded';
import { withAnchors } from '../history-anchors';
import { useKeptUnchanged } from '../keep-unchanged';
import { INSPECTOR_FLAGS } from '../panel-flags';
import { withDaemonCallEndings } from '../run-state-readouts';
import { useWatchedThreadFlags } from '../thread-ui-memory';
import {
  callBlockPath,
  indexCallBlocks,
  workflowCardsOf,
} from '../transcript-groups';
import { scanTurns, threadWorkedMs } from '../turn-duration';
import { useChatTotals } from '../use-chat-totals';
import { useHeldClock, useOfflineClock } from '../use-offline-clock';
import { useSettlingCost } from '../use-settling-cost';
import type { ChatsScreen } from './chats-screen';
import type { ChatsShellPart } from './use-chats-shell';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadActivityPart } from './use-thread-activity';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { ThreadSearchPart } from './use-thread-search';
import type { TranscriptScrollPart } from './use-transcript-scroll';

/** How long a link's ask to open a call card waits for the card to be drawn. */
const OPEN_CALL_WAIT_MS = 10_000;

/** Finding and opening one agent call, and what the turns add up to. */
export function useCallReveal({
  screen,
  shell,
  openRun,
  transcriptScroll,
  threadSearch,
  requestCards,
  threadOpen,
  teamSnapshot,
  threadActivity,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  openRun: OpenRunPart;
  transcriptScroll: TranscriptScrollPart;
  threadSearch: ThreadSearchPart;
  requestCards: RequestCardsPart;
  threadOpen: ThreadOpeningPart;
  teamSnapshot: TeamSnapshotPart;
  threadActivity: ThreadActivityPart;
}) {
  const { client } = screen;
  const { chatApi } = shell;
  const {
    callConversations,
    activeRunId,
    joinedRunId,
    shellsOut,
    delegatesOut,
    reconnectNonce,
    socketDown,
    catchUp,
    liveText,
  } = openRun;
  const { revealCallBlock } = transcriptScroll;
  const {
    callJumpRef,
    openCallCard,
    jumpToSeq,
    setCallPopup,
    activeTeamId,
    activeRun,
    machineSilentSince,
  } = threadSearch;
  const { runState, transcriptRows, pressableActions, runStateCurrent } =
    requestCards;
  const { foldItems, durableEntries, arrived } = threadOpen;
  const { nodeMeta } = teamSnapshot;
  const { stateCalls } = threadActivity;

  /**
   * The dynamic workflows this run launched — the SAME reading the transcript's
   * cards are built from, handed to the shelf above the composer and to the
   * side panel.
   *
   * One derivation for three surfaces, which is the point of `workflowCardsOf`
   * being exported at all: a chip that folded its own roster would sooner or
   * later say `3 running` beside a card saying two.
   */
  const runWorkflows = useMemo(
    () => workflowCardsOf(withAnchors(foldItems, runState.workflowRows)),
    [foldItems, runState.workflowRows],
  );
  /**
   * Every call's card, found by any call id it holds — where an INSTANCE's
   * latest words and spend are already folded, so the panel's instance row and
   * the transcript's block cannot disagree.
   */
  const callBlockIndex = useMemo(
    () => indexCallBlocks(durableEntries),
    [durableEntries],
  );
  const callStandings = useKeptUnchanged(
    useMemo(() => callStandingsOf(callBlockIndex), [callBlockIndex]),
  );
  // In a LAYOUT effect: it runs ahead of every passive effect of the commit,
  // the jump machine's included, and never for a render React discards.
  useLayoutEffect(() => {
    callJumpRef.current = {
      entries: durableEntries,
      calls: runState.calls,
      rows: transcriptRows,
      nodes: nodeMeta,
      loadThrough: (conversation, seq) =>
        callConversations.loadThrough(conversation, seq),
    };
  }, [
    durableEntries,
    runState.calls,
    transcriptRows,
    callConversations,
    nodeMeta,
  ]);
  const loadedCallIds = useKeptUnchanged(
    useMemo(() => new Set(callBlockIndex.keys()), [callBlockIndex]),
  );
  /** For the wake divider: how to open a call's card, or null when it is not loaded. */
  const revealCall = useLatestCallback(
    (callId: string): (() => void) | null => {
      const block = callBlockIndex.get(callId);
      return block === undefined ? null : () => revealCallBlock(block.id);
    },
    [loadedCallIds, revealCallBlock],
  );
  /**
   * A call whose card a link asked to OPEN (`openCall`), waiting until the
   * transcript draws it: then every card around it is opened, outermost first
   * (a card inside another is mounted only while that one is open), and the
   * card is revealed once that has rendered. Dropped with the thread, and
   * after `OPEN_CALL_WAIT_MS` — a jump that never arrives must not open the
   * card whenever the reader later scrolls to it.
   */
  const [callToOpen, setCallToOpen] = useState<string | null>(null);
  const [revealAfterOpen, setRevealAfterOpen] = useState<string | null>(null);
  useEffect(() => {
    setCallToOpen(null);
    setRevealAfterOpen(null);
  }, [activeRunId]);
  useEffect(() => {
    if (callToOpen === null) {
      return;
    }
    const timer = setTimeout(() => setCallToOpen(null), OPEN_CALL_WAIT_MS);
    return () => clearTimeout(timer);
  }, [callToOpen]);
  useEffect(() => {
    if (callToOpen === null) {
      return;
    }
    const path = callBlockPath(durableEntries, callToOpen);
    if (path.length === 0) {
      return;
    }
    setCallToOpen(null);
    for (const block of path) {
      openCallCard(block.id);
    }
    setRevealAfterOpen(path[path.length - 1]!.id);
  }, [callToOpen, durableEntries, openCallCard]);
  useEffect(() => {
    if (revealAfterOpen !== null) {
      setRevealAfterOpen(null);
      revealCallBlock(revealAfterOpen);
    }
  }, [revealAfterOpen, revealCallBlock]);
  // A callee's button card links to the call it was answering: its card,
  // opened. A card the window does not draw — off the page, or inside a card
  // whose conversation is not read yet — is reached by the jump machine,
  // which pages and opens its way to the call's start row first.
  const openCall = useLatestCallback((callId: string): void => {
    setCallToOpen(callId);
    if (callBlockIndex.has(callId)) {
      return;
    }
    const start = runState.calls.find(
      (call) => call.callId === callId,
    )?.startSeq;
    if (start !== undefined) {
      jumpToSeq(start);
    }
  }, []);
  const chatActions = useMemo(
    () => ({ ...pressableActions, openCall }),
    [pressableActions, openCall],
  );
  useEffect(() => {
    setCallPopup(null);
  }, [activeRunId]);
  const callDetailHost = useMemo((): CallDetailHost | null => {
    return activeRunId === null || activeTeamId === null
      ? null
      : {
          runId: activeRunId,
          api: chatApi,
          client,
          openConversation: (row) => setCallPopup({ row, target: null }),
        };
  }, [activeRunId, activeTeamId, chatApi, client, setCallPopup]);
  const closeCallPopup = useLatestCallback((): void => setCallPopup(null), []);
  const showCallPopupInChat = useLatestCallback(
    (callId: string): void => {
      setCallPopup(null);
      openCall(callId);
    },
    [openCall],
  );
  /**
   * How long each of this run's turns worked — see `turn-duration.ts`.
   *
   * Derived from the DURABLE rows, like `turnStartedAt` above and for the same
   * reason: a reload, a tab switch or a mid-turn reconnect must not change the
   * answer. Computed once here and handed down by context rather than per row,
   * since every `turn_complete` in the transcript needs its own entry and the
   * shells between are memoized.
   */
  const { throughSeq } = runState;
  const turnScan = useMemo(
    // A TEAM's work belongs to its nodes — several of which run at once —
    // and the run itself has no turn at all; a chat is the other way round.
    // The two transcripts are scanned as the different things they are.
    () =>
      scanTurns(
        withDaemonCallEndings(transcriptRows, stateCalls, { throughSeq }),
        {
          nodeScoped:
            activeRun?.teamId !== null && activeRun?.teamId !== undefined,
        },
      ),
    [transcriptRows, activeRun?.teamId, stateCalls, throughSeq],
  );
  const turnDurations = useKeptUnchanged(turnScan.durations);
  /** What this whole thread has worked, for the header. */
  const threadWorked = useMemo(
    () => threadWorkedMs(turnDurations),
    [turnDurations],
  );
  /**
   * What this thread has SPENT, for the header beside what it worked.
   *
   * Re-asked when a turn's end arrives — that is what moves the spend, once
   * per turn rather than on every delta. A team also re-asks on its clock key:
   * the run-row flags announce before the row they are folded from is written,
   * and only that row's arrival (`movesTeamClock`, call rows included) proves
   * the daemon has it.
   */
  const threadTotals = useChatTotals(
    chatApi,
    joinedRunId,
    arrived.turnEnds,
    client,
    activeRun?.teamId !== null && activeRun?.teamId !== undefined
      ? [
          activeRun.awaiting ?? '',
          shellsOut.has(activeRun.id),
          delegatesOut.has(activeRun.id),
          arrived.clockRows,
        ].join('|')
      : '',
    reconnectNonce,
  );
  useOfflineClock(
    client,
    !socketDown &&
      catchUp === null &&
      joinedRunId === activeRunId &&
      threadTotals.current &&
      runStateCurrent,
  );
  useHeldClock(machineSilentSince);
  const threadLiveCost = useSettlingCost(
    liveRunCost(liveText),
    threadTotals.costUsd,
    activeRunId,
    catchUp !== null,
  );
  /**
   * The inspector and the view it shows. Kept here rather than in the
   * shelf, which renders under two parents and would reset it on a remount.
   */
  useWatchedThreadFlags(activeRunId, INSPECTOR_FLAGS);

  return {
    threadTotals,
    threadWorked,
    turnScan,
    threadLiveCost,
    callBlockIndex,
    turnDurations,
    chatActions,
    openCall,
    revealCall,
    callStandings,
    runWorkflows,
    closeCallPopup,
    showCallPopupInChat,
    callDetailHost,
  };
}

export type CallRevealPart = ReturnType<typeof useCallReveal>;
