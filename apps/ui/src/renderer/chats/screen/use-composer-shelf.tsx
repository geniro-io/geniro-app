import { useEffect, useMemo } from 'react';

import { ChatActionChips } from '../action-chip';
import {
  ComposerLine,
  ComposerShelf,
  FolderChangesChip,
  type PullRequestGroup,
  ResetWakeChip,
  RunningMonitorChips,
  TaskListChip,
  ThreadPullRequestChips,
} from '../composer-shelf';
import {
  conversationWorkByCall,
  conversationWorkOf,
} from '../conversation-work';
import type { ConversationWorkSource } from '../conversation-work-chips';
import { followUpDelivery } from '../follow-up-delivery';
import { MachineLine } from '../machine-line';
import type { MonitorGroup } from '../monitor-list';
import { ManagerPermissionChip } from '../permission-chip';
import { PluginStrip } from '../plugin-strip';
import { goesByItself } from '../queued-message-store';
import {
  DUE_ONCE_EDITED_NOTE,
  QueuedStrip,
  QueueSummary,
} from '../queued-strip';
import { callEndedPerDaemon } from '../run-state-readouts';
import { isSettledRunStatus, isWorkingFilterStatus } from '../run-status';
import { workingCallBlocks } from '../transcript-groups';
import { type WorkingAgentRow, workingAgentRows } from '../working-agents';
import { WorkingAgentsChip } from '../working-agents-chip';
import { WorkingThreadsChip } from '../working-threads-card';
import type { ChatsScreen } from './chats-screen';
import type { AgentRosterPart } from './use-agent-roster';
import type { CallRevealPart } from './use-call-reveal';
import type { ChatsShellPart } from './use-chats-shell';
import type { FollowUpsPart } from './use-follow-ups';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadActivityPart } from './use-thread-activity';
import type { ThreadChangesPart } from './use-thread-changes';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { ThreadProcessesPart } from './use-thread-processes';
import type { ThreadProgressPart } from './use-thread-progress';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { ThreadWorkPart } from './use-thread-work';
import type { UnsentMessagesPart } from './use-unsent-messages';

