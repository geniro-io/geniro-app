import { MACHINE_LOCATION_PREFIX } from '../../shared/machines';
import { Chats } from '../chats/Chats';
import { REMOTE_HISTORY_PAGE } from '../chats/use-chat-run';
import { InboxHost } from '../command-center/inbox-host';
import { CameFromContext } from '../components/came-from';
import { SectionNavContext } from '../components/section-nav';
import { SectionPage } from '../components/section-page';
import { cn } from '../components/ui/utils';
import { projectPlace } from '../knowledge/knowledge-text';
import { isRemoteRuntime } from '../remote/remote-session';
import { SectionsBoundary } from '../sections-boundary';
import { INTEGRATIONS_SETTINGS } from '../settings/catalog/integrations';
import {
  AgentsPage,
  Knowledge,
  Mcp,
  Projects,
  Scheduled,
  Settings,
  Tasks,
  Teams,
} from './app-shared';
import type { AppPagesPart } from './use-app-pages';
import type { AppPracticePart } from './use-app-practice';
import type { AppStartPart } from './use-app-start';
import type { DaemonConnectionPart } from './use-daemon-connection';
import type { ShellActionsPart } from './use-shell-actions';
import type { ShellDataPart } from './use-shell-data';
import type { ShellStatusPart } from './use-shell-status';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

