import { ConfirmDialog } from '../../components/confirm-dialog';
import { Dialog } from '../../components/ui/dialog';
import { FolderHostContext, folderHostOf } from '../../folder-host';
import { isGuestDevice } from '../../remote/remote-session';
import { currentRunSettings } from '../../run-settings';
import { RunPopups } from '../agents-panel';
import { AnalyzeThreadDialog } from '../analyze-thread-dialog';
import { useBringCode } from '../bring-code';
import { CallConversationDialog } from '../call-conversation-dialog';
import { ChangesReviewDialog } from '../changes-review-dialog';
import { GlobalChatSearchDialog } from '../global-chat-search-dialog';
import { PluginDialogs } from '../plugin-dialogs';
import { PluginPageDialog } from '../plugin-page-dialog';
import { RenameChatDialog } from '../rename-chat-dialog';
import { RunConfigPicker } from '../run-config-picker';
import { SessionPicker } from '../session-picker';
import { ShellOutputDialog } from '../shell-output-dialog';
import { shellStopText } from '../shell-stop';
import { SubagentDetail } from '../subagent-block';
import { isSavedTeamThread, runLabel } from '../thread-row-parts';
import { subagentNamed, subagentTitle } from '../transcript-groups';
import type { ChatsScreen } from './chats-screen';
import type { AgentFactsPart } from './use-agent-facts';
import type { AgentRosterPart } from './use-agent-roster';
import type { CallRevealPart } from './use-call-reveal';
import type { ChatSectionsPart } from './use-chat-sections';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerRecipientPart } from './use-composer-recipient';
import type { ComposerShelfPart } from './use-composer-shelf';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { NewChatSetupsPart } from './use-new-chat-setups';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { RequestCardsPart } from './use-request-cards';
import type { RunActionsPart } from './use-run-actions';
import type { RunGroupsPart } from './use-run-groups';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadChangesPart } from './use-thread-changes';
import type { ThreadComposerPart } from './use-thread-composer';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadLoadersPart } from './use-thread-loaders';
import type { ThreadNoticesPart } from './use-thread-notices';
import type { ThreadPagesPart } from './use-thread-pages';
import type { ThreadProcessesPart } from './use-thread-processes';
import type { ThreadProgressPart } from './use-thread-progress';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadWorkPart } from './use-thread-work';
import type { UnsentMessagesPart } from './use-unsent-messages';

const noRosterRefresh = (): void => {};

