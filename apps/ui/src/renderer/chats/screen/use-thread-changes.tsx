import { useEffect, useMemo, useState } from 'react';

import type { PullRequestInfo } from '../../../shared/contracts';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useMarkedAnswers } from '../answer-mark';
import { runOutcomesOf } from '../run-outcome';
import { useStoppedBills } from '../stopped-bill';
import { isSystemChat } from '../system-chat';
import {
  changesPlanOf,
  type ChangesReading,
  changesReadingOf,
} from '../use-changes-source';
import { useChatChanges } from '../use-chat-changes';
import { usePullRequestFollows } from '../use-pull-request-follows';
import { usePullRequestMerge } from '../use-pull-request-merge';
import { useRunWorkFolders } from '../use-run-work-folders';
import {
  changesPullRequestsOf,
  rowPullRequestOf,
  threadPullRequestsOf,
  useThreadPullRequests,
} from '../use-thread-pull-requests';
import type { ChatsScreen } from './chats-screen';
import { NO_RUN_ROWS } from './chats-shared';
import type { ChatsShellPart } from './use-chats-shell';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { ThreadSearchPart } from './use-thread-search';

/** Pull requests and file changes of the open chat. */
export function useThreadChanges({
  screen,
  shell,
  openRun,
  threadSearch,
  requestCards,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  openRun: OpenRunPart;
  threadSearch: ThreadSearchPart;
  requestCards: RequestCardsPart;
}) {
  const { hosted, client } = screen;
  const { isHosted, apis, chatApi } = shell;
  const { runs, activeRunId, streaming } = openRun;
  const { activeRun } = threadSearch;
  const { transcriptRows } = requestCards;

  /**
   * The open thread is shelved, so its composer is inert.
   *
   * Read off the ROW rather than off `chatScope`: the scope says what the list
   * covers, and the question here is about this one conversation — under
   * `Show all` the two are listed side by side. The
   * daemon refuses the send either way (`RUN_ARCHIVED`), and a composer that
   * accepted text only to have it bounced is the shape this exists to avoid.
   */
  const activeRunArchived =
    activeRun?.archivedAt !== null && activeRun?.archivedAt !== undefined;

  /**
   * What each thread OPENED, as GitHub currently has it — the only pull
   * requests any chat surface draws.
   *
   * Addressed by URL off the run row the daemon captured them onto, so they
   * survive a branch switch and span repositories. What is merely open on the
   * branch a folder sits on is NOT listed: it is not this conversation's work,
   * and listing it beside these put the thread's own pull request on the panel
   * twice.
   */
  const {
    byKey: listedPullRequests,
    refresh: reloadListedPullRequests,
    refreshIfStale: refreshListedPullRequests,
  } = useThreadPullRequests(runs);
  const activeRunRows = useMemo(
    () => (isHosted || activeRun === null ? NO_RUN_ROWS : [activeRun]),
    [isHosted, activeRun],
  );
  const {
    byKey: activePullRequests,
    refresh: reloadActivePullRequests,
    refreshIfStale: refreshActivePullRequests,
  } = useThreadPullRequests(activeRunRows);
  const refreshShelfPullRequests = useLatestCallback((): void => {
    if (isHosted) {
      refreshListedPullRequests();
    } else {
      refreshActivePullRequests();
    }
    hosted?.shelfRoster?.refreshPullRequests();
  }, [isHosted, refreshListedPullRequests, refreshActivePullRequests, hosted]);
  const resolvedThreadPullRequests = useMemo(
    () =>
      activePullRequests.size === 0
        ? listedPullRequests
        : new Map([...listedPullRequests, ...activePullRequests]),
    [listedPullRequests, activePullRequests],
  );
  const openedByActiveThread = useMemo(
    () => threadPullRequestsOf(activeRun ?? null, resolvedThreadPullRequests),
    [activeRun, resolvedThreadPullRequests],
  );
  // A system chat opens nothing of its own to fix.
  const fixingRun =
    activeRun !== null && !isSystemChat(activeRun) ? activeRun : null;
  const readPullRequestsAgain = useLatestCallback((): void => {
    if (isHosted) {
      reloadListedPullRequests();
    } else {
      reloadActivePullRequests();
    }
  }, [isHosted, reloadListedPullRequests, reloadActivePullRequests]);
  const activeFollows = usePullRequestFollows({
    api: apis.pullRequests ?? null,
    client,
    runId: fixingRun?.id ?? null,
    rowFix: fixingRun?.pullRequestFix,
    pullRequests: (fixingRun?.pullRequests ?? [])
      .map((row) => row.url)
      .join('\n'),
    onChange: readPullRequestsAgain,
  });
  const activeMerge = usePullRequestMerge({
    runId: fixingRun?.id ?? null,
    working: fixingRun?.status === 'running',
    refresh: readPullRequestsAgain,
  });
  const pullRequestFixing =
    fixingRun === null
      ? undefined
      : {
          follows: activeFollows,
          merging: activeMerge.merging,
          archived: activeRunArchived,
        };
  const reloadFollows = activeFollows.reload;
  const openShelfPullRequests = useLatestCallback((): void => {
    refreshShelfPullRequests();
    reloadFollows();
  }, [refreshShelfPullRequests, reloadFollows]);

  // ONE read of the run's folder and the worktrees its agents worked in,
  // feeding the header's changes chip AND the dialog behind it. Kept here
  // rather than inside the dialog because the chip states the figures without
  // anything being opened — see `useChatChanges`.
  const workFolders = useRunWorkFolders(
    chatApi,
    activeRunId,
    activeRun?.cwd ?? null,
    activeRun?.createdAt ?? null,
    streaming,
  );
  const chatChanges = useChatChanges(
    activeRun?.cwd ?? null,
    activeRun?.startSha ?? null,
    workFolders.folders,
    changesPullRequestsOf(openedByActiveThread),
  );
  const refreshChatChanges = chatChanges.refresh;
  const changesPlan = useMemo(
    () =>
      changesPlanOf({
        folders: chatChanges.folders,
        pullRequests: activeRun?.pullRequests,
        byKey: resolvedThreadPullRequests,
      }),
    [chatChanges.folders, activeRun?.pullRequests, resolvedThreadPullRequests],
  );
  const hasFolder = Boolean(activeRun?.cwd && activeRun.startSha);
  const countedChanges = useMemo(
    () =>
      changesReadingOf({
        plan: changesPlan,
        hasFolder,
        folderSettled: chatChanges.settled && workFolders.settled,
        truncated: chatChanges.truncated,
      }),
    [
      changesPlan,
      hasFolder,
      chatChanges.settled,
      chatChanges.truncated,
      workFolders.settled,
    ],
  );
  // A reading is shown whole: while a newer one is counted, or a merge is on its
  // way to the folders, the last whole one of this thread stands.
  const [shownReading, setShownReading] = useState<{
    runId: string | null;
    reading: ChangesReading | null;
  }>({ runId: null, reading: null });
  if (
    shownReading.runId !== activeRunId ||
    (countedChanges !== null && shownReading.reading !== countedChanges)
  ) {
    setShownReading({ runId: activeRunId, reading: countedChanges });
  }
  const changesReading =
    countedChanges ??
    (shownReading.runId === activeRunId ? shownReading.reading : null);
  // What the DIALOG asks for when it opens: past the freshness floor, because
  // the reader is looking at it now — which is exactly the distinction the floor
  // exists to draw against the ambient turn-settle refresh below.
  const readChangesNow = useLatestCallback(
    (): void => refreshChatChanges(true),
    [refreshChatChanges],
  );

  // A turn ENDING is the moment the folder can have changed — it is what the
  // agent was doing. Bounded by the hook's own freshness floor, so a thread
  // settling several turns a minute (a delegate reporting back opens a
  // continuation turn of its own) does not spend its life running `git diff`.
  useEffect(() => {
    if (!streaming) {
      refreshChatChanges();
    }
  }, [streaming, refreshChatChanges]);

  /** Each of the open thread's pull requests' newest recorded outcome. */
  // Keyed on the list and GitHub's answers alone, never `activeRun`: a
  // run-status announce that carries no list keeps its reference, and a fresh
  // value here re-renders every transcript row.
  const activeRunPullRequests = activeRun?.pullRequests;
  const activeRunOutcomes = useMemo(
    () =>
      runOutcomesOf(
        activeRunPullRequests,
        threadPullRequestsOf(
          { pullRequests: activeRunPullRequests },
          resolvedThreadPullRequests,
        ),
      ),
    [activeRunPullRequests, resolvedThreadPullRequests],
  );
  const markedAnswers = useMarkedAnswers(transcriptRows);
  const stoppedBills = useStoppedBills(transcriptRows);
  /** The ONE pull request each sidebar row names ({@link rowPullRequestOf}). */
  const rowPullRequestByRun = useMemo(() => {
    const byRun = new Map<string, PullRequestInfo>();
    for (const run of runs) {
      const pullRequest = rowPullRequestOf(run, resolvedThreadPullRequests);
      if (pullRequest !== null) {
        byRun.set(run.id, pullRequest);
      }
    }
    return byRun;
  }, [runs, resolvedThreadPullRequests]);

  return {
    activeRunPullRequests,
    activeRunArchived,
    rowPullRequestByRun,
    openedByActiveThread,
    changesReading,
    activeRunOutcomes,
    pullRequestFixing,
    openShelfPullRequests,
    chatChanges,
    fixingRun,
    activeFollows,
    markedAnswers,
    stoppedBills,
    activeMerge,
    changesPlan,
    readChangesNow,
  };
}

export type ThreadChangesPart = ReturnType<typeof useThreadChanges>;