/** Every page, mounted as it is first shown. */
export function ShellPages({
  appPages,
  windowState,
  wayAround,
  shellData,
  practiceParts,
  startParts,
  daemonParts,
  shellActions,
  shellStatus,
  showStartup,
  onboarding,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  practiceParts: AppPracticePart;
  startParts: AppStartPart;
  daemonParts: DaemonConnectionPart;
  shellActions: ShellActionsPart;
  shellStatus: ShellStatusPart;
  showStartup: boolean;
  onboarding: React.JSX.Element | null;
}): React.JSX.Element {
  const {
    view,
    chatLaunch,
    setChatLaunch,
    chatLaunchAt,
    setChatLaunchAt,
    setOpenRunId,
    managerOpen,
    managerAsks,
    setManagerOpen,
    chatsSplit,
    setChatsSplit,
    setManagerSlot,
    setChatFoot,
    setSettingsSection,
    setView,
    setManagerMessage,
    setTeamRequest,
    setAgentRequest,
    setProjectRequest,
    setWaiting,
    threadRequest,
    threadDraft,
    setThreadRequest,
    setThreadDraft,
    processesRequest,
    setProcessesRequest,
    agentsMounted,
    agentRequest,
    newAgentRequest,
    setNewAgentRequest,
    setShownAgentId,
    teamsMounted,
    teamLaunch,
    setTeamLaunch,
    teamRequest,
    tasksPage,
    tasksMounted,
    taskProject,
    chooseTaskProject,
    setTaskWaits,
    boardProjectRequest,
    setBoardProjectRequest,
    setShownTask,
    scheduledScrollRef,
    scheduleRequest,
    setScheduleRequest,
    setShownScheduleId,
    projectRequest,
    setShownProjectId,
    setKnowledgeRequest,
    managerSlot,
    managerMessage,
    knowledgeRequest,
    setShownDocumentId,
    knowledgeDraftRef,
    knowledgeListRef,
    mcpPlace,
    setMcpPlace,
    mcpServerRequest,
    setMcpServerRequest,
    mcpListRef,
    settingsSection,
  } = appPages;
  const {
    narrowViewport,
    handle,
    setSettingsSectionOpen,
    homeSignals,
    chatSearchSignal,
    chatCommand,
    memoryFocus,
    setMemoryFocus,
    memoryConflictsRequest,
    setMemoryConflictsRequest,
    settingsSectionOpen,
    settingOpensAt,
    setSettingOpensAt,
  } = windowState;
  const {
    cameFrom,
    noteJump,
    setShownTeamSlug,
    noteShownCard,
    noteProjectPart,
    noteTeamSection,
    settingsBack,
  } = wayAround;
  const {
    client,
    boardWaits,
    awaitingReply,
    inbox,
    remote,
    terminals,
    setChatFolder,
    apis,
    setBoardWaits,
    setGroupColors,
    setAwaitingReply,
  } = shellData;
  const {
    openManager,
    chatListRefresh,
    managerMessageTaken,
    practice,
    startPractice,
    continuePractice,
  } = practiceParts;
  const {
    openView,
    mcpAddRequest,
    setMcpAddRequest,
    addMcpByHand,
    trackerConnectRequest,
    setTrackerConnectRequest,
    connectTracker,
    openTracker,
  } = startParts;
  const { runOnboardingAgain, countWorking } = daemonParts;
  const {
    toggleFolderTerminal,
    openKnowledge,
    openMemory,
    openMostUrgent,
    openThreadFromPage,
    schedules,
    openThreadFromTitleBar,
    openMemoryConflicts,
    openSettings,
    openFastActions,
    mcpOverview,
    backgroundJobs,
  } = shellActions;
  const { sectionNav, memoryWaiting, suggestedReplies } = shellStatus;
  return (
    <SectionsBoundary section={view} narrow={narrowViewport}>
      <SectionNavContext.Provider value={sectionNav}>
        <CameFromContext.Provider value={cameFrom}>
          {/* Chats stays mounted (hidden) across nav switches so its live WS room
            and active-run selection survive a trip to Settings/Teams. */}
          <div
            className={cn(
              'min-h-0 flex-1',
              (view !== 'chats' || showStartup) && 'hidden',
            )}>
            {handle && client ? (
              <Chats
                client={client}
                handle={handle}
                active={view === 'chats'}
                transcriptPageCap={
                  isRemoteRuntime() ? REMOTE_HISTORY_PAGE : undefined
                }
                firstLaunchAgent={chatLaunch}
                firstLaunchAt={chatLaunchAt}
                onFirstLaunchHandled={() => {
                  setChatLaunch(null);
                  setChatLaunchAt(null);
                }}
                onActiveRunChange={setOpenRunId}
                boardWaits={boardWaits}
                awaitingReplyRunIds={awaitingReply}
                onDismissDecision={(runId, finishKey) =>
                  inbox.controls.get().dismissFinish(runId, finishKey)
                }
                inbox={inbox}
                managerOpen={managerOpen}
                managerAsks={managerAsks}
                onManagerOpenChange={setManagerOpen}
                onSplitChange={setChatsSplit}
                managerSlotRef={setManagerSlot}
                terminalSlotRef={setChatFoot}
                onToggleTerminal={remote ? undefined : toggleFolderTerminal}
                onOpenAgentTerminal={
                  remote ? undefined : (agent) => terminals.openAgentTab(agent)
                }
                terminalOpen={terminals.open}
                onFolderChange={setChatFolder}
                // Chats has no route of its own to Settings — the nav rail is
                // this component's. Handing it one callback is what lets the
                // composer's "Manage fast actions" land ON the editor rather
                // than on General with a hunt for it.
                onOpenSettings={openSettings}
                onOpenManagerMessage={(message) => {
                  setManagerMessage(message);
                  openManager();
                }}
                onOpenKnowledge={openKnowledge}
                onOpenMemory={openMemory}
                onOpenTeam={(slug, section) => {
                  noteJump('teams', slug);
                  setTeamRequest({ slug, section });
                  setView('teams');
                }}
                onOpenAgent={(agentId) => {
                  noteJump('agents', agentId);
                  setAgentRequest(agentId);
                  setView('agents');
                }}
                onOpenProject={(projectId) => {
                  noteJump('projects', projectId);
                  setProjectRequest({ projectId });
                  setView('projects');
                }}
                onWaitingChange={setWaiting}
                onJumpToWaiting={openMostUrgent}
                phoneHomeSignal={homeSignals.chats ?? 0}
                listRefreshSignal={chatListRefresh}
                chatSearchSignal={chatSearchSignal}
                command={chatCommand}
                openRunId={threadRequest}
                openRunDraft={threadDraft}
                onRunOpened={() => {
                  setThreadRequest(null);
                  setThreadDraft(null);
                }}
                processesRequest={processesRequest}
                onProcessesOpened={() => {
                  setProcessesRequest(null);
                }}
              />
            ) : null}
          </div>
          {/* `min-h-0 flex-1`, not `h-full`: `main` is now a flex COLUMN whose
              first child can be the connection strip, so a child claiming the
              full height would push the views past the bottom of the window
              by exactly the strip's height. */}
          <SectionPage view="agents" hidden={view !== 'agents' || showStartup}>
            {agentsMounted ? (
              <AgentsPage
                homeSignal={homeSignals.agents ?? 0}
                handle={handle}
                client={client}
                active={view === 'agents'}
                openRequest={agentRequest}
                onOpenRequestHandled={() => setAgentRequest(null)}
                newAgentIn={newAgentRequest}
                onNewAgentHandled={() => setNewAgentRequest(null)}
                onAgentShown={setShownAgentId}
                onChat={(agentId) => {
                  setThreadRequest(null);
                  setChatLaunch(`agent:${agentId}`);
                  setView('chats');
                }}
                onOpenTeam={(slug) => {
                  noteJump('teams', slug);
                  setTeamRequest({ slug });
                  setView('teams');
                }}
              />
            ) : null}
          </SectionPage>
          <SectionPage view="teams" hidden={view !== 'teams' || showStartup}>
            {teamsMounted ? (
              <Teams
                homeSignal={homeSignals.teams ?? 0}
                handle={handle}
                client={client}
                active={view === 'teams'}
                firstLaunch={teamLaunch}
                onFirstLaunchHandled={() => setTeamLaunch(null)}
                openRequest={teamRequest}
                onOpenRequestHandled={() => setTeamRequest(null)}
                onTeamShown={setShownTeamSlug}
                onSectionShown={noteTeamSection}
                onOpenSettings={(section) => {
                  noteJump('settings', section);
                  setSettingsSection(section);
                  if (section === 'integrations') {
                    setSettingOpensAt(INTEGRATIONS_SETTINGS.slack);
                  }
                  setSettingsSectionOpen(true);
                  setView('settings');
                }}
                onOpenProject={(projectId) => {
                  noteJump('projects', projectId);
                  setProjectRequest({ projectId });
                  setView('projects');
                }}
                onOpenAgent={(agentId: string) => {
                  noteJump('agents', agentId);
                  setAgentRequest(agentId);
                  setView('agents');
                }}
                onOpenKnowledge={openKnowledge}
                onOpenSchedule={(scheduleId) => {
                  noteJump('scheduled', scheduleId);
                  setScheduleRequest({ scheduleId });
                  setView('scheduled');
                }}
                onOpenThread={openThreadFromPage}
              />
            ) : null}
          </SectionPage>
          <SectionPage
            view={tasksPage}
            slot="tasks-view"
            hidden={
              (view !== 'tasks' && view !== 'initiatives') || showStartup
            }>
            {tasksMounted ? (
              <Tasks
                handle={handle}
                client={client}
                page={tasksPage}
                active={view === 'tasks' || view === 'initiatives'}
                homeSignal={
                  (homeSignals.tasks ?? 0) + (homeSignals.initiatives ?? 0)
                }
                chosenProjectId={taskProject}
                onChooseProject={chooseTaskProject}
                onWaitsChange={setTaskWaits}
                inbox={inbox}
                // Both writes, in this order: the request is what `Chats`
                // acts on, and switching first would show the previous
                // thread for a frame.
                onOpenThread={(runId) => {
                  noteJump('chats', runId);
                  setThreadRequest(runId);
                  setView('chats');
                }}
                projectRequest={boardProjectRequest}
                onProjectRequestHandled={() => setBoardProjectRequest(null)}
                onOpenProjectPage={(projectId) => {
                  noteJump('projects', projectId);
                  setProjectRequest({ projectId });
                  setView('projects');
                }}
                onCardShown={noteShownCard}
                onAddressChange={setShownTask}
                onCardLink={(taskId) => noteJump('tasks', taskId)}
                mcpServers={mcpOverview.servers ?? undefined}
                mcpProjects={mcpOverview.projects ?? undefined}
                onOpenConnections={() => openView('mcp')}
                onOpenIntegrations={openTracker}
                onConnectTracker={connectTracker}
              />
            ) : null}
          </SectionPage>
          {view === 'scheduled' && !showStartup ? (
            <SectionPage view="scheduled">
              <Scheduled
                apis={apis}
                client={client}
                list={schedules}
                listScroll={scheduledScrollRef}
                request={scheduleRequest}
                onRequestHandled={() => setScheduleRequest(null)}
                onScheduleShown={setShownScheduleId}
                onOpenThread={openThreadFromPage}
                homeSignal={homeSignals.scheduled ?? 0}
                chosenProjectId={taskProject}
                onChooseProject={chooseTaskProject}
                onOpenProjectPage={(projectId) => {
                  noteJump('projects', projectId);
                  setProjectRequest({ projectId });
                  setView('projects');
                }}
              />
            </SectionPage>
          ) : null}
          {view === 'projects' && !showStartup ? (
            <SectionPage view="projects">
              <Projects
                handle={handle}
                client={client}
                request={projectRequest}
                onRequestHandled={() => setProjectRequest(null)}
                onProjectShown={setShownProjectId}
                onSectionShown={noteProjectPart}
                homeSignal={homeSignals.projects ?? 0}
                onOpenBoard={(projectId) => {
                  noteJump('tasks', projectId);
                  setBoardProjectRequest({
                    projectId,
                  });
                  setView('tasks');
                }}
                onOpenTeam={(slug) => {
                  noteJump('teams', slug);
                  setTeamRequest({ slug });
                  setView('teams');
                }}
                onNewAgent={(projectId) => {
                  noteJump('agents', null);
                  setNewAgentRequest(projectId);
                  setView('agents');
                }}
                onOpenCodeAccounts={() => {
                  noteJump('settings', 'integrations');
                  setSettingsSection('integrations');
                  setSettingOpensAt(INTEGRATIONS_SETTINGS.github);
                  setSettingsSectionOpen(true);
                  setView('settings');
                }}
                onOpenKnowledge={(projectId) => {
                  setKnowledgeRequest({
                    place: projectPlace(projectId),
                  });
                  setView('knowledge');
                }}
                onOpenThread={openThreadFromPage}
              />
            </SectionPage>
          ) : null}
          {handle !== null && apis !== null && client !== null ? (
            <InboxHost
              apis={apis}
              handle={handle}
              client={client}
              store={inbox}
              slot={managerSlot}
              active={view === 'chats' && !showStartup}
              open={managerOpen && !chatsSplit.managerHidden}
              managerMessage={managerMessage}
              onManagerMessageTaken={managerMessageTaken}
              onOpenThread={openThreadFromTitleBar}
              onOpenManager={openManager}
              onOpenMemoryConflicts={openMemoryConflicts}
              onManagePrompts={openFastActions}
              onOpenMemory={openMemory}
              onOpenKnowledge={openKnowledge}
              onBoardWaits={setBoardWaits}
              onProjectGroupColors={setGroupColors}
              onAwaitingReply={setAwaitingReply}
            />
          ) : null}
          {view === 'knowledge' && !showStartup ? (
            <SectionPage view="knowledge">
              <Knowledge
                handle={handle}
                client={client}
                request={knowledgeRequest}
                onRequestHandled={() => setKnowledgeRequest(null)}
                onDocumentShown={setShownDocumentId}
                draft={knowledgeDraftRef}
                listPlace={knowledgeListRef}
                homeSignal={homeSignals.knowledge ?? 0}
              />
            </SectionPage>
          ) : null}
          {view === 'mcp' && !showStartup ? (
            <SectionPage view="mcp">
              <Mcp
                api={apis?.mcpRegistry ?? null}
                projects={apis?.projects ?? null}
                teams={apis?.teams ?? null}
                client={client}
                store={mcpOverview}
                place={mcpPlace}
                onPlaceChange={setMcpPlace}
                openRequest={mcpServerRequest}
                onOpenRequestDone={() => setMcpServerRequest(null)}
                listPlace={mcpListRef}
                homeSignal={homeSignals.mcp ?? 0}
                addRequest={mcpAddRequest}
                onAddRequestDone={() => setMcpAddRequest(null)}
              />
            </SectionPage>
          ) : null}
          {view === 'settings' && onboarding === null ? (
            <SectionPage view="settings">
              <Settings
                handle={handle}
                active={view === 'settings'}
                client={client}
                memoryFocus={settingsSection === 'memory' ? memoryFocus : null}
                onMemoryFocusDone={() => setMemoryFocus(null)}
                memoryConflicts={
                  settingsSection === 'memory' && memoryConflictsRequest
                }
                onMemoryConflictsOpened={() => setMemoryConflictsRequest(false)}
                memoryWaiting={memoryWaiting}
                suggestedReplies={suggestedReplies}
                backgroundJobs={backgroundJobs.data}
                onOpenThread={openThreadFromPage}
                mcpOverview={mcpOverview}
                trackerConnectRequest={trackerConnectRequest}
                onTrackerConnectRequestDone={() =>
                  setTrackerConnectRequest(null)
                }
                section={settingsSection}
                opensAt={settingOpensAt}
                onOpenedAt={() => setSettingOpensAt(null)}
                onSectionChange={setSettingsSection}
                onAddMcpByHand={addMcpByHand}
                onOpenKnowledge={() => openKnowledge({})}
                onRunOnboarding={runOnboardingAgain}
                countWorking={countWorking}
                practice={practice}
                onStartPractice={() => void startPractice()}
                onContinuePractice={continuePractice}
                onStartMachineChat={(agent, machineId) => {
                  setThreadRequest(null);
                  setChatLaunch(agent);
                  setChatLaunchAt(`${MACHINE_LOCATION_PREFIX}${machineId}`);
                  setView('chats');
                }}
                sectionOpen={settingsSectionOpen}
                onSectionOpenChange={(open) => {
                  if (open) {
                    setSettingsSectionOpen(true);
                  } else {
                    settingsBack();
                  }
                }}
              />
            </SectionPage>
          ) : null}
        </CameFromContext.Provider>
      </SectionNavContext.Provider>
    </SectionsBoundary>
  );
}
