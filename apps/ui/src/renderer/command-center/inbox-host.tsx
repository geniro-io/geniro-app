import { Archive, CircleAlert } from 'lucide-react';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import type { DaemonHandle } from '../../shared/contracts';
import { AgentIdentityContext } from '../agent-identity';
import { questionsOfRow } from '../chats/approval-card';
import {
  KnowledgeOpenContext,
  type KnowledgeOpenTarget,
} from '../chats/knowledge-tool-row';
import { MemoryOpenContext } from '../chats/memory-tool-row';
import { markOption } from '../chats/question-draft';
import { readThread } from '../chats/read-run';
import { SettingsNoticesContext } from '../chats/settings-notices-context';
import { deliverToThread } from '../chats/thread-delivery';
import {
  type ThreadBoard,
  ThreadBoardContext,
  ThreadDoneDismissalsContext,
  threadDoneDismissalsOf,
  ThreadFinishKeysContext,
  ThreadReportsContext,
} from '../chats/thread-done-context';
import {
  ThreadContextReaderContext,
  threadContextReaderOf,
} from '../chats/thread-question-context';
import {
  ThreadReplyContext,
  type ThreadReplySender,
} from '../chats/thread-reply';
import { ThreadIdentityContext, ThreadOpenContext } from '../chats/thread-title';
import { isUnread } from '../chats/unread';
import { readAsBase64 } from '../chats/use-attachments';
import { CHAT_UPLOAD_TIMEOUT_MS } from '../chats/use-file-attach';
import { useManagerNotices } from '../chats/use-manager-notices';
import { useSettingsNotices } from '../chats/use-settings-notices';
import {
  rowPullRequestOf,
  useThreadPullRequests,
} from '../chats/use-thread-pull-requests';
import { useWaitingItems } from '../chats/use-waiting-items';
import { WaitingItemsContext } from '../chats/waiting-items-context';
import { useNotice } from '../components/action-notice';
import {
  archiveWorkOf,
  useArchiveThread,
} from '../components/archive-thread-dialog';
import { useLiveValue } from '../components/live-value';
import type { MemoryTeamOption } from '../components/memory-form';
import {
  ThreadArchiveContext,
  type ThreadArchiveOf,
  ThreadUnarchiveContext,
  type ThreadUnarchiveOf,
} from '../components/thread-archive';
import { useKeptWhileSame } from '../components/use-kept-while-same';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { type DaemonApis, describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { HeldRunIdsContext } from '../held-runs/held-runs-context';
import { useDockBadge } from '../notifications/use-dock-badge';
import { isRemoteRuntime } from '../remote/remote-session';
import { useProjects } from '../projects/use-projects';
import { sameJson } from '../same-json';
import { teamLibraryWrites } from '../teams/team-write-signals';
import { AttentionCardBody } from './attention-card';
import { AttentionGallery } from './attention-gallery';
import { type BoardWait, boardWaitsOf } from './board-attention';
import {
  managerIdentityOf,
  markHeldRuns,
  sameStringMap,
  sameThreadIdentities,
  type TeamFace,
  teamFacesOf,
  threadIdentitiesOf,
  threadReportsOf,
} from './card-view';
import {
  awaitingReplyOf,
  settledBoardWaits,
  useReportedWhenChanged,
} from './command-center-shared';
import type { InboxStore, InboxView } from './inbox-store';
import { inboxStackOf, threadNeedsOf } from './inbox-words';
import { ManagerPane, type ManagerPaneProps } from './manager-pane';
import { projectColorsOf } from './project-colors';
import {
  attentionReadFailure,
  cardRunId,
  useAttentionCards,
} from './use-attention-cards';
import { useCommandCenterBoard } from './use-command-center-board';
import {
  askingThreadsOf,
  type AskingThread,
  useOpenRequests,
} from './use-open-requests';

/** How often the idle marks move on. */
const CLOCK_TICK_MS = 30_000;

function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The thread the archive notice names, and the pin slot its archive cleared. */
interface ArchivedThread {
  runId: string;
  title: string;
  pinnedPosition: number | null;
}

export interface InboxHostProps
  extends Pick<
    ManagerPaneProps,
    'slot' | 'active' | 'open' | 'managerMessage' | 'onManagerMessageTaken'
  > {
  apis: DaemonApis;
  handle: DaemonHandle;
  client: DaemonClient;
  store: InboxStore;
  /** Open a thread on the Chats page. */
  onOpenThread: (runId: string) => void;
  /** Open the manager's chat on the Chats page. */
  onOpenManager: () => void;
  /** Open Settings → Memory → Clean up on its Conflicts tab. */
  onOpenMemoryConflicts: () => void;
  /** Open a memory entry by its handle in Settings → Memory. */
  onOpenMemory: (handle: string) => void;
  /** Open a knowledge document or revision. */
  onOpenKnowledge: (target: KnowledgeOpenTarget) => void;
  onBoardWaits: (waits: ReadonlyMap<string, BoardWait> | null) => void;
  /** The threads whose reply the manager awaits, reported when that set changes. */
  onAwaitingReply: (runIds: ReadonlySet<string>) => void;
}

/**
 * Reads what waits on the user once for the whole app — the board, the open
 * questions, the reviews, the manager's notices — into `store`, and draws the
 * two surfaces that act on it: the Inbox over whatever page is on show, and
 * the manager's chat in the Chats page's own column (`slot`).
 */
export function InboxHost({
  apis,
  handle,
  client,
  store,
  onOpenThread,
  onOpenManager,
  onOpenMemoryConflicts,
  onOpenMemory,
  onOpenKnowledge,
  onBoardWaits,
  onAwaitingReply,
  ...pane
}: InboxHostProps): React.JSX.Element {
  const contextReader = useMemo(
    () => threadContextReaderOf(apis.chats, handle),
    [apis, handle],
  );
  const identities = useContext(AgentIdentityContext);
  const phone = useNarrowViewport();
  const heldRunIds = useContext(HeldRunIdsContext);
  const inAppNotice = useNotice();
  const now = useClock();
  const rawBoard = useCommandCenterBoard(apis, client, true);
  const managerNotices = useManagerNotices(apis, client);
  const boardCards = useMemo(
    () =>
      rawBoard.cards === null
        ? null
        : markHeldRuns(rawBoard.cards, heldRunIds),
    [rawBoard.cards, heldRunIds],
  );
  const { manager, managerAwaiting } = rawBoard;
  const managerRunId = manager?.id ?? null;

  useReportedWhenChanged(
    settledBoardWaits(rawBoard, managerNotices),
    onBoardWaits,
  );
  useReportedWhenChanged(awaitingReplyOf(rawBoard.cards), onAwaitingReply);

  const [teamFaces, setTeamFaces] = useState<ReadonlyMap<string, TeamFace>>(
    () => new Map(),
  );
  const [libraryTeams, setLibraryTeams] = useState<readonly MemoryTeamOption[]>(
    [],
  );
  const unknownTeams = [
    ...new Set(
      (boardCards ?? []).flatMap(({ run }) =>
        run.teamId !== null &&
        run.teamId !== undefined &&
        !teamFaces.has(run.teamId)
          ? [run.teamId]
          : [],
      ),
    ),
  ]
    .sort()
    .join(',');
  useEffect(() => {
    let live = true;
    const read = (): void => {
      void apis.teams
        .listTeams()
        .then((teams) => {
          if (live) {
            setTeamFaces(teamFacesOf(teams));
            setLibraryTeams(teams.map(({ slug, name }) => ({ slug, name })));
          }
        })
        .catch(() => undefined);
    };
    read();
    const offLibrary = teamLibraryWrites.subscribe(read);
    return () => {
      live = false;
      offLibrary();
    };
  }, [apis, unknownTeams]);
  const { projects } = useProjects(apis, client);

  const list = useLiveValue(store.list);
  const systemAsking = list?.systemAsking;
  const asking = useMemo((): AskingThread[] | null => {
    if (boardCards === null) {
      return null;
    }
    const threads = [...askingThreadsOf(boardCards), ...(systemAsking ?? [])];
    return manager === null || managerAwaiting === null
      ? threads
      : [
          {
            runId: manager.id,
            title: 'Manager',
            awaiting: managerAwaiting,
            lastActivityAt: manager.lastActivityAt ?? manager.createdAt,
          },
          ...threads,
        ];
  }, [boardCards, systemAsking, manager, managerAwaiting]);
  const openRequests = useOpenRequests(
    apis,
    client,
    asking,
    rawBoard.markAnswered,
  );
  const waitingItems = useWaitingItems(
    apis,
    client,
    true,
    projects,
    libraryTeams,
  );
  const noticeStore = useSettingsNotices({
    apis,
    client,
    active: true,
    manager: managerNotices,
    onOpenMemoryConflicts,
  });
  const finishKeys = useKeptWhileSame(
    useMemo(
      () =>
        new Map(
          (boardCards ?? []).flatMap((card) =>
            card.finishKey === null || card.finishKey === undefined
              ? []
              : [[card.run.id, card.finishKey] as const],
          ),
        ),
      [boardCards],
    ),
    sameStringMap,
  );
  const doneDismissals = useMemo(
    () => threadDoneDismissalsOf(managerNotices, finishKeys),
    [managerNotices, finishKeys],
  );
  const unseen = useMemo(
    () =>
      list === null
        ? null
        : new Set(
            (boardCards ?? [])
              .filter(({ run }) =>
                list.known.has(run.id)
                  ? list.unseen.has(run.id)
                  : isUnread(run),
              )
              .map(({ run }) => run.id),
          ),
    [boardCards, list],
  );
  const attention = useAttentionCards({
    requests: openRequests.requests,
    requestsLoaded: openRequests.loaded,
    boardCards,
    waiting: waitingItems,
    notices: noticeStore,
    noticesRead: managerNotices.read,
    doneDismissals,
    unseen,
  });
  const failure = attentionReadFailure({
    requestsError: openRequests.error,
    boardCards,
    boardError: rawBoard.error,
    waiting: waitingItems,
    noticesFailed: managerNotices.read && managerNotices.notices === null,
  });

  useDockBadge({
    counts: attention.counts,
    loaded: attention.loaded && failure === null && !isRemoteRuntime(),
  });

  const opening = useLiveValue(store.opening);
  const managerShown = pane.active && pane.open;
  const pullRequestsShown = opening !== null || managerShown;
  const pullRequests = useThreadPullRequests(
    useMemo(
      () =>
        pullRequestsShown ? (boardCards ?? []).map((card) => card.run) : NO_RUNS,
      [pullRequestsShown, boardCards],
    ),
  );
  const colorOfProject = useMemo(
    () =>
      new Map(
        projectColorsOf((boardCards ?? []).map((card) => card.run.project)).map(
          (project) => [project.id, project.color],
        ),
      ),
    [boardCards],
  );
  const decisions = useMemo(
    () =>
      new Set(
        [...boardWaitsOf(boardCards, managerNotices)].flatMap(
          ([runId, wait]) => (wait.kind === 'decision' ? [runId] : []),
        ),
      ),
    [boardCards, managerNotices],
  );
  const threadIdentities = useKeptWhileSame(
    useMemo(
      () =>
        threadIdentitiesOf(
          boardCards ?? [],
          manager,
          (card) => rowPullRequestOf(card.run, pullRequests.byKey),
          identities,
          teamFaces,
          now,
          colorOfProject,
          decisions,
        ),
      [
        boardCards,
        manager,
        pullRequests.byKey,
        identities,
        teamFaces,
        now,
        colorOfProject,
        decisions,
      ],
    ),
    sameThreadIdentities,
  );
  const threadReports = useKeptWhileSame(
    useMemo(() => threadReportsOf(boardCards ?? []), [boardCards]),
    sameStringMap,
  );

  const { cards, counts, loaded } = attention;
  useEffect(() => {
    store.view.set((kept) => {
      const needs = threadNeedsOf(cards);
      const next: InboxView = {
        counts,
        loaded,
        failure,
        stack: inboxStackOf(cards, threadIdentities),
        needs: sameJson([...needs], [...kept.needs]) ? kept.needs : needs,
        manager:
          manager === null
            ? null
            : {
                run: manager,
                agentLabel: managerIdentityOf(manager, identities).agentLabel,
                need: needs.get(manager.id) ?? null,
              },
      };
      return {
        ...next,
        counts: sameJson(next.counts, kept.counts) ? kept.counts : next.counts,
        stack: sameJson(next.stack, kept.stack) ? kept.stack : next.stack,
        manager: sameJson(next.manager, kept.manager)
          ? kept.manager
          : next.manager,
      };
    });
  }, [
    store,
    cards,
    counts,
    loaded,
    failure,
    threadIdentities,
    manager,
    identities,
  ]);

  const retryInbox = useLatestCallback(() => {
    openRequests.retry();
    if (managerNotices.notices === null) {
      managerNotices.reload();
    }
    if (boardCards === null) {
      rawBoard.retry();
    }
    if (waitingItems?.readFailed === true) {
      waitingItems.reloadMemories();
      waitingItems.reloadLessons();
      waitingItems.reloadKnowledge();
    }
  }, []);
  const dismissFinish = useLatestCallback(
    (runId: string, finishKey: string): void =>
      managerNotices.dismissDone(runId, null, finishKey),
    [],
  );
  useEffect(() => {
    store.controls.set({ retry: retryInbox, dismissFinish });
  }, [store, retryInbox, dismissFinish]);

  const [retryError, setRetryError] = useState<string | null>(null);
  const retryThread = useLatestCallback(
    async (
      runId: string,
      onRefused: (reason: string) => void = setRetryError,
    ): Promise<void> => {
      setRetryError(null);
      inAppNotice.dismiss(`thread-retry:${runId}`);
      try {
        await apis.chats.retryChat({ runId, retryChatDto: {} });
        rawBoard.reload();
      } catch (err) {
        onRefused(describeDaemonError(err));
      }
    },
    [],
  );
  const retryFromChat = useLatestCallback(
    (runId: string): Promise<void> =>
      retryThread(runId, (reason) =>
        inAppNotice.show({
          id: `thread-retry:${runId}`,
          icon: <CircleAlert className="size-[14px]" />,
          title: 'Could not run the thread again',
          detail: reason,
        }),
      ),
    [],
  );

  const [archived, setArchived] = useState<ArchivedThread | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const archiveFlow = useArchiveThread({
    lessonsApi: apis.lessons,
    agentsApi: apis.agents,
    teamsApi: apis.teams,
    chatsApi: apis.chats,
    tasksApi: apis.tasks,
    archive: async (target, lessons, closeTaskId) => {
      const pinnedPosition =
        boardCards?.find((card) => card.run.id === target.id)?.run
          .pinnedPosition ?? null;
      await apis.chats.archiveChat({
        runId: target.id,
        lessons,
        closeTaskId,
      });
      setUndoError(null);
      setArchived({ runId: target.id, title: target.label, pinnedPosition });
      rawBoard.reload();
    },
  });
  const askArchive = useLatestCallback((runId: string): void => {
    const card = boardCards?.find((entry) => entry.run.id === runId);
    if (card === undefined) {
      return;
    }
    archiveFlow.ask({
      id: runId,
      label:
        threadIdentities.get(runId)?.title ??
        card.run.title ??
        'Untitled thread',
      work: archiveWorkOf(card.run),
      isTeam: card.run.teamId !== null && card.run.teamId !== undefined,
      taskId: card.run.taskId,
      taskIdentifier: card.run.taskIdentifier,
    });
  }, []);
  const boardRunIds = (boardCards ?? [])
    .map((card) => card.run.id)
    .sort()
    .join(',');
  // Keyed on which runs the board holds, not on their cards: every card reads
  // this, and a board answer moves some card about every second.
  const archiveOf = useMemo<ThreadArchiveOf>(() => {
    const onBoard = new Set(boardRunIds.split(','));
    return (runId) => (onBoard.has(runId) ? () => askArchive(runId) : null);
  }, [boardRunIds, askArchive]);
  const undoArchive = useLatestCallback(
    (runId: string, restore: ArchivedThread | null = null): void => {
      inAppNotice.dismiss(`unarchive:${runId}`);
      void apis.chats
        .unarchiveChat({
          runId,
          pinnedPosition: restore?.pinnedPosition ?? undefined,
        })
        .then(() => {
          setArchived(null);
          rawBoard.reload();
        })
        .catch((err: unknown) => {
          const reason = describeDaemonError(err);
          if (restore === null) {
            inAppNotice.show({
              id: `unarchive:${runId}`,
              icon: <CircleAlert className="size-[14px]" />,
              title: 'Could not unarchive the thread',
              detail: reason,
            });
            return;
          }
          setArchived(restore);
          setUndoError(reason);
        });
    },
    [],
  );
  const unarchiveOf = useLatestCallback<ThreadUnarchiveOf>(
    (runId) => () => undoArchive(runId),
    [undoArchive],
  );
  const archivedRunId = archived?.runId ?? null;
  useEffect(() => {
    if (archivedRunId === null) {
      return;
    }
    return () => inAppNotice.dismiss(`archived:${archivedRunId}`);
  }, [inAppNotice, archivedRunId]);
  useEffect(() => {
    if (archived === null) {
      return;
    }
    inAppNotice.show({
      id: `archived:${archived.runId}`,
      icon: <Archive className="size-4" />,
      title: `Archived ${archived.title}`,
      detail: undoError ?? 'It left your chats; Undo puts it back.',
      action: {
        label: 'Undo',
        onAction: () => undoArchive(archived.runId, archived),
      },
      onClose: () => {
        setArchived(null);
        setUndoError(null);
      },
    });
  }, [inAppNotice, archived, undoError, undoArchive]);

  const sendReply = useLatestCallback(
    async (
      runId: string,
      message: Parameters<ThreadReplySender['send']>[1],
    ): Promise<void> => {
      const card = boardCards?.find((entry) => entry.run.id === runId);
      const { teamId } = card?.run ?? (await readThread(apis, runId));
      await deliverToThread(
        { runId, isTeam: teamId !== null },
        message,
        apis,
        client,
      );
      rawBoard.reload();
    },
    [],
  );
  const uploadReplyFile = useLatestCallback(
    async (file: File): Promise<string> =>
      (
        await apis.chats.uploadChatFile(
          {
            uploadChatFileDto: {
              name: file.name,
              data: await readAsBase64(file),
            },
          },
          { signal: AbortSignal.timeout(CHAT_UPLOAD_TIMEOUT_MS) },
        )
      ).path,
    [],
  );
  const replySender = useMemo(
    (): ThreadReplySender => ({ send: sendReply, upload: uploadReplyFile }),
    [sendReply, uploadReplyFile],
  );

  const dismissalsKnown = noticeStore.notices !== null;
  const threadBoard = useMemo(
    (): ThreadBoard => ({
      loaded: boardCards !== null,
      cards: new Map((boardCards ?? []).map((card) => [card.run.id, card])),
      dismissals: doneDismissals,
      dismissalsKnown,
      retry: retryFromChat,
    }),
    [boardCards, doneDismissals, dismissalsKnown, retryFromChat],
  );

  const goToThread = useLatestCallback((runId: string): void => {
    store.opening.set(null);
    if (runId === managerRunId) {
      onOpenManager();
    } else {
      onOpenThread(runId);
    }
  }, []);

  const markOpened = useLatestCallback((): void => {
    const card = attention.cards.find(({ key }) => key === opening?.key);
    const runId = card === undefined ? null : cardRunId(card);
    if (
      card?.kind === 'question' &&
      runId !== null &&
      opening !== null &&
      opening.option !== null
    ) {
      markOption(
        runId,
        questionsOfRow(card.request.item.payload),
        opening.option,
      );
    }
  }, []);
  useLayoutEffect(() => markOpened(), [opening, markOpened]);

  return (
    <ThreadReplyContext.Provider value={replySender}>
      <ThreadContextReaderContext.Provider value={contextReader}>
        <ThreadBoardContext.Provider value={threadBoard}>
          <ThreadArchiveContext.Provider value={archiveOf}>
            <ThreadUnarchiveContext.Provider value={unarchiveOf}>
              <ThreadDoneDismissalsContext.Provider value={doneDismissals}>
                <ThreadFinishKeysContext.Provider value={finishKeys}>
                  <ManagerPane
                    {...pane}
                    chrome={store.chrome}
                    apis={apis}
                    handle={handle}
                    client={client}
                    board={rawBoard}
                    boardCards={boardCards}
                    now={now}
                    threadIdentities={threadIdentities}
                    threadReports={threadReports}
                    colorOfProject={colorOfProject}
                    pullRequests={pullRequests}
                    managerNotices={managerNotices}
                    waitingItems={waitingItems}
                    onOpenThread={goToThread}
                    onOpenMemoryConflicts={onOpenMemoryConflicts}
                  />
                  <ThreadOpenContext.Provider value={goToThread}>
                    <ThreadIdentityContext.Provider value={threadIdentities}>
                      <ThreadReportsContext.Provider value={threadReports}>
                        <WaitingItemsContext.Provider value={waitingItems}>
                          <MemoryOpenContext.Provider value={onOpenMemory}>
                            <KnowledgeOpenContext.Provider
                              value={onOpenKnowledge}>
                              <SettingsNoticesContext.Provider
                                value={noticeStore}>
                                <AttentionGallery
                                  open={opening !== null}
                                  startKey={opening?.key ?? null}
                                  onClose={() => store.opening.set(null)}
                                  onCleared={focusManagerRow}
                                  openedFrom={stackRect}
                                  cards={attention.cards}
                                  counts={attention.counts}
                                  loaded={attention.loaded}
                                  onRetry={
                                    failure === null ? undefined : retryInbox
                                  }
                                  phone={phone}
                                  error={
                                    failure ??
                                    (attention.cards.length > 0
                                      ? retryError
                                      : null)
                                  }
                                  renderCard={(card) => (
                                    <AttentionCardBody
                                      card={card}
                                      onAnswer={openRequests.answer}
                                      onRetry={retryThread}
                                    />
                                  )}
                                />
                              </SettingsNoticesContext.Provider>
                            </KnowledgeOpenContext.Provider>
                          </MemoryOpenContext.Provider>
                        </WaitingItemsContext.Provider>
                      </ThreadReportsContext.Provider>
                    </ThreadIdentityContext.Provider>
                  </ThreadOpenContext.Provider>
                  {archiveFlow.dialog}
                </ThreadFinishKeysContext.Provider>
              </ThreadDoneDismissalsContext.Provider>
            </ThreadUnarchiveContext.Provider>
          </ThreadArchiveContext.Provider>
        </ThreadBoardContext.Provider>
      </ThreadContextReaderContext.Provider>
    </ThreadReplyContext.Provider>
  );
}

const NO_RUNS: readonly never[] = [];

function stackRect(): DOMRect | null {
  const card = document.querySelector('[data-slot="inbox-stack-card"]');
  return card?.checkVisibility() === true ? card.getBoundingClientRect() : null;
}

/** Where the keyboard goes once the last card is dealt with. */
function focusManagerRow(): void {
  setTimeout(() =>
    document
      .querySelector<HTMLElement>('[data-slot="manager-row"] button')
      ?.focus({ preventScroll: true }),
  );
}

