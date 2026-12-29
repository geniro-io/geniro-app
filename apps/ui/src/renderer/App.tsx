import { lazy, Suspense } from 'react';

import { AgentIdentityContext } from './agent-identity';
import { ShellDialogs } from './app/shell-dialogs';
import { ShellPages } from './app/shell-pages';
import { ShellTop } from './app/shell-top';
import { useAddressBar } from './app/use-address-bar';
import { useAppPages } from './app/use-app-pages';
import { useAppPractice } from './app/use-app-practice';
import { useAppStart } from './app/use-app-start';
import { useDaemonConnection } from './app/use-daemon-connection';
import { useShellActions } from './app/use-shell-actions';
import { useShellData } from './app/use-shell-data';
import { useShellStatus } from './app/use-shell-status';
import { useWayAround } from './app/use-way-around';
import { useWindowState } from './app/use-window-state';
import { AgentsApiContext } from './chats/agents-api-context';
import { BeforeSendGuardsContext } from './chats/before-send-guards';
import { PluginHostContext } from './chats/plugin-host-context';
import {
  PluginPageUrlContext,
  PluginsApiContext,
} from './chats/plugin-page-url';
import {
  SavedAgentsContext,
  SavedAgentsUnreadContext,
  savedAgentsUnreadOf,
} from './chats/run-agents-context';
import { TaskOpenContext } from './chats/thread-title';
import { ProjectGroupColorsContext } from './command-center/project-colors';
import { NoticeHost, NoticeHostProvider } from './components/action-notice';
import { AvatarPicturesProvider } from './components/avatar-images';
import { BottomTabBar } from './components/bottom-tab-bar';
import { McpMigrationDialog } from './components/mcp-migration-dialog';
import { NavRail, sectionOf } from './components/nav-rail';
import { SectionColumn } from './components/section-column';
import { StartupScreen } from './components/startup-screen';
import { cn } from './components/ui/utils';
import { ReconnectContext } from './components/use-retried-read';
import { WindowDragStrip } from './components/window-drag-strip';
import { DebugPanel } from './debug/debug-panel';
import { HeldRunIdsContext } from './held-runs/held-runs-context';
import { Onboarding } from './onboarding/Onboarding';
import { PracticeColumn } from './practice/practice-panel';
import { PracticeProjectPresetContext } from './practice/practice-project-preset';
import { PracticeSampleContext } from './practice/practice-sample-context';
import { EpicAskContext } from './tasks/epic-thread-ask';
import { TerminalDock } from './terminal/terminal-dock';
import { TerminalPanel } from './terminal/terminal-panel';
import { newTerminalFolder } from './terminal/use-terminal-tabs';
import { CapabilitiesContext } from './use-capabilities';

const LibraryMovedDialog = lazy(() =>
  import('./agents/library-moved-dialog').then((m) => ({
    default: m.LibraryMovedDialog,
  })),
);

