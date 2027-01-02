import { useRef } from 'react';
import { createPortal } from 'react-dom';

import { MANAGER_TITLE } from '../command-center/card-view';
import { ErrorBanner } from '../components/error-banner';
import { SilentMachineContext } from '../components/stored-on';
import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { HeldSecondContext } from '../components/use-second-tick';
import { useWrittenRef } from '../components/use-written-ref';
import { isRemoteRuntime } from '../remote/remote-session';
import { stripMessageOf } from '../strip-failure';
import { BrowserColumn } from './browser/browser-column';
import { BrowserGrid } from './browser/browser-grid';
import { CallDetailHostContext } from './call-expanded';
import { ChatMetricsLoaderContext } from './chat-metrics';
import { ChatProviders } from './chat-providers';
import {
  KnownImageContext,
  LocalImageLoaderContext,
} from './local-image-loader';
import { machineIdOf } from './machine-places';
import { AttachmentLoaderContext } from './message-attachments';
import { OpenReviewCommentContext } from './review-message-card';
import { ChatDialogs } from './screen/chat-dialogs';
import { ChatListPane } from './screen/chat-list-pane';
import type { ChatsLater } from './screen/chats-later';
import type { ChatsScreen, ChatsScreenInput } from './screen/chats-screen';
import { INSPECTOR_COLUMN_PX } from './screen/chats-shared';
import { NewChatPane } from './screen/new-chat-pane';
import { PaneRoom } from './screen/pane-room';
import { SplitFurniture } from './screen/split-furniture';
import { ThreadInspectorPane } from './screen/thread-inspector-pane';
import { ThreadPane } from './screen/thread-pane';
import { useAgentFacts } from './screen/use-agent-facts';
import { useAgentRoster } from './screen/use-agent-roster';
import { useApprovalAnswers } from './screen/use-approval-answers';
import { useCallReveal } from './screen/use-call-reveal';
import { useChatCommands } from './screen/use-chat-commands';
import { useChatSections } from './screen/use-chat-sections';
import { useChatsPage } from './screen/use-chats-page';
import { useChatsShell } from './screen/use-chats-shell';
import { useComposerDrafts } from './screen/use-composer-drafts';
import { useComposerFolder } from './screen/use-composer-folder';
import { useComposerRecipient } from './screen/use-composer-recipient';
import { useComposerShelf } from './screen/use-composer-shelf';
import { useFollowUps } from './screen/use-follow-ups';
import { useInspectorPanel } from './screen/use-inspector-panel';
import { useNewChatChoices } from './screen/use-new-chat-choices';
import { useNewChatSetups } from './screen/use-new-chat-setups';
import { useNewTurn } from './screen/use-new-turn';
import { useOpenRun } from './screen/use-open-run';
import { usePaneSurface } from './screen/use-pane-surface';
import { useReaderPlace } from './screen/use-reader-place';
import { useRequestCardView } from './screen/use-request-card-view';
import { useRequestCards } from './screen/use-request-cards';
import { useRunActions } from './screen/use-run-actions';
import { useRunGroups } from './screen/use-run-groups';
import { useRunSettings } from './screen/use-run-settings';
import { useSkillMenu } from './screen/use-skill-menu';
import { useTeamSnapshot } from './screen/use-team-snapshot';
import { useThreadActivity } from './screen/use-thread-activity';
import { useThreadChanges } from './screen/use-thread-changes';
import { useThreadChips } from './screen/use-thread-chips';
import { useThreadComposer } from './screen/use-thread-composer';
import { useThreadGoals } from './screen/use-thread-goals';
import { useThreadLifecycle } from './screen/use-thread-lifecycle';
import { useThreadLoaders } from './screen/use-thread-loaders';
import { useThreadNotices } from './screen/use-thread-notices';
import { useThreadOpening } from './screen/use-thread-opening';
import { useThreadPages } from './screen/use-thread-pages';
import { useThreadProcesses } from './screen/use-thread-processes';
import { useThreadProgress } from './screen/use-thread-progress';
import { useThreadSearch } from './screen/use-thread-search';
import { useThreadSignIns } from './screen/use-thread-sign-ins';
import { useThreadVocabulary } from './screen/use-thread-vocabulary';
import { useThreadWork } from './screen/use-thread-work';
import { useTranscriptEntries } from './screen/use-transcript-entries';
import { useTranscriptScroll } from './screen/use-transcript-scroll';
import { useUnsentMessages } from './screen/use-unsent-messages';
import { useWindowFill } from './screen/use-window-fill';
import {
  halfPropsOf,
  hiddenPaneOf,
  isSplitLayout,
  PANE_PLACE,
  splitGridOf,
} from './split-pane';
import { ActiveHalfBar } from './split-parts';
import { runLabel } from './thread-row-parts';
import { CardBackedRequestsContext } from './transcript-item';
import { FileUploadContext } from './use-file-attach';
import { MinuteContext } from './use-minute-clock';
import { WaitingChat } from './waiting-conversation';