/** Every dialog the screen opens. */
export function ChatDialogs({
  screen,
  shell,
  choices,
  place,
  unsentParts,
  openRun,
  recipient,
  runGroups,
  runActions,
  agentFacts,
  threadSearch,
  loaders,
  lifecycle,
  requestCards,
  threadChanges,
  newChatSetups,
  teamSnapshot,
  callReveal,
  inspector,
  progress,
  processes,
  rosterParts,
  threadWork,
  threadPages,
  threadNotices,
  chatSections,
  shelf,
  threadComposer,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  unsentParts: UnsentMessagesPart;
  openRun: OpenRunPart;
  recipient: ComposerRecipientPart;
  runGroups: RunGroupsPart;
  runActions: RunActionsPart;
  agentFacts: AgentFactsPart;
  threadSearch: ThreadSearchPart;
  loaders: ThreadLoadersPart;
  lifecycle: ThreadLifecyclePart;
  requestCards: RequestCardsPart;
  threadChanges: ThreadChangesPart;
  newChatSetups: NewChatSetupsPart;
  teamSnapshot: TeamSnapshotPart;
  callReveal: CallRevealPart;
  inspector: InspectorPanelPart;
  progress: ThreadProgressPart;
  processes: ThreadProcessesPart;
  rosterParts: AgentRosterPart;
  threadWork: ThreadWorkPart;
  threadPages: ThreadPagesPart;
  threadNotices: ThreadNoticesPart;
  chatSections: ChatSectionsPart;
  shelf: ComposerShelfPart;
  threadComposer: ThreadComposerPart;
}): React.JSX.Element {
  const { client, split } = screen;
  const { apis, chatApi, agentsApi, projects, setRenaming } = shell;
  const {
    runConfigPickerOpen,
    runConfigPickerMode,
    runConfigs,
    runConfigsLoaded,
    savedAgents,
    teams,
    cliDetections,
    recentFolders,
    recentConfigDirsByAgent,
    configProfiles,
    setRunConfigPickerOpen,
    agentKind,
    configDirs,
    models,
    efforts,
    contextWindows,
    autoCompactPercent,
    modelParameters,
    sessionPickerOpen,
    sessionAgent,
    setSessionAgent,
    sessionQueryAsked,
    sessionQuery,
    sessionListing,
    sessionsLoading,
    sessionsError,
    resumingSessionId,
    setSessionsAsk,
    setSessionPickerOpen,
    fullTeamNames,
  } = choices;
  const { collapseToolSteps } = place;
  const { subagentCancelAsk, answerCancelAsk } = unsentParts;
  const { activeRunId, handleActivateRun, liveText } = openRun;
  const { teamNames } = recipient;
  const {
    identities,
    deletingGroup,
    deleteGroupBusy,
    deleteGroupError,
    setDeletingGroup,
    confirmDeleteGroup,
    releasedChats,
    handleRenameRun,
  } = runGroups;
  const {
    deleting,
    deleteBusy,
    deleteError,
    setDeleting,
    analysisSetup,
    setAnalysisSetup,
    setAnalysisGeneration,
  } = runActions;
  const {
    capabilities,
    capabilitiesLoading,
    approvalCapabilityFor,
    configDirReasonFor,
    sessionProfileDirs,
  } = agentFacts;
  const {
    activeRun,
    jumpToSeq,
    callPopup,
    globalSearchOpen,
    setGlobalSearchOpen,
    openGlobalSearchHit,
    changesOpen,
    reviewFocus,
    closeChatChanges,
    folderHost,
  } = threadSearch;
  const { loadShellOutput } = loaders;
  const { archiveDialog, confirmDelete, resumeSession, deletingCopyWords } =
    lifecycle;
  const { chatAgentName, runState } = requestCards;
  const {
    activeMerge,
    chatChanges,
    changesPlan,
    changesReading,
    readChangesNow,
  } = threadChanges;
  const {
    captureCurrentRunConfig,
    startFromSetup,
    saveRunConfig,
    deleteRunConfig,
    reorderRunConfigs,
  } = newChatSetups;
  const { nodeMeta } = teamSnapshot;
  const { closeCallPopup, showCallPopupInChat } = callReveal;
  const { runPopupShown, closeRunPopup } = inspector;
  const {
    threadPlugins,
    pluginLargeShown,
    pluginsOffline,
    setPluginFile,
    openPluginSettings,
    setPluginLarge,
    pluginFile,
  } = progress;
  const {
    stopShell,
    rosterReview,
    rosterReviewPlan,
    rosterReviewComments,
    setRosterReview,
    review,
  } = processes;
  const { waterfallPeople } = rosterParts;
  const {
    detailSubagent,
    setDetailSubagentId,
    openShell,
    setOpenShell,
    stopOpenShell,
  } = threadWork;
  const { runWaterfall, runProcesses, namedProcesses } = threadPages;
  const shownShell = openShell && namedProcesses.reopened(openShell);
  const { sidebarRunStatus } = threadNotices;
  const { renamedRun } = chatSections;
  const { callPopupRow, startedAgentsWork } = shelf;
  const { openThreadLabel } = threadComposer;
  const bringCode = useBringCode(apis.machines, activeRun ?? null);
  return (
    <>
      {threadPlugins.readers}
      {pluginLargeShown === null ? null : (
        <PluginPageDialog
          block={pluginLargeShown.block}
          runs={pluginLargeShown.part.runs}
          project={
            pluginLargeShown.part.id === null
              ? null
              : pluginLargeShown.part.heading
          }
          notice={pluginLargeShown.part.notice}
          api={apis.plugins}
          offline={pluginsOffline}
          onOpenFile={setPluginFile}
          onStale={pluginLargeShown.part.refresh}
          onOpenSettings={openPluginSettings}
          onClose={() => setPluginLarge(null)}
        />
      )}

      <PluginDialogs
        file={pluginFile}
        api={apis.plugins}
        onChange={setPluginFile}
      />

      {activeRun ? (
        <RunPopups
          popup={runPopupShown}
          onClose={closeRunPopup}
          waterfall={runWaterfall}
          waterfallSubtitle={runLabel(activeRun, teamNames, identities)}
          people={waterfallPeople}
          processes={runProcesses}
          onJump={jumpToSeq}
        />
      ) : null}

      <Dialog
        open={detailSubagent !== null}
        onClose={() => setDetailSubagentId(null)}
        title={
          // The category prefix is dropped for a delegate that has no
          // name of its own, because the fallback title already opens
          // with it — reported as the title reading
          // `Sub-agent · sub-agent`, which names nothing twice.
          detailSubagent
            ? subagentNamed(detailSubagent)
              ? `Sub-agent · ${subagentTitle(detailSubagent)}`
              : subagentTitle(detailSubagent)
            : 'Sub-agent'
        }
        className="max-w-2xl">
        {detailSubagent ? (
          // The dialog is a SIBLING subtree of the transcript, so it
          // inherits none of the transcript's providers. Without this it
          // read the context default (`false`) and drew a pulsing "is
          // working…" for a delegate the block behind it correctly
          // showed as stopped — the original bug, surviving on the new
          // surface.
          <SubagentDetail
            block={detailSubagent}
            nodes={nodeMeta}
            chatAgentName={chatAgentName}
          />
        ) : null}
      </Dialog>

      <CallConversationDialog
        row={callPopupRow}
        target={callPopup?.target ?? null}
        onClose={closeCallPopup}
        runId={activeRunId ?? ''}
        api={chatApi}
        client={client}
        nodes={nodeMeta}
        chatAgentName={chatAgentName}
        delegateState={runState}
        collapseToolSteps={collapseToolSteps}
        onShowInChat={showCallPopupInChat}
        work={startedAgentsWork}
        liveText={liveText}
      />

      <ShellOutputDialog
        shell={shownShell}
        onClose={() => setOpenShell(null)}
        load={loadShellOutput}
        onStop={
          shownShell === null
            ? undefined
            : async () => {
                const failure = await stopOpenShell(shownShell.id, () =>
                  stopShell(shownShell),
                );
                return failure === null ? null : shellStopText(failure);
              }
        }
      />

      <ConfirmDialog
        open={
          subagentCancelAsk !== null &&
          (split === null || subagentCancelAsk.runId === activeRunId)
        }
        title="Send now and stop the sub-agents?"
        confirmLabel="Stop them and send"
        busyLabel="Sending…"
        onCancel={() => answerCancelAsk(false)}
        onConfirm={() => answerCancelAsk(true)}>
        {subagentCancelAsk?.detail ??
          'Sending this now cancels the sub-agents still running, and whatever they have not finished is lost.'}{' '}
        Keep it queued and it goes out when this turn ends.
      </ConfirmDialog>

      {archiveDialog}

      {activeMerge.dialog}

      <ConfirmDialog
        open={deleting !== null}
        busy={deleteBusy}
        error={deleteError}
        title={
          deletingCopyWords !== null
            ? 'Remove from this Mac only'
            : deleting && isSavedTeamThread(deleting)
              ? 'Delete run'
              : 'Delete chat'
        }
        confirmLabel={deletingCopyWords === null ? 'Delete' : 'Remove'}
        busyLabel={deletingCopyWords === null ? 'Deleting…' : 'Removing…'}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}>
        <>
          {deletingCopyWords === null ? 'Delete' : 'Remove'}{' '}
          <strong>
            {deleting ? runLabel(deleting, teamNames, identities) : ''}
          </strong>
          {deletingCopyWords === null ? (
            <>
              ? Its transcript, attachments and any live terminal go with it,
              and so does the agent’s own saved copy of the conversation —
              except one you imported from your terminal, which stays there.
              This cannot be undone — unlike archiving, nothing is kept. Its
              token and cost totals stay on the Usage page.
              {deleting && deleting.teamId && !deleting.teamOrigin
                ? ' The team itself stays in your library.'
                : ''}
            </>
          ) : (
            ` from this Mac? ${deletingCopyWords}`
          )}
        </>
      </ConfirmDialog>

      <ConfirmDialog
        open={deletingGroup !== null}
        busy={deleteGroupBusy}
        error={deleteGroupError}
        title="Delete group"
        confirmLabel="Delete group"
        busyLabel="Deleting…"
        onCancel={() => setDeletingGroup(null)}
        onConfirm={() => void confirmDeleteGroup()}>
        <>
          Delete the group <strong>{deletingGroup?.name}</strong>?
          {/* What is NOT deleted is the whole point, and it is said
                      first: "delete" reads as final, and the chats are the
                      thing a user would be afraid of losing. */}
          <span className="mt-2 block">
            {releasedChats === 0
              ? 'It holds no chats.'
              : releasedChats === 1
                ? 'Its 1 chat is kept — it moves to Ungrouped with all its history. A pinned chat loses its pin.'
                : `Its ${releasedChats ?? ''}${releasedChats === null ? '' : ' '}chats are kept — they move to Ungrouped with all their history, and pinned ones lose their pin.`}{' '}
            Only the group itself is removed.
          </span>
        </>
      </ConfirmDialog>
      <RunConfigPicker
        open={runConfigPickerOpen}
        openTo={runConfigPickerMode}
        configs={runConfigs}
        configsLoaded={runConfigsLoaded}
        agentsApi={agentsApi}
        agents={savedAgents.agents}
        teams={teams}
        projects={projects}
        cliDetections={cliDetections}
        recentFolders={recentFolders}
        recentConfigDirs={recentConfigDirsByAgent}
        configProfiles={configProfiles}
        capabilities={capabilities}
        capabilitiesLoading={capabilitiesLoading}
        approvalCapabilityFor={approvalCapabilityFor}
        captureCurrent={captureCurrentRunConfig}
        onApply={startFromSetup}
        onSave={saveRunConfig}
        onDelete={deleteRunConfig}
        onReorder={reorderRunConfigs}
        onClose={() => setRunConfigPickerOpen(false)}
      />
      <RenameChatDialog
        chat={
          renamedRun === undefined || renamedRun === null
            ? null
            : {
                runId: renamedRun.id,
                label: runLabel(renamedRun, teamNames, identities),
              }
        }
        onRename={handleRenameRun}
        onClose={() => setRenaming(null)}
      />
      <AnalyzeThreadDialog
        subject={analysisSetup?.subject ?? null}
        replaces={analysisSetup?.replaces ?? false}
        sourceLabel={analysisSetup?.label ?? ''}
        chatApi={chatApi}
        agentsApi={agentsApi}
        cliDetections={cliDetections}
        composerSetup={{
          agent: agentKind,
          configDir: configDirs[agentKind] ?? null,
          model: models[agentKind] ?? null,
          effort: efforts[agentKind] ?? null,
          contextWindow: contextWindows[agentKind] ?? null,
          autoCompactPercent,
          modelParameters: modelParameters[agentKind] ?? {},
          // Never the composer's mode: an analysis starts on auto.
          approval: null,
        }}
        recentConfigDirsFor={(kind) => recentConfigDirsByAgent[kind] ?? []}
        configProfilesFor={(kind) =>
          configProfiles.filter((profile) => profile.agent === kind)
        }
        configDirReasonFor={configDirReasonFor}
        approvalCapabilityFor={approvalCapabilityFor}
        runSettings={currentRunSettings}
        onClose={() => setAnalysisSetup(null)}
        onStarted={(run) => {
          setAnalysisSetup(null);
          setAnalysisGeneration((n) => n + 1);
          handleActivateRun(run.id);
        }}
      />
      <GlobalChatSearchDialog
        open={globalSearchOpen}
        chatApi={chatApi}
        embeddingsApi={apis.embeddings}
        teamNames={fullTeamNames}
        statusOf={sidebarRunStatus}
        onClose={() => setGlobalSearchOpen(false)}
        onJump={openGlobalSearchHit}
      />
      <SessionPicker
        open={sessionPickerOpen}
        agent={sessionAgent}
        onAgentChange={setSessionAgent}
        profiles={sessionProfileDirs}
        query={sessionQueryAsked}
        search={sessionQuery}
        listing={sessionListing}
        loading={sessionsLoading}
        error={sessionsError}
        busyId={resumingSessionId}
        onRetry={() => setSessionsAsk((count) => count + 1)}
        onClose={() => setSessionPickerOpen(false)}
        onResume={(row) => void resumeSession(row)}
      />
      {/* Mounted only while OPEN — but it no longer READS: the header
                    chip states the same figures, so one `useChatChanges` feeds
                    both and the two cannot disagree about a folder they are
                    describing at the same instant. Opening still asks for a
                    fresh read (`refresh(true)`, past the freshness floor), which
                    is the behaviour the dialog documented for itself. */}
      {rosterReview !== null && rosterReviewPlan !== null ? (
        <FolderHostContext.Provider
          value={folderHostOf(rosterReview.group.machine)}>
          <ChangesReviewDialog
            open
            folder=""
            threadId={rosterReview.group.id}
            threadName={rosterReview.group.name}
            chatTitle={rosterReview.group.name}
            startSha={null}
            review={rosterReviewComments}
            plan={rosterReviewPlan}
            truncated={false}
            unreadFolders={[]}
            unavailableReason={null}
            error={null}
            loading={false}
            onRefresh={noRosterRefresh}
            onClose={() => setRosterReview(null)}
          />
        </FolderHostContext.Provider>
      ) : null}
      {changesOpen && activeRun ? (
        <ChangesReviewDialog
          open
          folder={activeRun.cwd ?? ''}
          threadId={activeRun.id}
          chatTitle={openThreadLabel(activeRun)}
          code={bringCode}
          startSha={activeRun.startSha}
          review={review}
          readFileLines={
            isGuestDevice()
              ? undefined
              : (request) => folderHost.readFileLines(request)
          }
          focusComment={reviewFocus}
          archived={
            activeRun.archivedAt !== null && activeRun.archivedAt !== undefined
          }
          plan={changesPlan}
          reading={changesReading}
          truncated={chatChanges.truncated}
          unreadFolders={chatChanges.unreadFolders}
          outOfDate={chatChanges.error !== null}
          unavailableReason={chatChanges.unavailableReason}
          movedOffStart={chatChanges.movedOffStart}
          upstreamBase={chatChanges.upstreamBase}
          error={chatChanges.error ?? chatChanges.incomplete}
          loading={chatChanges.loading}
          onRefresh={readChangesNow}
          onClose={closeChatChanges}
        />
      ) : null}
    </>
  );
}
