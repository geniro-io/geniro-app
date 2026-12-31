import { WaitingStatus } from '../chats/waiting-status';
import { ActivityButton } from '../components/activity-button';
import { AlertStrip } from '../components/alert-strip';
import { MenuToggle } from '../components/nav-menu';
import { TitleBar } from '../components/title-bar';
import { PracticeOffer } from '../practice/practice-offer';
import { PracticeTitleChip } from '../practice/practice-panel';
import { practiceActive } from '../practice/practice-steps';
import { isRemoteRuntime } from '../remote/remote-session';
import { footerUpdate } from '../updates/update-status';
import type { AppPagesPart } from './use-app-pages';
import type { AppPracticePart } from './use-app-practice';
import type { DaemonConnectionPart } from './use-daemon-connection';
import type { ShellActionsPart } from './use-shell-actions';
import type { ShellDataPart } from './use-shell-data';
import type { ShellStatusPart } from './use-shell-status';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

/** The title bar and the lines under it. */
export function ShellTop({
  appPages,
  windowState,
  wayAround,
  shellData,
  practiceParts,
  daemonParts,
  shellActions,
  shellStatus,
  showStartup,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  practiceParts: AppPracticePart;
  daemonParts: DaemonConnectionPart;
  shellActions: ShellActionsPart;
  shellStatus: ShellStatusPart;
  showStartup: boolean;
}): React.JSX.Element {
  const {
    view,
    setSettingsSection,
    setView,
    setThreadRequest,
    setProcessesRequest,
  } = appPages;
  const {
    updateEngaged,
    setUpdateEngaged,
    setSettingsSectionOpen,
    narrowViewport,
  } = windowState;
  const { noteJump } = wayAround;
  const {
    remote,
    update,
    inbox,
    apis,
    activityOpen,
    setActivityOpen,
    activityPage,
    setActivityPage,
    appProcesses,
    agentSlots,
    capabilities,
  } = shellData;
  const { practice, openManager, offerOpen, answerOffer } = practiceParts;
  const { countWorking } = daemonParts;
  const {
    leaveFor,
    openChatSearch,
    openThreadFromTitleBar,
    backgroundJobs,
    backgroundHistory,
    backgroundLogin,
    openLessonsReview,
    menu,
  } = shellActions;
  const { strip } = shellStatus;
  return (
    <>
      {remote ? null : (
        <TitleBar
          menu={
            narrowViewport ? null : (
              <MenuToggle
                wide={menu.wide}
                onToggle={menu.toggle}
                place="title-bar"
                shortcut={view !== 'chats' && view !== 'settings'}
              />
            )
          }
          onOpenSearch={
            showStartup ? undefined : () => leaveFor(openChatSearch)
          }
          // The offer, resolved HERE from main's one state so the bar renders it
          // rather than deciding it — including `canInstall`, main's own answer
          // about this install (read-only volume, another account, a translocated
          // copy), so the control only appears where pressing it can work.
          //
          // NOTHING in a browser reached through the LAN gateway: install and
          // relaunch are both `denyRemotely` (they swap and restart the app on
          // the MAC), so a phone could only ever press a dead control — and on a
          // phone the bar's trailing edge belongs to the run-details opener,
          // which the version was drawn straight over.
          update={
            isRemoteRuntime()
              ? { kind: 'none' }
              : footerUpdate(update.state, updateEngaged)
          }
          countWorking={countWorking}
          onInstallUpdate={() => {
            setUpdateEngaged(true);
            void update.install();
          }}
          onRelaunchUpdate={() => void update.relaunch()}
          onShowUpdateDetails={() =>
            leaveFor(() => {
              noteJump('settings', 'general');
              setSettingsSection('general');
              setSettingsSectionOpen(true);
              setView('settings');
            })
          }
          // Not on a phone, for the usage control's reason below — and a
          // phone has no keyboard for the chord the line names.
          practice={
            practiceActive(practice.practice) &&
            practice.practice.panelHidden &&
            !practice.practice.chipRemoved &&
            !showStartup ? (
              <PracticeTitleChip controller={practice} />
            ) : null
          }
          waiting={
            narrowViewport || showStartup ? null : (
              <WaitingStatus
                store={inbox}
                onOpenThread={(runId) =>
                  leaveFor(() => openThreadFromTitleBar(runId))
                }
                onOpenCard={(key) =>
                  leaveFor(() => inbox.opening.set({ key, option: null }))
                }
              />
            )
          }
          // Not on a phone, for the update control's reason: the bar's
          // trailing edge there belongs to the run-details opener, which
          // floats over it and would cover this glyph.
          activity={
            apis && !narrowViewport ? (
              <ActivityButton
                open={activityOpen}
                onOpenChange={setActivityOpen}
                page={activityPage}
                onPageChange={setActivityPage}
                store={inbox}
                jobs={backgroundJobs}
                history={backgroundHistory}
                processes={appProcesses}
                slots={agentSlots}
                background={{
                  jobsApi: apis.backgroundJobs,
                  agentsApi: apis.agents,
                  capabilities: capabilities.capabilities,
                  capabilitiesLoading: capabilities.loading,
                  login: backgroundLogin,
                }}
                onOpenThread={(runId) =>
                  leaveFor(() =>
                    runId === inbox.view.get().manager?.run.id
                      ? openManager()
                      : openThreadFromTitleBar(runId),
                  )
                }
                onReview={() => leaveFor(openLessonsReview)}
              />
            ) : null
          }
        />
      )}
      {showStartup ? null : (
        <AlertStrip
          {...strip}
          onOpenProcesses={(runId) =>
            leaveFor(() => {
              setThreadRequest(runId);
              setProcessesRequest(runId);
              setView('chats');
            })
          }
          onOpenStorage={
            remote
              ? undefined
              : () =>
                  leaveFor(() => {
                    noteJump('settings', 'storage');
                    setSettingsSection('storage');
                    setSettingsSectionOpen(true);
                    setView('settings');
                  })
          }
        />
      )}
      {offerOpen &&
      !showStartup &&
      practice.practice.startedAt === null &&
      !practice.practice.chipRemoved ? (
        <PracticeOffer
          busy={practice.busy === 'starting'}
          error={practice.busy === null ? practice.error : null}
          onStart={() => void answerOffer(true)}
          onDismiss={() => void answerOffer(false)}
        />
      ) : null}
    </>
  );
}