export type { ChatCommand } from './screen/chats-shared';

const NO_AWAITING_REPLY: ReadonlySet<string> = new Set();

function ChatsSurface({
  client,
  handle,
  active = true,
  openRunId = null,
  onRunOpened,
  processesRequest = null,
  onProcessesOpened,
  onActiveRunChange,
  onTitleChange,
  onOpenSettings,
  onOpenMemory,
  onOpenKnowledge,
  onOpenTeam,
  onOpenProject,
  onOpenAgent,
  onOpenManagerMessage,
  onToggleTerminal,
  onOpenAgentTerminal,
  terminalOpen = false,
  onFolderChange,
  onWaitingChange,
  onJumpToWaiting,
  inbox = null,
  managerOpen = false,
  onManagerOpenChange,
  managerSlotRef,
  terminalSlotRef,
  boardWaits,
  awaitingReplyRunIds = NO_AWAITING_REPLY,
  onDismissDecision,
  phoneHomeSignal = 0,
  chatSearchSignal = 0,
  listRefreshSignal = 0,
  command = null,
  firstLaunchAgent = null,
  firstLaunchAt = null,
  onFirstLaunchHandled,
  transcriptPageCap,
  hosted = null,
  split = null,
  openRunDraft = null,
}: ChatsScreenInput): React.JSX.Element {
  const screen: ChatsScreen = {
    client,
    handle,
    active,
    openRunId,
    onRunOpened,
    processesRequest,
    onProcessesOpened,
    onActiveRunChange,
    onTitleChange,
    onOpenSettings,
    onOpenMemory,
    onOpenKnowledge,
    onOpenTeam,
    onOpenProject,
    onOpenAgent,
    onOpenManagerMessage,
    onToggleTerminal,
    onOpenAgentTerminal,
    terminalOpen,
    onFolderChange,
    onWaitingChange,
    onJumpToWaiting,
    inbox,
    managerOpen,
    onManagerOpenChange,
    managerSlotRef,
    terminalSlotRef,
    boardWaits,
    awaitingReplyRunIds,
    onDismissDecision,
    phoneHomeSignal,
    chatSearchSignal,
    listRefreshSignal,
    command,
    firstLaunchAgent,
    firstLaunchAt,
    onFirstLaunchHandled,
    transcriptPageCap,
    hosted,
    split,
    openRunDraft,
  };
  const later = useRef<ChatsLater>(null as never);
  const shell = useChatsShell({ screen });
  const composerDrafts = useComposerDrafts({ screen, shell, later });
  const choices = useNewChatChoices({ screen, shell, composerDrafts });
  const place = useReaderPlace({ shell });
  const unsentParts = useUnsentMessages({
    screen,
    shell,
    composerDrafts,
    choices,
    later,
  });
  const openRun = useOpenRun({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    unsentParts,
    later,
  });
  const recipient = useComposerRecipient({
    screen,
    shell,
    composerDrafts,
    choices,
  });
  const runGroups = useRunGroups({ screen, shell, composerDrafts, openRun });
  const runActions = useRunActions({
    screen,
    shell,
    openRun,
    recipient,
    runGroups,
  });
  const agentFacts = useAgentFacts({
    screen,
    shell,
    choices,
    unsentParts,
    openRun,
  });
  const transcriptScroll = useTranscriptScroll({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    openRun,
    recipient,
    runGroups,
    agentFacts,
  });
  const threadSearch = useThreadSearch({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    openRun,
    transcriptScroll,
  });
  const composerFolder = useComposerFolder({
    shell,
    composerDrafts,
    choices,
    unsentParts,
    openRun,
    recipient,
    agentFacts,
    later,
  });
  const runSettings = useRunSettings({ shell, openRun, composerFolder });
  const loaders = useThreadLoaders({ screen, shell, openRun });
  const lifecycle = useThreadLifecycle({
    screen,
    shell,
    composerDrafts,
    choices,
    unsentParts,
    openRun,
    recipient,
    runGroups,
    runActions,
    agentFacts,
    composerFolder,
    later,
  });
  const newTurn = useNewTurn({
    screen,
    shell,
    composerDrafts,
    choices,
    unsentParts,
    openRun,
    recipient,
    composerFolder,
    lifecycle,
    later,
  });
  const followUps = useFollowUps({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    unsentParts,
    openRun,
    newTurn,
    later,
  });
  const approvalAnswers = useApprovalAnswers({
    screen,
    shell,
    composerDrafts,
    unsentParts,
    threadSearch,
    followUps,
  });
  const requestCards = useRequestCards({
    screen,
    shell,
    choices,
    openRun,
    runGroups,
    threadSearch,
    loaders,
    approvalAnswers,
  });
  const threadOpen = useThreadOpening({
    screen,
    shell,
    composerDrafts,
    place,
    unsentParts,
    openRun,
    runActions,
    agentFacts,
    threadSearch,
    composerFolder,
    loaders,
    followUps,
    requestCards,
  });
  const threadChanges = useThreadChanges({
    screen,
    shell,
    openRun,
    threadSearch,
    requestCards,
  });
  const vocabulary = useThreadVocabulary({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    unsentParts,
    openRun,
    recipient,
    runGroups,
    agentFacts,
    threadSearch,
    lifecycle,
    newTurn,
    threadOpen,
  });
  const newChatSetups = useNewChatSetups({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    unsentParts,
    openRun,
    recipient,
    agentFacts,
    composerFolder,
    lifecycle,
    vocabulary,
  });
  const skillMenu = useSkillMenu({ composerDrafts, place, vocabulary });
  const teamSnapshot = useTeamSnapshot({
    shell,
    choices,
    openRun,
    runGroups,
    agentFacts,
    threadSearch,
    composerFolder,
    threadOpen,
    vocabulary,
  });
  const threadActivity = useThreadActivity({
    openRun,
    runGroups,
    threadSearch,
    requestCards,
    threadOpen,
    vocabulary,
  });
  const requestCardView = useRequestCardView({
    screen,
    openRun,
    threadSearch,
    approvalAnswers,
    requestCards,
    vocabulary,
    teamSnapshot,
  });
  const entries = useTranscriptEntries({
    screen,
    shell,
    place,
    unsentParts,
    openRun,
    transcriptScroll,
    threadSearch,
    requestCards,
    requestCardView,
    threadOpen,
    threadActivity,
  });
  useWindowFill({ place, openRun, transcriptScroll, threadOpen, entries });
  const callReveal = useCallReveal({
    screen,
    shell,
    openRun,
    transcriptScroll,
    threadSearch,
    requestCards,
    threadOpen,
    teamSnapshot,
    threadActivity,
  });
  const inspector = useInspectorPanel({
    screen,
    shell,
    openRun,
    runActions,
    approvalAnswers,
    requestCards,
  });
  const progress = useThreadProgress({
    screen,
    shell,
    openRun,
    threadSearch,
    requestCards,
    threadOpen,
    threadChanges,
    inspector,
  });
  const processes = useThreadProcesses({
    screen,
    shell,
    choices,
    unsentParts,
    openRun,
    threadSearch,
    requestCards,
    threadOpen,
    vocabulary,
    threadActivity,
    callReveal,
  });
  const rosterParts = useAgentRoster({
    shell,
    openRun,
    runGroups,
    threadSearch,
    requestCards,
    threadOpen,
    vocabulary,
    teamSnapshot,
    threadActivity,
    callReveal,
    processes,
  });
  const goalParts = useThreadGoals({ shell, threadSearch, inspector });
  const threadWork = useThreadWork({
    screen,
    shell,
    openRun,
    threadSearch,
    requestCards,
    threadOpen,
    vocabulary,
    threadActivity,
    entries,
    callReveal,
    processes,
    rosterParts,
  });
  const threadPages = useThreadPages({
    screen,
    shell,
    openRun,
    threadSearch,
    requestCards,
    inspector,
    rosterParts,
  });
  const signInParts = useThreadSignIns({
    screen,
    shell,
    choices,
    openRun,
    threadSearch,
    requestCards,
    vocabulary,
    teamSnapshot,
    entries,
    threadPages,
  });
  const threadNotices = useThreadNotices({
    screen,
    shell,
    composerDrafts,
    choices,
    openRun,
    runGroups,
    threadSearch,
    requestCards,
    threadChanges,
    threadActivity,
  });
  const chatSections = useChatSections({
    screen,
    shell,
    choices,
    openRun,
    recipient,
    runGroups,
    runActions,
    lifecycle,
    threadChanges,
    threadNotices,
    callReveal,
  });
  const commands = useChatCommands({
    screen,
    shell,
    composerDrafts,
    choices,
    place,
    unsentParts,
    openRun,
    recipient,
    runGroups,
    runActions,
    threadSearch,
    composerFolder,
    lifecycle,
    vocabulary,
    newChatSetups,
    inspector,
    progress,
    rosterParts,
    goalParts,
    threadPages,
    chatSections,
  });
  const shelf = useComposerShelf({
    screen,
    shell,
    unsentParts,
    openRun,
    threadSearch,
    followUps,
    requestCards,
    threadOpen,
    threadChanges,
    vocabulary,
    teamSnapshot,
    threadActivity,
    callReveal,
    inspector,
    progress,
    processes,
    rosterParts,
    threadWork,
  });
  const threadComposer = useThreadComposer({
    screen,
    shell,
    composerDrafts,
    choices,
    openRun,
    recipient,
    runGroups,
    runActions,
    agentFacts,
    threadSearch,
    newTurn,
    followUps,
    requestCards,
    threadOpen,
    threadChanges,
    vocabulary,
    newChatSetups,
    teamSnapshot,
    inspector,
    processes,
    rosterParts,
    threadNotices,
    commands,
  });
  const chips = useThreadChips({
    screen,
    shell,
    choices,
    unsentParts,
    recipient,
    runActions,
    agentFacts,
    threadSearch,
    composerFolder,
    lifecycle,
    threadOpen,
    threadChanges,
    vocabulary,
    newChatSetups,
    threadActivity,
    callReveal,
    inspector,
    progress,
    threadWork,
    chatSections,
    commands,
    threadComposer,
    processes,
  });
  usePaneSurface({
    screen,
    shell,
    openRun,
    runActions,
    threadSearch,
    lifecycle,
    newChatSetups,
    callReveal,
    commands,
  });
  useWrittenRef(later, {
    setError: openRun.setError,
    runsRef: openRun.runsRef,
    newChatPlace: newChatSetups.newChatPlace,
    shownBox: lifecycle.shownBox,
    whenDrawn: threadOpen.whenDrawn,
    modelKind: vocabulary.modelKind,
    effortModel: vocabulary.effortModel,
    agentEfforts: vocabulary.agentEfforts,
    setOfferedPrompt: newChatSetups.setOfferedPrompt,
    git: vocabulary.git,
    suggestedReply: threadComposer.suggestedReply,
    cardWaits: requestCards.cardWaits,
  });
  const {
    isHosted,
    apis,
    taskReader,
    threadStartReader,
    threadContext,
    narrowViewport,
    phoneViewport,
    listPinned,
    listAutoHidden,
    listHiddenByUser,
    tabletViewport,
    pane,
  } = shell;
  const {
    activeRunId,
    callConversations,
    delegateConversations,
    liveText,
    liveStore,
    managerShown,
    error,
    setError,
    refreshRuns,
    runRowOf,
    runs,
  } = openRun;
  const { teamNames } = recipient;
  const { identities } = runGroups;
  const {
    applyRecommendations,
    keepRecommendations,
    measureRecommendations,
    applySystemRecommendations,
  } = runActions;
  const {
    openReviewComment,
    mark,
    activeRun,
    jumpToSeq,
    chatLocation,
    machine,
    machineSilentSince,
    placedAgentsApi,
  } = threadSearch;
  const {
    readLocalFile,
    loadMemory,
    loadKnowledge,
    loadAttachment,
    loadChatMetrics,
    loadMarkdownImage,
    knownImageOf,
  } = loaders;
  const { cardBacked, surfaceHost } = requestCards;
  const { resolveCallReading, callChannel, notSent } = threadOpen;
  const { runCommitMembers, runAgentsView } = vocabulary;
  const { memberSettingsOffer } = teamSnapshot;
  const { activeRunSettledAt } = threadActivity;
  const { approvalRequestBody } = entries;
  const { chatActions, callDetailHost } = callReveal;
  const {
    showAgentsPanel,
    listCollapsed,
    inspectorOpen,
    collapseList,
    restoreList,
    shutInspector,
  } = inspector;
  const { artifactSharing, pluginPagesKept } = progress;
  const { runningMonitors } = processes;
  const { runGoals } = goalParts;
  const {
    artifactUrl,
    artifactAnswers,
    browserEnabled,
    browserShown,
    browserTrack,
  } = threadPages;
  const { resolveSignIn, retryOffer, folderTrust } = signInParts;
  const { listWidth } = commands;
  const { namesAround, hostedChrome } = threadComposer;
  const titleOfRun = useLatestCallback(
    (runId: string): string => {
      const run = runRowOf(runId);
      return run === undefined ? 'Chat' : runLabel(run, teamNames, identities);
    },
    [runs, teamNames, identities],
  );
  /** The page is laid out by name: two halves, or the second pane alone on it. */
  const named = split !== null && isSplitLayout(split.state);
  /** What the second pane alone on the page shares with its browser. */
  const loneArea =
    split === null || split.width === 0
      ? null
      : split.width -
        (listCollapsed ? 0 : listWidth) -
        (showAgentsPanel ? INSPECTOR_COLUMN_PX : 0);
  const managerPane = named ? split.state.manager : null;
  const managerProps =
    managerPane === null ? {} : halfPropsOf(split, managerPane, MANAGER_TITLE);

  return (
    <SilentMachineContext.Provider
      value={machineSilentSince === null ? null : (machine?.name ?? null)}>
      <CardBackedRequestsContext.Provider value={cardBacked}>
        <OpenReviewCommentContext.Provider
          value={isHosted ? null : openReviewComment}>
          <FileUploadContext.Provider value={composerDrafts.uploadFile}>
            <ChatProviders
              namesAround={namesAround}
              folderMachineId={machineIdOf(chatLocation)}
              runCommitMembers={runCommitMembers}
              jumpMark={mark}
              signIn={
                machine === null || !isRemoteRuntime() ? resolveSignIn : null
              }
              retry={retryOffer}
              folderTrust={activeRun?.archivedAt ? null : folderTrust}
              memberSettings={memberSettingsOffer}
              runAgents={runAgentsView}
              callContext={resolveCallReading}
              approvalRequestBody={approvalRequestBody}
              callChannel={callChannel}
              artifactUrl={artifactUrl}
              artifactAnswers={artifactAnswers}
              artifactSharing={artifactSharing}
              readFile={readLocalFile}
              // What the reader folded and opened is remembered per THREAD — see
              // `thread-ui-memory.ts`.
              threadId={activeRunId}
              runSettledAt={activeRunSettledAt}
              callConversations={callConversations}
              delegateConversations={delegateConversations}
              liveText={liveText}
              liveStore={liveStore}
              applyRecommendations={applyRecommendations}
              keepRecommendations={keepRecommendations}
              measureRecommendations={measureRecommendations}
              applySystemRecommendations={applySystemRecommendations}
              notSent={notSent}
              chatActions={chatActions}
              loadMemory={loadMemory}
              loadKnowledge={loadKnowledge}
              lessonsApi={apis.lessons}
              lessonsKnowledgeApi={apis.knowledge}
              agentsApi={placedAgentsApi}
              transcriptJump={jumpToSeq}
              taskReader={taskReader}
              threadStartReader={threadStartReader}
              threadContext={threadContext}
              surfaceHost={surfaceHost}
              runningMonitors={runningMonitors}>
              <AttachmentLoaderContext.Provider value={loadAttachment}>
                <ChatMetricsLoaderContext.Provider value={loadChatMetrics}>
                  <LocalImageLoaderContext.Provider value={loadMarkdownImage}>
                    <KnownImageContext.Provider value={knownImageOf}>
                      <MinuteContext.Provider value={runGroups.minuteNow}>
                        <CallDetailHostContext.Provider value={callDetailHost}>
                          <BrowserGrid
                            runId={browserEnabled ? activeRunId : null}
                            offered={!isHosted && !isRemoteRuntime()}
                            isElsewhere={machineIdOf(chatLocation) !== null}
                            shown={
                              pane.ownsColumns && pane.focused && !pane.parked
                            }
                            onShowHalf={() => {
                              if (split !== null && activeRunId !== null) {
                                split.split.focus(split.id);
                              }
                            }}
                            gridRef={pane.ownsList ? split?.setGrid : undefined}
                            className={
                              split?.id === 'side'
                                ? 'contents'
                                : 'relative grid h-full'
                            }
                            // The list's width is shared with the shell: the title bar's
                            // divider is placed from it, so the band above ends exactly on
                            // this column's border rather than near it.
                            //
                            // At phone width there is ONE column, and the list and the
                            // pane beside it take turns in it as separate pages: the one
                            // not on show is `hidden`, which takes it out of the grid.
                            //
                            // `minmax(0,1fr)`, NOT bare `1fr`, same as the desktop
                            // columns below: a bare `fr` track's automatic minimum is
                            // `auto` (its content's min-content size), so one long
                            // unbreakable line — a user message with no spaces, a cwd
                            // path — grows the TRACK past the window instead of wrapping
                            // or clipping inside it, and that growth cascades up through
                            // every ancestor `flex`/`grid` box (each shares the identical
                            // `min-width: auto` default) until something wide enough
                            // absorbs it.
                            style={
                              split?.id === 'side'
                                ? undefined
                                : named
                                  ? splitGridOf(split.state, split.room, {
                                      shown: !listCollapsed,
                                      width: listWidth,
                                    })
                                  : {
                                      gridTemplateColumns: narrowViewport
                                        ? 'minmax(0,1fr)'
                                        : isHosted
                                          ? showAgentsPanel
                                            ? 'minmax(0,1fr) auto'
                                            : 'minmax(0,1fr)'
                                          : `${listCollapsed ? '' : `${listWidth}px `}minmax(0,1fr)${browserTrack}${showAgentsPanel ? ' auto' : ''}`,
                                    }
                            }>
                            {activeRunId !== null &&
                            !isHosted &&
                            !pane.pair &&
                            !narrowViewport ? (
                              <PaneRoom
                                page={split?.id === 'side' ? split.width : null}
                                runId={activeRunId}
                                inspectorOpen={inspectorOpen}
                                listWidth={listWidth}
                                listCollapsed={listCollapsed}
                                listPinned={listPinned}
                                listFoldedForRoom={
                                  listAutoHidden &&
                                  !listPinned &&
                                  !listHiddenByUser &&
                                  !tabletViewport
                                }
                                onCollapseList={collapseList}
                                onRestoreList={restoreList}
                                onShutInspector={shutInspector}
                              />
                            ) : null}
                            {/* On a phone the list is a PAGE of its own: hidden (and its
scroll position kept) while a thread or the composer is on
show, the whole screen otherwise. */}
                            {!pane.ownsList ? null : (
                              <ChatListPane
                                screen={screen}
                                shell={shell}
                                composerDrafts={composerDrafts}
                                choices={choices}
                                openRun={openRun}
                                runGroups={runGroups}
                                threadSearch={threadSearch}
                                lifecycle={lifecycle}
                                newChatSetups={newChatSetups}
                                inspector={inspector}
                                threadNotices={threadNotices}
                                chatSections={chatSections}
                                commands={commands}
                              />
                            )}

                            {!pane.ownsList ? null : (
                              <section
                                ref={managerSlotRef}
                                data-slot="manager-slot"
                                aria-label="Manager"
                                {...managerProps}
                                className={cn(
                                  'flex min-h-0 min-w-0 flex-col',
                                  managerPane !== null && 'relative',
                                  managerProps['data-half'] === 'right' &&
                                    'border-l border-border',
                                  (managerPane === null
                                    ? !managerShown
                                    : hiddenPaneOf(
                                        split!.state,
                                        split!.room,
                                      ) === managerPane) && 'hidden',
                                )}>
                                {managerPane !== null &&
                                pane.pair &&
                                managerPane === split?.state.active ? (
                                  <ActiveHalfBar />
                                ) : null}
                              </section>
                            )}
                            {split === null || !pane.ownsList ? null : (
                              <SplitFurniture
                                split={split}
                                runGroups={runGroups}
                                titleOf={titleOfRun}
                                asks={threadNotices.owesRun}
                                managerAsks={threadNotices.managerAsks}
                                terminalSlotRef={terminalSlotRef}
                                listShown={!listCollapsed}
                              />
                            )}
                            {/* Only the open thread's clocks stand with its silent machine. */}
                            <HeldSecondContext.Provider
                              value={
                                machineSilentSince === null
                                  ? null
                                  : Date.parse(machineSilentSince)
                              }>
                              {activeRunId === null &&
                              isHosted &&
                              phoneViewport &&
                              hosted?.hideHeader !== true &&
                              error === null ? (
                                <section
                                  data-slot="hosted-thread-opening"
                                  className="flex min-h-0 flex-col">
                                  <WaitingChat
                                    title={hosted?.title}
                                    onBack={hostedChrome.onBack}
                                    waiting={hostedChrome.waiting}
                                  />
                                </section>
                              ) : activeRunId === null && isHosted ? (
                                <section
                                  data-slot="hosted-thread-opening"
                                  className="flex min-h-0 flex-col items-center justify-center gap-3 p-4 text-sm text-muted-foreground">
                                  {error === null ? (
                                    <span
                                      role="status"
                                      className="flex items-center gap-2">
                                      <Spinner />
                                      Opening the chat…
                                    </span>
                                  ) : (
                                    <ErrorBanner
                                      className="w-full max-w-xl"
                                      message={stripMessageOf(error).message}
                                      detail={stripMessageOf(error).detail}
                                      action={
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          className="shrink-0"
                                          onClick={() => {
                                            setError(null);
                                            refreshRuns();
                                          }}>
                                          Try again
                                        </Button>
                                      }
                                      onDismiss={() => setError(null)}
                                    />
                                  )}
                                </section>
                              ) : activeRunId === null ? (
                                pane.parked ? null : (
                                  <NewChatPane
                                    screen={screen}
                                    shell={shell}
                                    composerDrafts={composerDrafts}
                                    choices={choices}
                                    place={place}
                                    unsentParts={unsentParts}
                                    openRun={openRun}
                                    recipient={recipient}
                                    composerFolder={composerFolder}
                                    newTurn={newTurn}
                                    vocabulary={vocabulary}
                                    newChatSetups={newChatSetups}
                                    skillMenu={skillMenu}
                                    inspector={inspector}
                                    commands={commands}
                                    threadComposer={threadComposer}
                                    chips={chips}
                                  />
                                )
                              ) : (
                                <ThreadPane
                                  screen={screen}
                                  shell={shell}
                                  composerDrafts={composerDrafts}
                                  choices={choices}
                                  place={place}
                                  openRun={openRun}
                                  runGroups={runGroups}
                                  agentFacts={agentFacts}
                                  transcriptScroll={transcriptScroll}
                                  threadSearch={threadSearch}
                                  runSettings={runSettings}
                                  loaders={loaders}
                                  lifecycle={lifecycle}
                                  followUps={followUps}
                                  requestCards={requestCards}
                                  threadOpen={threadOpen}
                                  threadChanges={threadChanges}
                                  vocabulary={vocabulary}
                                  skillMenu={skillMenu}
                                  teamSnapshot={teamSnapshot}
                                  threadActivity={threadActivity}
                                  entries={entries}
                                  callReveal={callReveal}
                                  inspector={inspector}
                                  progress={progress}
                                  processes={processes}
                                  goalParts={goalParts}
                                  threadWork={threadWork}
                                  threadPages={threadPages}
                                  signInParts={signInParts}
                                  threadNotices={threadNotices}
                                  commands={commands}
                                  shelf={shelf}
                                  threadComposer={threadComposer}
                                  chips={chips}
                                  activeRunId={activeRunId}
                                />
                              )}

                              {browserShown ? (
                                <BrowserColumn
                                  page={
                                    named
                                      ? {
                                          area: pane.pair
                                            ? split.room.area
                                            : loneArea,
                                          place: PANE_PLACE.browser,
                                        }
                                      : null
                                  }
                                  reserve={
                                    pane.pair ? split?.room.reserve : undefined
                                  }
                                  key={`browser:${activeRunId}`}
                                  narrow={narrowViewport}
                                  chatTitle={
                                    activeRun
                                      ? runLabel(
                                          activeRun,
                                          teamNames,
                                          identities,
                                        )
                                      : 'Chat'
                                  }
                                />
                              ) : null}

                              {(inspectorOpen || pluginPagesKept) &&
                              activeRun &&
                              runGoals !== undefined ? (
                                <ThreadInspectorPane
                                  screen={screen}
                                  shell={shell}
                                  runGroups={runGroups}
                                  agentFacts={agentFacts}
                                  transcriptScroll={transcriptScroll}
                                  threadSearch={threadSearch}
                                  requestCards={requestCards}
                                  threadOpen={threadOpen}
                                  threadChanges={threadChanges}
                                  vocabulary={vocabulary}
                                  teamSnapshot={teamSnapshot}
                                  threadActivity={threadActivity}
                                  callReveal={callReveal}
                                  inspector={inspector}
                                  progress={progress}
                                  processes={processes}
                                  rosterParts={rosterParts}
                                  goalParts={goalParts}
                                  threadWork={threadWork}
                                  threadPages={threadPages}
                                  signInParts={signInParts}
                                  commands={commands}
                                  shelf={shelf}
                                  threadComposer={threadComposer}
                                  chips={chips}
                                  activeRun={activeRun}
                                  runGoals={runGoals}
                                />
                              ) : null}

                              <ChatDialogs
                                screen={screen}
                                shell={shell}
                                choices={choices}
                                place={place}
                                unsentParts={unsentParts}
                                openRun={openRun}
                                recipient={recipient}
                                runGroups={runGroups}
                                runActions={runActions}
                                agentFacts={agentFacts}
                                threadSearch={threadSearch}
                                loaders={loaders}
                                lifecycle={lifecycle}
                                requestCards={requestCards}
                                threadChanges={threadChanges}
                                newChatSetups={newChatSetups}
                                teamSnapshot={teamSnapshot}
                                callReveal={callReveal}
                                inspector={inspector}
                                progress={progress}
                                processes={processes}
                                rosterParts={rosterParts}
                                threadWork={threadWork}
                                threadPages={threadPages}
                                threadNotices={threadNotices}
                                chatSections={chatSections}
                                shelf={shelf}
                                threadComposer={threadComposer}
                              />
                            </HeldSecondContext.Provider>
                          </BrowserGrid>
                        </CallDetailHostContext.Provider>
                      </MinuteContext.Provider>
                    </KnownImageContext.Provider>
                  </LocalImageLoaderContext.Provider>
                </ChatMetricsLoaderContext.Provider>
              </AttachmentLoaderContext.Provider>
            </ChatProviders>
          </FileUploadContext.Provider>
        </OpenReviewCommentContext.Provider>
      </CardBackedRequestsContext.Provider>
    </SilentMachineContext.Provider>
  );
}

/** The Chats page on a Mac, where a second chat can stand beside the first. */
function ChatsPage(props: ChatsScreenInput): React.JSX.Element {
  const { main, side, host } = useChatsPage(props);
  return (
    <>
      <ChatsSurface {...main} />
      {side === null
        ? null
        : createPortal(<ChatsSurface key="side" {...side} />, host)}
    </>
  );
}

export function Chats(props: ChatsScreenInput): React.JSX.Element {
  // A hosted conversation and a paired device hold one chat.
  return props.hosted || isRemoteRuntime() ? (
    <ChatsSurface {...props} />
  ) : (
    <ChatsPage {...props} />
  );
}