/** The shelf over the composer: agents at work, monitors, pull requests, queued messages. */
export function useComposerShelf({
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
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  unsentParts: UnsentMessagesPart;
  openRun: OpenRunPart;
  threadSearch: ThreadSearchPart;
  followUps: FollowUpsPart;
  requestCards: RequestCardsPart;
  threadOpen: ThreadOpeningPart;
  threadChanges: ThreadChangesPart;
  vocabulary: ThreadVocabularyPart;
  teamSnapshot: TeamSnapshotPart;
  threadActivity: ThreadActivityPart;
  callReveal: CallRevealPart;
  inspector: InspectorPanelPart;
  progress: ThreadProgressPart;
  processes: ThreadProcessesPart;
  rosterParts: AgentRosterPart;
  threadWork: ThreadWorkPart;
}) {
  const { hosted, client } = screen;
  const { chatApi, isHosted } = shell;
  const { pausedQueues, postingIds, steerOutcomes, messageQueue } = unsentParts;
  const { activeRunId, streaming, parkedFactsOf } = openRun;
  const {
    activeRun,
    machineLine,
    callPopup,
    activeTeamId,
    setCallPopup,
    openChatChanges,
  } = threadSearch;
  const { cancellingResetWakes, cancelResetWakes } = followUps;
  const { runState, managerChat, cardWaits } = requestCards;
  const { durableEntries, callClocks } = threadOpen;
  const {
    openedByActiveThread,
    changesReading,
    activeRunOutcomes,
    pullRequestFixing,
    openShelfPullRequests,
  } = threadChanges;
  const { queueRows, landing, runLead } = vocabulary;
  const { nodeMeta, steerUnavailableReason, steerInterrupts, resetWakes } =
    teamSnapshot;
  const { stateCalls, callChains, tasksByAgent, activeRunStatus } =
    threadActivity;
  const { callBlockIndex, chatActions, askedAgent, openAskedAgent } =
    callReveal;
  const { openNotes } = inspector;
  const { teamNotes, threadPlugins, pluginsOffline, openPlugin } = progress;
  const {
    handleKillShell,
    handleStopMonitor,
    reviewCounts,
    review,
    openRosterReview,
  } = processes;
  const { agents } = rosterParts;
  const {
    shellsByAgent,
    shelfAgentName,
    setOpenShell,
    openSubagentById,
    sidePanelLive,
  } = threadWork;

  // A chat page's own back, the way a messenger's thread has one — asked for
  // beside the tab bar, which stays on screen under it.
  const teamId = activeRun?.teamId ?? null;
  const runSettled = activeRun !== null && isSettledRunStatus(activeRun.status);
  const departedMembers = activeRun?.departedMembers;
  /**
   * The team run's agents, one row per conversation, for the agents chip on
   * the shelf. Which calls ever ran is the daemon's, over the whole run; the
   * window only says what has moved since it read them.
   */
  const startedAgents = useMemo((): WorkingAgentRow[] => {
    if (teamId === null) {
      return [];
    }
    // A card open on a page that holds its start and not its end is over by
    // the daemon's word once every call it holds is (`callEndedPerDaemon`).
    const open = workingCallBlocks(
      durableEntries,
      (callId) => callEndedPerDaemon(stateCalls, runState, callId) !== null,
    );
    return workingAgentRows({
      calls: runState.calls,
      chains: callChains,
      blocks: { open, drawn: new Set(callBlockIndex.keys()) },
      runSettled,
      nodes: nodeMeta,
      clocks: callClocks,
      shells: runState.shells,
      departedMembers,
    });
  }, [
    teamId,
    runSettled,
    departedMembers,
    durableEntries,
    callBlockIndex,
    callChains,
    nodeMeta,
    runState,
    stateCalls,
    callClocks,
  ]);
  useEffect(() => {
    if (
      askedAgent === null ||
      askedAgent.runId !== activeRunId ||
      !runState.calls.some(({ callId }) => callId === askedAgent.callId)
    ) {
      return;
    }
    const row = startedAgents.find(({ callIds }) =>
      callIds.includes(askedAgent.callId),
    );
    if (row !== undefined) {
      openAskedAgent(row);
    }
  }, [askedAgent, activeRunId, runState.calls, startedAgents, openAskedAgent]);
  /** The open popup's conversation as it stands now, its state included. */
  const callPopupRow = useMemo(
    () =>
      callPopup === null
        ? null
        : (startedAgents.find(
            (row) => row.conversationId === callPopup.row.conversationId,
          ) ?? callPopup.row),
    [callPopup, startedAgents],
  );
  const startedAgentsWork = useMemo((): ConversationWorkSource => {
    const byCall = conversationWorkByCall({
      agents,
      shellsByAgent,
      monitors: runState.monitors,
      tasksByAgent,
      notes: teamNotes,
      actions: chatActions.actions,
    });
    return {
      of: (callIds) => conversationWorkOf(byCall, callIds),
      agentName: shelfAgentName,
      phases: chatActions.phases,
      onPressAction: chatActions.press,
      onDismissAction: chatActions.dismiss,
      onOpenNote: (seq) => openNotes(seq),
      onOpenShell: setOpenShell,
      onKillShell: handleKillShell,
      onStopMonitor: handleStopMonitor,
      onOpenSubagent: openSubagentById,
    };
  }, [
    agents,
    shellsByAgent,
    runState.monitors,
    tasksByAgent,
    teamNotes,
    chatActions,
    shelfAgentName,
    openNotes,
    handleKillShell,
    handleStopMonitor,
    openSubagentById,
    setOpenShell,
  ]);
  // The shelf of what this thread has produced — its own row directly above
  // the composer, or, while messages are queued, the leading half of the
  // queue's header line (see the `QueuedStrip` call below). One element for
  // both places, so the two cannot drift.
  //
  // Its own shelf rather than more chips in the composer's row: that row
  // deliberately does not wrap, and a pull-request title is user data of any
  // length — it would take width from the folder and branch chips every time.
  //
  // ONLY what this thread OPENED. The branch's own pull request used to fill
  // this space for a thread that opened none, and it was wrong twice over: the
  // shelf says "what this conversation produced", and a checkout routinely sits
  // on a branch whose pull request somebody else opened. That list keeps its
  // own captioned section in the panel, where it is named as the branch's.
  //
  // The provider, because the shelf is a SIBLING subtree of the transcript and
  // inherits none of its context — the same trap the sub-agent detail dialog
  // fell into. Without it a team whose call never returned reads `running`
  // on the chip for the life of the chat, and the chip's whole point is that it
  // goes away.
  const shelfRoster = hosted?.shelfRoster;
  const ownShelfGroupId = activeRunId ?? 'own';
  const shelfMonitorGroups: readonly MonitorGroup[] | undefined =
    shelfRoster === undefined
      ? undefined
      : [
          {
            id: ownShelfGroupId,
            name: shelfRoster.ownName,
            monitors: runState.monitors,
            onStop: handleStopMonitor,
          },
          ...shelfRoster.monitors,
        ];
  const shelfPullRequestGroups: readonly PullRequestGroup[] | undefined =
    shelfRoster === undefined
      ? undefined
      : [
          {
            id: ownShelfGroupId,
            name: shelfRoster.ownName,
            results: openedByActiveThread,
            teamRun: activeTeamId !== null,
          },
          ...shelfRoster.pullRequests,
        ];
  // Closing the editor sends its message at once, by the rule `agentBusy` answers.
  const onClose =
    activeRunId !== null && messageQueue.heldByEditor.has(activeRunId)
      ? followUpDelivery({
          ...parkedFactsOf(activeRunId, streaming),
          queued: true,
          cardWaits,
        })
      : null;
  const dueOnceEdited = onClose?.action === 'queue' && onClose.kickDrain;
  const queueAdvances = streaming || dueOnceEdited;
  const queuedRows =
    queueRows.length === 0 ? undefined : (
      <QueuedStrip
        key={activeRunId}
        owner={activeRunId ?? ''}
        messages={queueRows}
        paused={activeRun ? pausedQueues.has(activeRun.id) : false}
        turnInFlight={streaming}
        advancing={queueAdvances}
        dueOnceEdited={dueOnceEdited}
        awaitsAnswer={cardWaits}
        postingIds={
          landing.length === 0
            ? postingIds
            : new Set([...postingIds, ...landing.map(({ id }) => id)])
        }
        steerUnavailableReason={steerUnavailableReason}
        steerInterrupts={steerInterrupts}
        steerOutcomes={steerOutcomes}
        onEdit={messageQueue.edit}
        onRemove={messageQueue.remove}
        onReorder={messageQueue.reorder}
        onSteer={(id) => void messageQueue.steer(id)}
      />
    );
  const queueSummary = (
    <QueueSummary
      count={queueRows.length}
      paused={activeRun ? pausedQueues.has(activeRun.id) : false}
      advancing={queueAdvances}
      flowingNote={dueOnceEdited ? DUE_ONCE_EDITED_NOTE : undefined}
      awaitsAnswer={cardWaits}
      onTogglePause={
        queueRows.some(goesByItself)
          ? () => messageQueue.togglePause(activeRunId ?? undefined)
          : null
      }
    />
  );
  const composerShelf = (
    <ComposerShelf
      pinned={
        activeRun?.teamId ? (
          <WorkingAgentsChip
            rows={startedAgents}
            leadId={runLead}
            runWorking={isWorkingFilterStatus(activeRunStatus)}
            runId={activeRun.id}
            api={chatApi}
            client={client}
            work={startedAgentsWork}
            onOpenConversation={(row) => setCallPopup({ row, target: null })}
          />
        ) : undefined
      }>
      {shelfRoster?.permissions === undefined ? null : (
        <ManagerPermissionChip
          {...shelfRoster.permissions}
          client={client}
          onOpenThread={hosted?.onOpenThread}
        />
      )}
      {hosted?.workingThreads === undefined ? null : (
        <WorkingThreadsChip
          threads={hosted.workingThreads}
          onOpenThread={hosted.onOpenThread}
        />
      )}
      <TaskListChip
        done={sidePanelLive.tasks.done}
        total={sidePanelLive.tasks.total}
        tasks={sidePanelLive.taskRows}
        groups={activeRun?.teamId ? sidePanelLive.taskGroups : undefined}
        // The run's own liveness, not the list's: an unfinished step on a
        // settled chat is one nothing is advancing.
        live={activeRunStatus === 'running'}
      />
      <FolderChangesChip
        reading={changesReading}
        comments={reviewCounts}
        reviewWaiting={review.sending === 'waiting'}
        onOpen={openChatChanges}
      />
      <ThreadPullRequestChips
        results={openedByActiveThread}
        outcomes={activeRunOutcomes.newest}
        groups={shelfPullRequestGroups}
        fixing={
          shelfPullRequestGroups === undefined ? pullRequestFixing : undefined
        }
        onOpen={openShelfPullRequests}
        onReview={
          shelfPullRequestGroups === undefined ? undefined : openRosterReview
        }
      />
      <RunningMonitorChips
        monitors={runState.monitors}
        agentNameOf={teamId === null ? undefined : shelfAgentName}
        onStop={handleStopMonitor}
        groups={shelfMonitorGroups}
        onOpen={shelfRoster?.refreshMonitors}
      />
    </ComposerShelf>
  );
  const pluginStrip =
    activeRun === null || (isHosted && !managerChat) ? null : (
      <PluginStrip
        key={activeRun.id}
        parts={threadPlugins.parts}
        known={threadPlugins.known}
        reading={threadPlugins.reading}
        folder={activeRun.cwd}
        offline={pluginsOffline}
        onOpen={openPlugin}
      />
    );
  const waitingWakes = resetWakes ?? [];
  const composerLine =
    machineLine === null &&
    chatActions.actions.length === 0 &&
    waitingWakes.length === 0 &&
    queueRows.length === 0 ? null : (
      <ComposerLine>
        {machineLine === null ? null : <MachineLine>{machineLine}</MachineLine>}
        <ResetWakeChip
          wakes={waitingWakes}
          cancelling={cancellingResetWakes}
          onCancel={() => activeRunId && cancelResetWakes(activeRunId)}
        />
        <ChatActionChips
          actions={chatActions.actions}
          phases={chatActions.phases}
          onPress={chatActions.press}
          onDismiss={chatActions.dismiss}
        />
        {queueSummary}
      </ComposerLine>
    );

  return {
    pluginStrip,
    composerLine,
    composerShelf,
    queuedRows,
    startedAgents,
    startedAgentsWork,
    callPopupRow,
  };
}

export type ComposerShelfPart = ReturnType<typeof useComposerShelf>;