export function App(): React.JSX.Element {
  const appPages = useAppPages();
  const windowState = useWindowState({ appPages });
  const wayAround = useWayAround({ appPages, windowState });
  const shellData = useShellData({ windowState });
  const practiceParts = useAppPractice({ appPages, shellData });
  const startParts = useAppStart({
    appPages,
    windowState,
    wayAround,
    shellData,
    practiceParts,
  });
  const daemonParts = useDaemonConnection({
    appPages,
    windowState,
    wayAround,
    shellData,
    practiceParts,
    startParts,
  });
  const shellActions = useShellActions({
    appPages,
    windowState,
    wayAround,
    shellData,
  });
  const shellStatus = useShellStatus({
    appPages,
    windowState,
    wayAround,
    shellData,
    startParts,
    daemonParts,
    shellActions,
  });
  useAddressBar({ appPages, windowState, wayAround, shellData });
  const {
    phase,
    statusError,
    setStatusError,
    view,
    managerOpen,
    chatFoot,
    terminalFoot,
    onboardingRerun,
    beforeSendGuards,
    setTerminalFoot,
  } = appPages;
  const {
    waitingSince,
    migrating,
    setWaitingSince,
    handle,
    narrowViewport,
    visiblePage,
    startError,
    setStartError,
    debugOpen,
    setDebugOpen,
    heldTabBar,
    showFirstPage,
    settingsSectionOpen,
  } = windowState;
  const { settingsBack } = wayAround;
  const {
    remote,
    whatsNew,
    guideOpen,
    capabilities,
    clientRef,
    agentIdentities,
    loadAvatarImage,
    uploadAvatarCrop,
    apis,
    terminals,
    chatFolder,
    groupColors,
    heldRuns,
    pluginPageUrl,
    savedAgents,
  } = shellData;
  const {
    offerSettled,
    offerOpen,
    migrationOpen,
    practice,
    practiceShown,
    showPracticeStep,
  } = practiceParts;
  const { openView, closeMigration, addMcpByHand, pluginHost } = startParts;
  const {
    readStatus,
    handleOnboardingDone,
    closeOnboardingRerun,
    connectDaemon,
  } = daemonParts;
  const {
    noteFocus,
    leaveFor,
    openTaskFromTitleBar,
    menuColumn,
    menuHidden,
    setMenuHidden,
    debugPlace,
    setDebugPlace,
    epicAskHost,
  } = shellActions;
  const { navCounts, navDetails, openPage } = shellStatus;

  // Both of these render before the shell exists, so neither has a top row of
  // its own to drag the window by — see `WindowDragStrip`.
  if (phase === 'loading') {
    // The same screen the shell shows while the daemon starts, so the first
    // paint does not swap one waiting message for another a moment later.
    return (
      <>
        <WindowDragStrip />
        <StartupScreen
          since={waitingSince}
          reason={statusError}
          unreachable={remote}
          migrating={migrating}
          onRetry={() => {
            setStatusError(null);
            setWaitingSince(Date.now());
            void readStatus();
          }}
        />
      </>
    );
  }

  // Until the first daemon answers, the views have nothing to draw — every one
  // of them is daemon calls. Settings is the exception, because a start that
  // failed may be fixed there (an agent's binary path, the inspector switch).
  const showStartup = handle === null && view !== 'settings';
  const underChat =
    view === 'chats' &&
    !showStartup &&
    !managerOpen &&
    !narrowViewport &&
    chatFoot !== null;
  const terminalPlace = underChat ? chatFoot : terminalFoot;
  // Said after What's new, the guide, the MCP move and the practice offer have
  // had their turn; a phone is shown none of the last three.
  const libraryMovedDue =
    !showStartup &&
    whatsNew.settled &&
    (remote || (offerSettled && !offerOpen && !migrationOpen && !guideOpen));

  const onboarding =
    phase === 'onboarding' ? (
      <>
        <WindowDragStrip />
        <CapabilitiesContext.Provider value={capabilities}>
          <Onboarding
            onDone={handleOnboardingDone}
            client={clientRef.current}
            identities={agentIdentities}
            rerun={onboardingRerun}
            onClose={onboardingRerun ? closeOnboardingRerun : undefined}
          />
        </CapabilitiesContext.Provider>
      </>
    ) : null;
  if (onboarding !== null && !onboardingRerun) {
    return onboarding;
  }

  const screens = (
    <CapabilitiesContext.Provider value={capabilities}>
      <PracticeSampleContext.Provider value={practice.sampleItems}>
        <PracticeProjectPresetContext.Provider value={practice.projectPreset}>
          <AgentIdentityContext.Provider value={agentIdentities}>
            <AvatarPicturesProvider
              load={loadAvatarImage}
              uploadCrop={uploadAvatarCrop}>
              <BeforeSendGuardsContext.Provider value={beforeSendGuards}>
                <NoticeHostProvider>
                  <div
                    onPointerDownCapture={noteFocus}
                    style={visiblePage.style}
                    className={cn(
                      'flex h-full flex-col bg-window pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] sm:pb-[env(safe-area-inset-bottom)]',
                      visiblePage.className,
                    )}
                    inert={onboarding !== null}>
                    <ShellTop
                      appPages={appPages}
                      windowState={windowState}
                      wayAround={wayAround}
                      shellData={shellData}
                      practiceParts={practiceParts}
                      daemonParts={daemonParts}
                      shellActions={shellActions}
                      shellStatus={shellStatus}
                      showStartup={showStartup}
                    />
                    <div className="flex min-h-0 flex-1">
                      {/* The rail is the navigation at `sm` and wider; below it the
            bottom tab bar is. `flex` because NavRail carries no `h-full` of
            its own and stretches only as a flex row's child. */}
                      <div className="flex max-sm:hidden">
                        <NavRail
                          view={view}
                          onNavigate={(next) => leaveFor(() => openView(next))}
                          counts={navCounts}
                          details={navDetails}
                        />
                      </div>
                      {/* min-w-0 + overflow-hidden: a flex child's min-width defaults to its
          content, so one long unbreakable string (a cwd path) would otherwise
          push the whole layout wider than the window and the transcript
          auto-scroll would then drag the document sideways, clipping the rail. */}
                      <main
                        data-focus-home=""
                        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background outline-none sm:rounded-tl-card">
                        <TaskOpenContext.Provider value={openTaskFromTitleBar}>
                          {/* Above every view, because every view is made of daemon calls: a
            failure here explains an empty chat list, a Send that does nothing
            and a builder that cannot save, all at once. Outside the per-view
            wrappers so it survives a nav switch — the connection is app state,
            not any one screen's. */}
                          {/* Not while the daemon is still starting: that is the startup
            screen's to say, and a start is not a failure. On Settings, with no
            daemon yet, it appears once the start has actually failed. */}
                          {showStartup ? (
                            <StartupScreen
                              since={waitingSince}
                              reason={startError}
                              migrating={migrating}
                              onRetry={() => {
                                // Back to the starting view, clock and all: this is a
                                // fresh start, and its failure brings the reason back.
                                setStartError(null);
                                setWaitingSince(Date.now());
                                void connectDaemon();
                              }}
                            />
                          ) : null}
                          {migrationOpen && !showStartup ? (
                            <McpMigrationDialog
                              open
                              onClose={closeMigration}
                              onAddByHand={addMcpByHand}
                              api={apis?.mcpRegistry ?? null}
                              projects={apis?.projects ?? null}
                              teams={apis?.teams ?? null}
                              client={clientRef.current}
                            />
                          ) : null}
                          {libraryMovedDue ? (
                            <Suspense fallback={null}>
                              <LibraryMovedDialog
                                api={apis?.agentLibrary ?? null}
                                teamsApi={apis?.teams ?? null}
                              />
                            </Suspense>
                          ) : null}
                          {/* No update strip here. It and the nav rail's version row were two
            controls for one action in one window; the row is where the running
            version is already written, so that is the one that stayed. The
            connection banner above is NOT the same case and keeps its strip: a
            daemon that is not answering breaks the view under it, while an
            update is an offer with no deadline. */}
                          {/* A phone's Back closes a dialog of any screen before it leaves the
                              screen. Only the screens: what the shell opens by itself has no
                              press behind it, and a browser's Back skips an entry pushed so. */}
                          <div className="flex min-h-0 flex-1">
                            {menuColumn === null ||
                            menuHidden ||
                            narrowViewport ||
                            showStartup ? null : (
                              <SectionColumn
                                view={view}
                                counts={navCounts}
                                details={navDetails}
                                onOpenPage={openPage}
                                onHide={() => setMenuHidden(true)}
                              />
                            )}
                            {/* Always here: a wrapper that came and went would draw every page afresh. */}
                            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                              <ShellPages
                                appPages={appPages}
                                windowState={windowState}
                                wayAround={wayAround}
                                shellData={shellData}
                                practiceParts={practiceParts}
                                startParts={startParts}
                                daemonParts={daemonParts}
                                shellActions={shellActions}
                                shellStatus={shellStatus}
                                showStartup={showStartup}
                                onboarding={onboarding}
                              />
                            </div>
                          </div>
                          {/* Above the debug drawer and, like it, below every view. */}
                          <div ref={setTerminalFoot} className="shrink-0" />
                          <TerminalDock place={terminalPlace}>
                            <TerminalPanel
                              column={terminalPlace?.parentElement ?? null}
                              below={underChat ? null : debugPlace}
                              terminals={terminals}
                              onNewTab={() =>
                                terminals.openTab(
                                  newTerminalFolder(
                                    view === 'chats' ? chatFolder : null,
                                    terminals,
                                  ),
                                )
                              }
                            />
                          </TerminalDock>
                          {/* BELOW the views and inside `main`, so it spans whatever screen is
            open rather than belonging to one — the question it answers ("what
            just happened when I did that") is always about the thing still on
            screen above it. Mounted only while open: mounting it hidden would
            keep the daemon streaming every agent-stdio line to a panel nobody
            is looking at. */}
                          <div ref={setDebugPlace} className="shrink-0">
                            {debugOpen && apis && clientRef.current ? (
                              <DebugPanel
                                apis={apis}
                                client={clientRef.current}
                                onClose={() => setDebugOpen(false)}
                              />
                            ) : null}
                          </div>
                          <NoticeHost />
                        </TaskOpenContext.Provider>
                      </main>
                      {practiceShown && !showStartup ? (
                        <PracticeColumn
                          controller={practice}
                          onShowMe={showPracticeStep}
                        />
                      ) : null}
                    </div>
                    {/* The phone's navigation on every page, a chat page included;
              it steps aside while the on-screen keyboard is up, so the
              composer sits on the keyboard. */}
                    <BottomTabBar
                      held={heldTabBar}
                      view={view}
                      counts={navCounts}
                      details={navDetails}
                      onNavigate={(next) => {
                        // Pressing the tab already on show goes back to the first
                        // page of what it shows, the way a phone's tab bar does.
                        const to = next === sectionOf(view) ? view : next;
                        if (to === view) {
                          showFirstPage(to);
                          if (to === 'settings' && settingsSectionOpen) {
                            settingsBack();
                          }
                        }
                        openView(to);
                      }}
                    />
                  </div>
                  <ShellDialogs
                    appPages={appPages}
                    windowState={windowState}
                    wayAround={wayAround}
                    shellData={shellData}
                    practiceParts={practiceParts}
                    startParts={startParts}
                    shellActions={shellActions}
                  />
                </NoticeHostProvider>
              </BeforeSendGuardsContext.Provider>
            </AvatarPicturesProvider>
          </AgentIdentityContext.Provider>
        </PracticeProjectPresetContext.Provider>
      </PracticeSampleContext.Provider>
    </CapabilitiesContext.Provider>
  );
  const shell = (
    <EpicAskContext.Provider value={epicAskHost}>
      {screens}
    </EpicAskContext.Provider>
  );

  return (
    <ReconnectContext.Provider value={clientRef.current}>
      <ProjectGroupColorsContext value={groupColors}>
        <HeldRunIdsContext.Provider value={heldRuns.runIds}>
          <PluginPageUrlContext.Provider value={pluginPageUrl}>
            <PluginsApiContext.Provider value={apis?.plugins ?? null}>
              <PluginHostContext.Provider value={pluginHost}>
                <AgentsApiContext.Provider value={apis?.agents ?? null}>
                  <SavedAgentsContext.Provider value={savedAgents.agents}>
                    <SavedAgentsUnreadContext.Provider
                      value={savedAgentsUnreadOf(savedAgents)}>
                      {shell}
                    </SavedAgentsUnreadContext.Provider>
                  </SavedAgentsContext.Provider>
                  {onboarding === null ? null : (
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Set up Geniro"
                      tabIndex={-1}
                      className="fixed inset-0 z-40 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] outline-none">
                      {onboarding}
                    </div>
                  )}
                </AgentsApiContext.Provider>
              </PluginHostContext.Provider>
            </PluginsApiContext.Provider>
          </PluginPageUrlContext.Provider>
        </HeldRunIdsContext.Provider>
      </ProjectGroupColorsContext>
    </ReconnectContext.Provider>
  );
}
