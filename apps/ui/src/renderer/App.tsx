import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import type {
  CliKind,
  PracticeStepId,
  ProfileColor,
} from '../shared/contracts';
import type {
  DaemonHandle,
  DaemonMigration,
  DaemonStartPhase,
} from '../shared/contracts';
import { matchesShortcut, type MenuCommand } from '../shared/shortcuts';
import { AgentIdentityContext, agentShortName } from './agent-identity';
import { announceSavedAgentsChanged } from './agents/agent-write-signals';
import { useSavedAgents } from './agents/use-saved-agents';
import { CHANGELOG } from './changelog/changelog-data';
import { useWhatsNew } from './changelog/use-whats-new';
import { WhatsNewDialog } from './changelog/whats-new-dialog';
import { AgentsApiContext } from './chats/agents-api-context';
import {
  BeforeSendGuardsContext,
  createBeforeSendGuards,
} from './chats/before-send-guards';
import { type ChatCommand, Chats } from './chats/Chats';
import type { ThreadMessage } from './chats/hosted-thread';
import {
  MachinePlacesContext,
  useMachinePlacesRead,
} from './chats/machine-places';
import { PluginHostContext } from './chats/plugin-host-context';
import {
  PluginPageUrlContext,
  pluginPageUrlOf,
  PluginsApiContext,
} from './chats/plugin-page-url';
import { announcePullRequestMerged } from './chats/pull-request-merges';
import {
  SavedAgentsContext,
  SavedAgentsUnreadContext,
  savedAgentsUnreadOf,
} from './chats/run-agents-context';
import { TaskOpenContext } from './chats/thread-title';
import { REMOTE_HISTORY_PAGE } from './chats/use-chat-run';
import { useNextWaitingShortcut } from './chats/use-next-waiting-shortcut';
import { useNoticeReadingsReport } from './chats/use-notice-readings-report';
import { isWindowWatched } from './chats/use-unseen-runs';
import { nextWaiting, type WaitReading, waitsOnUser } from './chats/waiting';
import { WaitingStatus } from './chats/waiting-status';
import { setTwelveHourClock } from './clock';
import { NoticeHost, NoticeHostProvider } from './components/action-notice';
import {
  ActivityButton,
  type ActivityPage,
} from './components/activity-button';
import {
  AlertStrip,
  type AlertStripConnection,
  connectFailureReason,
  type CoveredStrip,
  SERVICE_NOT_ANSWERING,
  shareCoveredStrip,
  socketFailureReason,
} from './components/alert-strip';
import { AvatarPicturesProvider } from './components/avatar-images';
import { BottomTabBar, useHeldTabBar } from './components/bottom-tab-bar';
import { useReportOverlayOpen } from './components/browser-occlusion';
import {
  CameFromContext,
  useWayBackOf,
  type WayBack,
} from './components/came-from';
import { watchHardwareKeyboard } from './components/hardware-keyboard';
import {
  countServersToMove,
  McpMigrationDialog,
} from './components/mcp-migration-dialog';
import {
  type AppView,
  type NavDetails,
  navItem,
  NavRail,
  sectionOf,
} from './components/nav-rail';
import { useStoredProject } from './components/project-filter';
import { SectionColumn } from './components/section-column';
import { SectionNavContext } from './components/section-nav';
import { SectionPage } from './components/section-page';
import { ShortcutsDialog } from './components/shortcuts-dialog';
import {
  menuColumnOf,
  passColumnFocus,
  useSideColumnHidden,
} from './components/side-column';
import { StartupScreen } from './components/startup-screen';
import { TitleBar } from './components/title-bar';
import { cn } from './components/ui/utils';
import {
  chordBlockedAt,
  replayChord,
  useGlobalChord,
} from './components/use-global-chord';
import type { KeptScroll } from './components/use-kept-scroll';
import { useLatestCallback } from './components/use-latest-callback';
import { useNarrowViewport } from './components/use-narrow-viewport';
import {
  keepsHeldAddress,
  pushViewOverPage,
  usePhoneBackEntry,
} from './components/use-phone-back-entry';
import { ReconnectContext } from './components/use-retried-read';
import {
  useVisiblePage,
  useVisibleViewport,
} from './components/use-visible-viewport';
import { WindowDragStrip } from './components/window-drag-strip';
import { createDaemonApis } from './daemon-api';
import { DaemonClient, type ProjectsChangedEvent } from './daemon-client';
import { DebugPanel } from './debug/debug-panel';
import { reportUiErrors } from './debug/report-ui-errors';
import { recordUiFreezes } from './debug/ui-freeze-recorder';
import { DictationHost } from './dictation/dictation-host';
import { HeldRunIdsContext } from './held-runs/held-runs-context';
import { HeldRunsDialog } from './held-runs/held-runs-dialog';
import { useHeldRuns } from './held-runs/use-held-runs';
import type {
  KnowledgeDraft,
  KnowledgeListPlace,
  KnowledgeRequest,
} from './knowledge/Knowledge';
import { projectPlace } from './knowledge/knowledge-text';
import { useKnowledgeCounts } from './knowledge/use-knowledge';
import type { McpListPlace } from './mcp/Mcp';
import { useMcpOverview } from './mcp/use-mcp-overview';
import { usePluginNotifications } from './notifications/use-plugin-notifications';
import { useScheduleNotifications } from './notifications/use-schedule-notifications';
import type { FirstLaunch, TeamLaunch } from './onboarding/first-launch';
import { GuideDialog } from './onboarding/guide-dialog';
import { Onboarding } from './onboarding/Onboarding';
import { pageChunk, preloadPages } from './page-chunk';
import { plural } from './plural';
import type { ProjectPart } from './projects/project-detail';
import type { ProjectsRequest } from './projects/Projects';
import { FolderPromptDialog } from './remote/folder-prompt-dialog';
import { announceRemoteSettingsChanged } from './remote/install-remote-bridge';
import { isRemoteRuntime, macAnswers } from './remote/remote-session';
import { useResourceAlerts } from './resource-alerts/use-resource-alerts';
import { formatRoute, parseRoute, type Route } from './routing';
import { attentionCount } from './scheduled/schedule-model';
import type { ScheduledRequest } from './scheduled/Scheduled';
import { useSchedules } from './scheduled/use-schedules';
import { SectionsBoundary } from './sections-boundary';
import { answerLineFlush } from './stats/line-flush';
import { EpicAskContext } from './tasks/epic-thread-ask';
import type { BoardRequest, ShownCard } from './tasks/Tasks';
import { announceTeamsChanged } from './teams/team-write-signals';
import { TerminalDock } from './terminal/terminal-dock';
import { TerminalPanel } from './terminal/terminal-panel';
import { useTerminalShortcut } from './terminal/use-terminal-shortcut';
import {
  newTerminalFolder,
  useTerminalTabs,
} from './terminal/use-terminal-tabs';
import { answerSaveEdits } from './unsaved-edits';
import { countWorkingThreads } from './updates/count-working-threads';
import { footerUpdate } from './updates/update-status';
import { useUpdateState } from './updates/use-update-state';
import { useAgentSlots } from './use-agent-slots';
import { useAppProcesses } from './use-app-processes';
import {
  useBackgroundJobHistory,
  useBackgroundJobs,
} from './use-background-jobs';
import { useCameFrom } from './use-came-from';
import {
  CapabilitiesContext,
  useAgentIdentities,
  useCapabilities,
} from './use-capabilities';
import { useLeaveWindows } from './use-leave-windows';

// Code-split the conditionally-rendered views: Teams and Settings each bring
// their own tree — eager imports would put both in the startup chunk of the
// always-mounted shell.
const Teams = pageChunk(() => import('./teams/Teams').then((m) => m.Teams));
const AgentsPage = pageChunk(() =>
  import('./agents/agents-page').then((m) => m.AgentsPage),
);
const LibraryMovedDialog = lazy(() =>
  import('./agents/library-moved-dialog').then((m) => ({
    default: m.LibraryMovedDialog,
  })),
);
import type { McpDiscoveredServer } from './autogenerated';
import type { BoardWait } from './command-center/board-attention';
import { InboxHost } from './command-center/inbox-host';
import { createInboxStore, useNeedsYou } from './command-center/inbox-store';
import { ProjectGroupColorsContext } from './command-center/project-colors';
import { CoachMark } from './practice/coach-mark';
import { PRACTICE_STEPS } from './practice/practice-content';
import { PracticeOffer } from './practice/practice-offer';
import { PracticeColumn, PracticeTitleChip } from './practice/practice-panel';
import { PracticeProjectPresetContext } from './practice/practice-project-preset';
import { PracticeSampleContext } from './practice/practice-sample-context';
import {
  hasSampleItems,
  needsSampleProject,
  practiceActive,
  practicePanelShown,
  practiceStepView,
  projectTeamOf,
} from './practice/practice-steps';
import { useSampleRemoval } from './practice/removal-dialog';
import { usePractice } from './practice/use-practice';
import { addInitialOf, type McpAddInitial } from './settings/mcp-server-draft';
import { needsYou as serverNeedsYou } from './settings/mcp-server-needs';
import { useSearchModelFailureNotice } from './settings/search';
import type { SettingsSection } from './settings/Settings';
import {
  settingsWaitingCounts,
  settingsWaitingTitles,
} from './settings/settings-attention';
import { SETTINGS_PAGE_BACK_OWNER } from './settings/settings-sections';
import { useCliAttention } from './settings/use-cli-attention';
import { useMemoryWaitingCount } from './settings/use-memory-waiting-count';
import { useSuggestedRepliesStatus } from './settings/use-suggested-replies-status';

const Settings = pageChunk(() =>
  import('./settings/Settings').then((m) => m.Settings),
);
const Tasks = pageChunk(() => import('./tasks/Tasks').then((m) => m.Tasks));
const Scheduled = pageChunk(() =>
  import('./scheduled/Scheduled').then((m) => m.Scheduled),
);
const Projects = pageChunk(() =>
  import('./projects/Projects').then((m) => m.Projects),
);
const Knowledge = pageChunk(() =>
  import('./knowledge/Knowledge').then((m) => m.Knowledge),
);
const Mcp = pageChunk(() => import('./mcp/Mcp').then((m) => m.Mcp));

/** The item an address names, null for one that names a page alone. */
function itemOf(route: Route): string | null {
  switch (route.view) {
    case 'chats':
      return route.runId;
    case 'agents':
      return route.agentId;
    case 'teams':
      return route.slug;
    case 'projects':
      return route.projectId;
    case 'scheduled':
      return route.scheduleId;
    case 'knowledge':
      return route.documentId;
    case 'settings':
      return route.section;
    default:
      return null;
  }
}

/** What a back arrow calls the item it returns to. */
const ITEM_WORDS: Partial<Record<AppView, string>> = {
  chats: 'the chat',
  agents: 'the agent',
  teams: 'the team',
  projects: 'the project',
  scheduled: 'the schedule',
  knowledge: 'the document',
};

/** What this device kept while the Tasks section showed one project at a time. */
const RETIRED_KEYS = [
  'geniro:board:project',
  'geniro:board:project-folds',
  'geniro:scheduled:project',
  'geniro:column-hidden:tasks',
];

/** In the order the rail and the tabs name them. */
const PAGE_CHUNKS = [
  Tasks,
  AgentsPage,
  Teams,
  Knowledge,
  Mcp,
  Projects,
  Scheduled,
  Settings,
];

type Phase = 'loading' | 'onboarding' | 'ready';

const isChatSearchChord = (event: KeyboardEvent): boolean =>
  matchesShortcut(event, 'chat-search');

/**
 * The address for this shell's current state — the write half of the hash
 * sync in `App`.
 *
 * `openRunId` is the thread CHATS reports as open, never `threadRequest`.
 * Those look interchangeable and are opposites: the request is inbound and
 * one-shot (Chats clears it through `onRunOpened` the moment it honours it,
 * and a click in its own sidebar never sets it), so an address built from it
 * names a thread for one render and nothing afterwards — which is no address
 * at all for a link meant to be copied and sent.
 *
 * `teams`/`tasks` pick their own open item internally (the builder's
 * selection, the board's project), so from here they are addressed by view
 * alone. `projects` is addressed by the project its page reports on show, and
 * `settings` by its section only while that section is open, the list being the
 * bare view.
 */
function currentRoute(
  view: AppView,
  openRunId: string | null,
  shownProjectId: string | null,
  shownDocumentId: string | null,
  settingsPage: SettingsSection | null,
  shownScheduleId: string | null,
  mcpProjectId: string | null,
  managerOpen: boolean,
  shownAgentId: string | null,
): Route {
  switch (view) {
    case 'chats':
      return managerOpen
        ? { view: 'command-center' }
        : { view: 'chats', runId: openRunId };
    case 'agents':
      return { view: 'agents', agentId: shownAgentId };
    case 'teams':
      return { view: 'teams', slug: null };
    case 'tasks':
      return { view: 'tasks', projectId: null };
    case 'initiatives':
      return { view: 'initiatives' };
    case 'scheduled':
      return { view: 'scheduled', scheduleId: shownScheduleId };
    case 'projects':
      return { view: 'projects', projectId: shownProjectId };
    case 'knowledge':
      return { view: 'knowledge', documentId: shownDocumentId };
    case 'mcp':
      return { view: 'mcp', projectId: mcpProjectId };
    case 'settings':
      return { view: 'settings', section: settingsPage };
  }
}

/** The view an address opens; the manager's own address is the Chats page. */
function viewOf(view: Route['view']): AppView {
  return view === 'command-center' ? 'chats' : view;
}

// A socket failure this soon after a Retry brought the daemon back is the socket catching up.
const RETRY_SETTLE_MS = 6_000;
/** How often a phone asks a Mac that did not answer, while the page is on screen. */
const STATUS_RETRY_MS = 5_000;
const SETTINGS_BACK_OWNERS = [SETTINGS_PAGE_BACK_OWNER];

// Main's autopilot holds no socket until it finds a project armed, so a switch just turned on is told to it here.
function nudgeAutopilotOn(event: ProjectsChangedEvent): void {
  if (!event.textsOnly) {
    void window.geniro.nudgeAutopilot().catch(() => undefined);
  }
}

async function readDaemonLaunch(): Promise<string | null> {
  return (await window.geniro.getDaemonHandle())?.startedAt ?? null;
}

export function App(): React.JSX.Element {
  // Read once, before the first render decides anything: a pasted link must
  // land on its own view/thread from the FIRST paint, which only a lazy
  // `useState` initialiser can do — a `useEffect` runs after that paint.
  const [initialRoute] = useState(() => parseRoute(window.location.hash));
  const [phase, setPhase] = useState<Phase>('loading');
  const [onboardingRerun, setOnboardingRerun] = useState(false);
  useReportOverlayOpen(onboardingRerun);
  /** Why the page's first question to main went unanswered; null once it is. */
  const [statusError, setStatusError] = useState<string | null>(null);
  const [chatLaunch, setChatLaunch] = useState<
    CliKind | `agent:${string}` | null
  >(null);
  const [teamLaunch, setTeamLaunch] = useState<TeamLaunch | null>(null);
  // A library team the chat screen asked the builder to open.
  const [teamRequest, setTeamRequest] = useState<string | null>(() =>
    initialRoute?.view === 'teams' ? initialRoute.slug : null,
  );
  const [view, setView] = useState<AppView>(() =>
    viewOf(initialRoute?.view ?? 'chats'),
  );
  /** Which of the two pages of the board was shown last: off screen it stays that one, with what stood open on it. */
  const tasksPageRef = useRef<'tasks' | 'initiatives'>('tasks');
  if (view === 'tasks' || view === 'initiatives') {
    tasksPageRef.current = view;
  }
  /** An agent a link asked the Agents page to open, and the one it shows. */
  const [newAgentRequest, setNewAgentRequest] = useState<string | null>(null);
  const [agentRequest, setAgentRequest] = useState<string | null>(() =>
    initialRoute?.view === 'agents' ? initialRoute.agentId : null,
  );
  const [shownAgentId, setShownAgentId] = useState<string | null>(() =>
    initialRoute?.view === 'agents' ? initialRoute.agentId : null,
  );
  /** The manager is what the Chats page shows, in place of a thread. */
  const [managerOpen, setManagerOpen] = useState(
    () => initialRoute?.view === 'command-center',
  );
  const [managerSlot, setManagerSlot] = useState<HTMLElement | null>(null);
  /** Where the terminal docks: the foot of the open chat, else of the window. */
  const [chatFoot, setChatFoot] = useState<HTMLElement | null>(null);
  const [terminalFoot, setTerminalFoot] = useState<HTMLElement | null>(null);
  /**
   * A thread another view asked to have opened, held until `Chats` takes it.
   *
   * The board's cards each carry a run — a task IS a conversation with an
   * agent — and "open the thread this card is being worked in" therefore has
   * to cross two screens. It is App state for the same reason the view is:
   * `Chats` owns which run is active but not which SCREEN is on show, and a
   * jump has to do both. The same split the notification path already uses,
   * except that one is two independent listeners on one main-process event and
   * this one has no event to share, so the run id travels as a prop and is
   * cleared by the callback once opened.
   *
   * A pasted `#/chats/<runId>` link seeds this the same way: it is a request
   * to open that thread, which `Chats` takes exactly as it takes one from
   * `Tasks`.
   */
  const [threadRequest, setThreadRequest] = useState<string | null>(() =>
    initialRoute?.view === 'chats' ? initialRoute.runId : null,
  );
  /**
   * The thread `Chats` reports as OPEN — the outbound twin of the request
   * above, and the only one of the two the address may be built from.
   *
   * Seeded from a deep link so the first paint's address already names the
   * thread being opened; `Chats` overwrites it the moment it has one.
   */
  const [openRunId, setOpenRunId] = useState<string | null>(() =>
    initialRoute?.view === 'chats' ? initialRoute.runId : null,
  );
  /** What `threadRequest`'s thread opens with in its composer, when it has nothing there. */
  const [threadDraft, setThreadDraft] = useState<string | null>(null);
  /** Inbound and one-shot, like `threadRequest`: show this message of the manager's chat. */
  const [managerMessage, setManagerMessage] = useState<ThreadMessage | null>(
    null,
  );
  const [beforeSendGuards] = useState(createBeforeSendGuards);
  /** Inbound and one-shot, like `threadRequest`: open this thread's processes. */
  const [processesRequest, setProcessesRequest] = useState<string | null>(null);
  /** Inbound and one-shot, like `threadRequest`; `shownProjectId` is its outbound twin. */
  const [projectRequest, setProjectRequest] = useState<ProjectsRequest | null>(
    () =>
      initialRoute?.view === 'projects' && initialRoute.projectId !== null
        ? { projectId: initialRoute.projectId, section: initialRoute.section }
        : null,
  );
  const [shownProjectId, setShownProjectId] = useState<string | null>(() =>
    initialRoute?.view === 'projects' ? initialRoute.projectId : null,
  );
  /** Inbound and one-shot; `shownScheduleId` is its outbound twin. */
  const [scheduleRequest, setScheduleRequest] =
    useState<ScheduledRequest | null>(() =>
      initialRoute?.view === 'scheduled' && initialRoute.scheduleId !== null
        ? { scheduleId: initialRoute.scheduleId }
        : null,
    );
  const [shownScheduleId, setShownScheduleId] = useState<string | null>(() =>
    initialRoute?.view === 'scheduled' ? initialRoute.scheduleId : null,
  );
  /** The project the Tasks section is narrowed to, the same on its every page. */
  const [taskProject, chooseTaskProject] = useStoredProject(
    'geniro:tasks:project',
  );
  useEffect(() => {
    for (const key of RETIRED_KEYS) {
      localStorage.removeItem(key);
    }
  }, []);
  /** The pages of the Tasks section where something waits, as the board reports them. */
  const [taskWaits, setTaskWaits] = useState<Partial<Record<AppView, boolean>>>(
    {},
  );
  const [boardProjectRequest, setBoardProjectRequest] =
    useState<BoardRequest | null>(() =>
      initialRoute?.view === 'tasks' && initialRoute.projectId !== null
        ? { projectId: initialRoute.projectId }
        : null,
    );
  /** Inbound and one-shot; `shownDocumentId` is its outbound twin. */
  const [knowledgeRequest, setKnowledgeRequest] =
    useState<KnowledgeRequest | null>(() =>
      initialRoute?.view === 'knowledge' && initialRoute.documentId !== null
        ? { documentId: initialRoute.documentId }
        : null,
    );
  const [shownDocumentId, setShownDocumentId] = useState<string | null>(() =>
    initialRoute?.view === 'knowledge' ? initialRoute.documentId : null,
  );
  /** The project the Connections page is narrowed to. */
  const [mcpPlace, setMcpPlace] = useState<string | null>(
    initialRoute?.view === 'mcp' ? initialRoute.projectId : null,
  );
  const [knowledgePlace, setKnowledgePlace] = useState<string | null>(null);
  const knowledgeDraft = useRef<KnowledgeDraft | null>(null);
  const knowledgeList = useRef<KnowledgeListPlace>({
    status: 'active',
    search: '',
    top: 0,
  });
  const mcpList = useRef<McpListPlace>({
    place: null,
    search: '',
    scroll: { current: { of: '', top: 0 } },
  });
  const scheduledScroll = useRef<KeptScroll>({ of: '', top: 0 });
  /** Every thread's wait, ranked, as `Chats` reports it. */
  const [waiting, setWaiting] = useState<readonly WaitReading[]>([]);
  // Teams mounts lazily on first visit, then stays mounted (hidden) like
  // Chats — unmounting on nav used to silently discard every unsaved builder
  // edit when the user glanced at Chats/Settings mid-composition.
  const [teamsMounted, setTeamsMounted] = useState(false);
  const [agentsMounted, setAgentsMounted] = useState(false);
  // Same latch, same reason: the board holds a selected project, a scroll
  // position and a half-finished drag, none of which survive a remount.
  const [tasksMounted, setTasksMounted] = useState(false);
  /**
   * Which pane Settings opens on — HERE rather than inside Settings because
   * another screen can ask for one: Settings is unmounted while hidden, so a
   * section it remembered privately would be forgotten between visits and,
   * worse, could not be set from outside at all.
   */
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(() =>
    initialRoute?.view === 'settings' && initialRoute.section !== null
      ? initialRoute.section
      : 'general',
  );
  if (view === 'teams' && !teamsMounted) {
    setTeamsMounted(true);
  }
  if (view === 'agents' && !agentsMounted) {
    setAgentsMounted(true);
  }
  if (sectionOf(view) === 'tasks' && !tasksMounted) {
    setTasksMounted(true);
  }
  const [connected, setConnected] = useState(false);
  const [handle, setHandle] = useState<DaemonHandle | null>(null);
  /**
   * Why the daemon is not answering, in its own words. Held even while a retry
   * is in flight — clearing it on every attempt would blank the one sentence
   * explaining the failure several times a second, since Socket.IO retries on
   * its own schedule.
   */
  const [connectionError, setConnectionError] = useState<string | null>(null);
  /**
   * Why the daemon could not be STARTED — the supervisor's own reason, while
   * no handle has ever arrived. Kept apart from `connectionError`: a start
   * still in flight is not a failure and the startup screen says so, while a
   * socket that dropped after the daemon answered is the banner's business.
   */
  const [startError, setStartError] = useState<string | null>(null);
  /** When the shell began waiting for a daemon — the startup screen's clock. */
  const [waitingSince, setWaitingSince] = useState(() => Date.now());
  /** The data migration a starting daemon is running, as the supervisor reports it. */
  const [migrating, setMigrating] = useState<DaemonMigration | null>(null);
  const handleRef = useRef<DaemonHandle | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  /**
   * Whether the user has pressed the rail's update control this launch.
   *
   * The only thing that turns a failed install into something the status row
   * reports: a background CHECK that could not reach GitHub is not a fault
   * they asked about. There is no longer a DISMISSED version beside it — the
   * offer lives in the status row now, at the size of the row, so there is
   * nothing to wave away and nothing interrupting a view to be waved away from.
   */
  const [updateEngaged, setUpdateEngaged] = useState(false);
  const narrowViewport = useNarrowViewport();
  const heldTabBar = useHeldTabBar();
  useVisibleViewport();
  const visiblePage = useVisiblePage(heldTabBar);
  /** Bumped to open the chat search: the title bar's field and ⌘K. */
  const [chatSearchSignal, setChatSearchSignal] = useState(0);
  const [chatCommand, setChatCommand] = useState<ChatCommand | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /**
   * Bumped when a view's own tab is pressed while it is on show, or a link asks
   * for its first page: the phone's way back to the chat list, for one.
   */
  const [homeSignals, setHomeSignals] = useState<
    Partial<Record<AppView, number>>
  >({});
  const showFirstPage = useLatestCallback(
    (of: AppView): void =>
      setHomeSignals((signals) => ({
        ...signals,
        [of]: (signals[of] ?? 0) + 1,
      })),
    [],
  );
  /**
   * Whether Settings shows a SECTION rather than its list of sections, on a
   * phone. Here rather than inside Settings for `settingsSection`'s reason:
   * Settings is unmounted while hidden, and a jump from another screen
   * ("Manage fast actions") must land in the section, not on the list.
   */
  const [settingsSectionOpen, setSettingsSectionOpen] = useState(
    () => initialRoute?.view === 'settings' && initialRoute.section !== null,
  );
  const [memoryFocus, setMemoryFocus] = useState<string | null>(null);
  const [memoryConflictsRequest, setMemoryConflictsRequest] = useState(false);
  const settingsWayBackRef = useRef<WayBack | null>(null);
  /** Leaves the section for the list, or for the screen a link was pressed on — see `usePhoneBackEntry`. */
  const settingsBack = usePhoneBackEntry(
    'settings',
    narrowViewport && view === 'settings' && settingsSectionOpen,
    () => {
      setSettingsSectionOpen(false);
      settingsWayBackRef.current?.go();
    },
    { stackedOwners: SETTINGS_BACK_OWNERS },
  );
  const projectPart = useRef<ProjectPart | null>(null);
  const noteProjectPart = useLatestCallback(
    (part: ProjectPart | null): void => {
      projectPart.current = part;
    },
    [],
  );
  const [shownTeamSlug, setShownTeamSlug] = useState<string | null>(null);
  const shownCard = useRef<ShownCard | null>(null);
  const noteShownCard = useLatestCallback((card: ShownCard | null): void => {
    shownCard.current = card;
  }, []);
  /** Shows again the screen a link was pressed on; an item a page still shows is not opened a second time. */
  const showAgain = useLatestCallback(
    (at: {
      view: AppView;
      id: string | null;
      part: ProjectPart | null;
      card: ShownCard | null;
    }): void => {
      if (at.view === 'projects') {
        setProjectRequest({ projectId: at.id, section: at.part });
      }
      if (at.card !== null && at.card.taskId !== shownCard.current?.taskId) {
        const { projectId, taskId, within } = at.card;
        setBoardProjectRequest({ projectId, taskId, within });
      }
      if (at.id !== null) {
        if (at.view === 'chats' && at.id !== openRunId) {
          setThreadRequest(at.id);
        } else if (at.view === 'agents' && at.id !== shownAgentId) {
          setAgentRequest(at.id);
        } else if (at.view === 'teams' && at.id !== shownTeamSlug) {
          setTeamRequest(at.id);
        } else if (at.view === 'scheduled') {
          setScheduleRequest({ scheduleId: at.id });
        } else if (at.view === 'knowledge') {
          setKnowledgeRequest({ documentId: at.id });
        } else if (at.view === 'settings') {
          setSettingsSection(at.id as SettingsSection);
          setSettingsSectionOpen(true);
        }
      }
      setView(at.view);
    },
    [],
  );
  const {
    cameFrom,
    note: noteJump,
    reset: forgetJumps,
  } = useCameFrom(() => {
    const shown: Partial<Record<AppView, string | null>> = {
      chats: openRunId,
      agents: shownAgentId,
      teams: shownTeamSlug,
      projects: shownProjectId,
      scheduled: shownScheduleId,
      knowledge: shownDocumentId,
      settings: settingsSectionOpen ? settingsSection : null,
    };
    const card =
      view === 'tasks' || view === 'initiatives' ? shownCard.current : null;
    const id = card?.taskId ?? shown[view] ?? null;
    const part = projectPart.current;
    const page = navItem(view).label;
    return {
      view,
      id,
      label:
        card?.label ?? (id === null ? undefined : ITEM_WORDS[view]) ?? page,
      page: card?.name ?? page,
      go: () => showAgain({ view, id, part, card }),
    };
  });
  settingsWayBackRef.current = useWayBackOf(
    cameFrom,
    'settings',
    view === 'settings' && settingsSectionOpen ? settingsSection : null,
  );
  const terminals = useTerminalTabs();
  /** The open thread's folder, reported up by `Chats` — where a new terminal starts. */
  const [chatFolder, setChatFolder] = useState<string | null>(null);
  const update = useUpdateState();
  const whatsNew = useWhatsNew(CHANGELOG);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideSettled, setGuideSettled] = useState(false);
  const guideChecked = useRef(false);
  const clientRef = useRef<DaemonClient | null>(null);
  // One set of clients per launch handle. Built here rather than inside the
  // panel so a toggle does not construct five API objects, and so the UI error
  // reporter below can share them.
  const apis = useMemo(
    () => (handle ? createDaemonApis(handle) : null),
    [handle],
  );
  const pluginPageUrl = useMemo(
    () => (handle ? pluginPageUrlOf(handle) : null),
    [handle],
  );
  const heldRuns = useHeldRuns(apis, clientRef.current, readDaemonLaunch);
  const savedAgents = useSavedAgents(apis?.agentLibrary ?? null);
  const machinePlaces = useMachinePlacesRead(
    apis?.machines ?? null,
    clientRef.current,
  );
  // What waits on the user is read once, for every screen, by InboxHost into
  // this store: only the places that draw it redraw with it, never the shell.
  const [inbox] = useState(createInboxStore);
  const [groupColors, setGroupColors] = useState<
    ReadonlyMap<string, ProfileColor>
  >(() => new Map());
  const needsYou = useNeedsYou(inbox);
  const [boardWaits, setBoardWaits] = useState<ReadonlyMap<
    string,
    BoardWait
  > | null>(null);
  const [awaitingReply, setAwaitingReply] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // The app's ONE capabilities read, provided around every view — the whole
  // answer, and the agent identities out of it — so no screen reads it again.
  const capabilities = useCapabilities(apis?.capabilities ?? null);
  const loadAvatarImage = useLatestCallback(
    async (id: string): Promise<string> => {
      if (apis === null) {
        throw new Error('daemon unavailable');
      }
      return (await apis.teams.getTeamAvatar({ id })).dataUri;
    },
    [apis],
  );
  const uploadAvatarCrop = useLatestCallback(
    async (cropOf: string, data: string): Promise<void> => {
      if (apis === null) {
        throw new Error('daemon unavailable');
      }
      await apis.teams.uploadTeamAvatar({
        uploadTeamAvatarDto: { data, cropOf },
      });
    },
    [apis],
  );
  /** Whether the title bar's Activity panel is open — the only time it polls. */
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityPage, setActivityPage] = useState<ActivityPage>('top');
  const appProcesses = useAppProcesses(apis, activityOpen);
  const agentSlots = useAgentSlots(
    narrowViewport ? null : apis,
    narrowViewport ? null : clientRef.current,
  );
  const agentIdentities = useAgentIdentities(capabilities.capabilities);
  const remote = isRemoteRuntime();
  const practice = usePractice(
    remote ? null : apis,
    remote ? null : clientRef.current,
    capabilities.capabilities?.agents[0]?.agent ?? null,
  );
  const [coachStep, setCoachStep] = useState<PracticeStepId | null>(null);
  const [chatListRefresh, setChatListRefresh] = useState(0);
  const practiceShown = practicePanelShown(practice.practice, remote);
  /** A step of the sample project is shown on the way to making one while there is none. */
  const coachedId = (step: PracticeStepId): PracticeStepId =>
    practice.sampleProjectMissing && needsSampleProject(step)
      ? 'project'
      : step;
  const coachedStep =
    coachStep === null
      ? undefined
      : PRACTICE_STEPS.find((step) => step.id === coachedId(coachStep));
  const coachedRunId =
    coachedStep === undefined || coachedStep.sampleTitle === null
      ? null
      : (practice.practice.sample.runIds[PRACTICE_STEPS.indexOf(coachedStep)] ??
        practice.practice.sample.runIds[0] ??
        null);

  useEffect(() => {
    if (
      coachStep !== null &&
      (practice.practice.steps[coachStep] === 'done' ||
        !practiceActive(practice.practice))
    ) {
      setCoachStep(null);
    }
  }, [coachStep, practice.practice]);

  const openManager = useLatestCallback((): void => {
    setManagerOpen(true);
    setView('chats');
  }, []);
  const managerMessageTaken = useLatestCallback(
    (): void => setManagerMessage(null),
    [],
  );
  const showPracticeStep = useLatestCallback((step: PracticeStepId): void => {
    setView(practiceStepView(coachedId(step)));
    setCoachStep(step);
  }, []);

  const beginPractice = useLatestCallback(
    async (answeringOffer = false): Promise<boolean> => {
      if (!(await practice.start({ answeringOffer }))) {
        return false;
      }
      setChatListRefresh((count) => count + 1);
      setView('chats');
      return true;
    },
    [practice],
  );
  const practiceRestart = useSampleRemoval(
    practice,
    () => void beginPractice(),
  );

  /** Starts the practice, first offering to remove what an earlier one left. */
  const startPractice = useLatestCallback(
    async (answeringOffer = false): Promise<boolean> => {
      if (hasSampleItems(practice.practice)) {
        practiceRestart.ask();
        return true;
      }
      return beginPractice(answeringOffer);
    },
    [practice, practiceRestart, beginPractice],
  );

  const continuePractice = useLatestCallback((): void => {
    practice.setHidden(false);
    setView('chats');
  }, [practice]);

  /** Help, the offer card and onboarding's Learn by doing: continue a running practice, else start one. */
  const openPractice = useLatestCallback(
    async (answeringOffer = false): Promise<boolean> => {
      if (practiceActive(practice.practice)) {
        continuePractice();
        return true;
      }
      return startPractice(answeringOffer);
    },
    [practice, continuePractice, startPractice],
  );

  const [practiceQueued, setPracticeQueued] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const offerChecked = useRef(false);
  const [offerSettled, setOfferSettled] = useState(false);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const migrationChecked = useRef(false);
  const [migrationSettled, setMigrationSettled] = useState(false);

  useEffect(() => {
    if (
      !practiceQueued ||
      phase !== 'ready' ||
      apis === null ||
      practice.busy !== null
    ) {
      return;
    }
    setPracticeQueued(false);
    void openPractice().then((opened) => {
      if (!opened) {
        setOfferOpen(true);
      }
    });
  }, [practiceQueued, phase, apis, practice.busy, openPractice]);

  const answerOffer = useLatestCallback(
    async (start: boolean): Promise<void> => {
      if (start && !(await openPractice(true))) {
        return;
      }
      setOfferOpen(false);
      practice.markOfferShown();
    },
    [openPractice, practice],
  );

  /**
   * The menu bar's Clear Agent Cache: forget, then RELOAD.
   *
   * The reload is the whole of the renderer's half. `useAgentVocabulary`
   * caches per hook INSTANCE — the composer holds three, the graph inspector
   * three more — so the daemon forgetting is only half a press, and a reload
   * drops every one of them along with the rest of this window's state. It
   * also replaced the confirmation line this first shipped with, on the
   * report: "нам не нужно вот это добавлять… просто должен перезагружать".
   * A reload is its own confirmation, and it costs the composer's unsent text,
   * which is the trade the row is understood to make.
   *
   * ONLY after the daemon has answered, and never on a failure: reloading
   * first would refill the caches from the daemon that has not cleared them
   * yet, and reloading after one would hide the failure behind a window that
   * looks like it worked. A failure goes to the daemon's log instead, which is
   * where every other renderer failure goes.
   */
  const clearAgentCaches = useLatestCallback((): void => {
    if (!apis) {
      // No daemon, so no cache to clear — and the connection banner is already
      // on screen saying so.
      return;
    }
    void apis.agents
      .clearAgentCaches()
      .then(() => window.location.reload())
      .catch((err: unknown) => {
        void apis.diagnostics
          .recordUiLog({
            uiLogDto: {
              level: 'error',
              message: `clearing the agent cache failed: ${err instanceof Error ? err.message : String(err)}`,
              context: { kind: 'clear-agent-cache' },
            },
          })
          .catch(() => undefined);
      });
  }, [apis]);

  useEffect(
    () => window.geniro.onClearAgentCaches(clearAgentCaches),
    [clearAgentCaches],
  );

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(
    () =>
      window.geniro.onOpenGuide(() => {
        if (phaseRef.current === 'ready') {
          setGuideOpen(true);
        }
      }),
    [],
  );
  useEffect(
    () =>
      window.geniro.onOpenPractice(() => {
        if (phaseRef.current !== 'onboarding') {
          setPracticeQueued(true);
        }
      }),
    [],
  );

  // A profile that finished onboarding before the guide existed sees it once,
  // after What's new has had its turn; finishing onboarding marks it seen.
  useEffect(() => {
    if (
      guideChecked.current ||
      !whatsNew.settled ||
      phase !== 'ready' ||
      isRemoteRuntime()
    ) {
      return;
    }
    guideChecked.current = true;
    void window.geniro
      .getSettings()
      .then((settings) => {
        if (settings.onboardingComplete && !settings.featureGuideShown) {
          setGuideOpen(true);
        }
      })
      .catch(() => undefined)
      .finally(() => setGuideSettled(true));
  }, [whatsNew.settled, phase]);

  // The CLIs' MCP servers are offered for a move once, on the computer, after
  // What's new and the guide have had their turn, and only when there is
  // something to move.
  useEffect(() => {
    if (
      migrationChecked.current ||
      remote ||
      phase !== 'ready' ||
      apis === null ||
      !guideSettled ||
      guideOpen
    ) {
      return;
    }
    migrationChecked.current = true;
    void window.geniro
      .getSettings()
      .then(async (settings) => {
        if (!settings.onboardingComplete || settings.mcpMigrationOffered) {
          return;
        }
        if ((await countServersToMove(apis.mcpRegistry, apis.teams)) > 0) {
          setMigrationOpen(true);
        }
      })
      .catch(() => undefined)
      .finally(() => setMigrationSettled(true));
  }, [remote, phase, apis, guideSettled, guideOpen]);

  // A profile that finished onboarding before the practice existed is offered
  // it once, on the computer, after What's new, the guide and the MCP move
  // have had their turn.
  useEffect(() => {
    if (
      offerChecked.current ||
      remote ||
      phase !== 'ready' ||
      !migrationSettled ||
      migrationOpen
    ) {
      return;
    }
    offerChecked.current = true;
    void window.geniro
      .getSettings()
      .then((settings) => {
        if (
          settings.onboardingComplete &&
          !settings.practice.offerShown &&
          settings.practice.startedAt === null &&
          !settings.practice.chipRemoved
        ) {
          setOfferOpen(true);
        }
      })
      .catch(() => undefined)
      .finally(() => setOfferSettled(true));
  }, [remote, phase, migrationSettled, migrationOpen]);

  /** Opens a view from the menu or another page. Connections always opens on every server, where whatever its count calls to stands. */
  const openView = useLatestCallback((next: AppView): void => {
    forgetJumps();
    if (next === 'mcp') {
      setMcpPlace(null);
    }
    setView(next);
  }, []);
  const pluginHost = useMemo(
    () => ({
      client: clientRef.current,
      onOpenMcpServers: () => openView('mcp'),
      onOpenSettings: (section: SettingsSection) => {
        noteJump('settings', section);
        setSettingsSection(section);
        setSettingsSectionOpen(true);
        setView('settings');
      },
    }),
    [apis, openView],
  );
  const closeMigration = useLatestCallback((): void => {
    setMigrationOpen(false);
    void window.geniro
      .updateSettings({ mcpMigrationOffered: true })
      .catch(() => undefined);
  }, []);
  const [mcpAddRequest, setMcpAddRequest] = useState<McpAddInitial | null>(
    null,
  );
  const addMcpByHand = useLatestCallback(
    (server: McpDiscoveredServer): void => {
      closeMigration();
      setMcpAddRequest(addInitialOf(server));
      openView('mcp');
    },
    [closeMigration, openView],
  );

  const closeGuide = useLatestCallback((): void => {
    setGuideOpen(false);
    void window.geniro
      .updateSettings({ featureGuideShown: true })
      .catch(() => undefined);
  }, []);

  // A quit asks every window to post the line measurements it still holds, before the daemon stops
  // (`main/line-measurement-flush.ts`). Answered here, in the always-mounted shell, so a window with
  // nothing to post answers at once rather than waiting out main's bound.
  useEffect(() => window.geniro.onFlushLineMeasurements(answerLineFlush), []);
  useEffect(() => window.geniro.onSaveEdits(answerSaveEdits), []);

  const [startingAfterRetry, setStartingAfterRetry] = useState(false);
  const [startingElsewhere, setStartingElsewhere] = useState(false);
  const startingSinceRef = useRef<number | null>(null);
  const lossProbeRef = useRef(0);
  const holdStarting = useLatestCallback((since: number | null): void => {
    startingSinceRef.current = since;
    setStartingAfterRetry(since !== null);
  }, []);
  const followStart = useLatestCallback(
    (phase: DaemonStartPhase): void => {
      if (connected) {
        setStartingElsewhere(false);
        return;
      }
      setStartingElsewhere(phase === 'starting');
      if (phase !== 'starting') {
        holdStarting(phase === 'started' ? Date.now() : null);
      }
      if (phase === 'started' && isRemoteRuntime()) {
        clientRef.current?.reconnectNow();
      }
    },
    [holdStarting],
  );
  const reportSocketLoss = useLatestCallback((): void => {
    const since = startingSinceRef.current;
    if (since !== null && Date.now() - since < RETRY_SETTLE_MS) {
      return;
    }
    holdStarting(null);
    if (!isRemoteRuntime()) {
      setConnectionError(socketFailureReason(null));
      return;
    }
    setConnectionError((held) => held ?? socketFailureReason(true));
    lossProbeRef.current += 1;
    const asked = lossProbeRef.current;
    void macAnswers().then((answers) => {
      if (asked === lossProbeRef.current) {
        setConnectionError(socketFailureReason(answers));
      }
    });
  }, [holdStarting]);

  const attachDaemon = useLatestCallback(
    (daemonHandle: DaemonHandle): boolean => {
      // The launch's start answers twice — the `onDaemonRestarted` push and the
      // mount's own `ensureDaemon`, which joins that same start — and a second
      // attach of one handle would only drop a socket that is already opening.
      // A closed or daemon-ended client is replaced even for the same handle.
      const held = handleRef.current;
      if (
        held !== null &&
        clientRef.current?.isActive() === true &&
        held.host === daemonHandle.host &&
        held.port === daemonHandle.port &&
        held.token === daemonHandle.token
      ) {
        return true;
      }
      handleRef.current = daemonHandle;
      setStartError(null);
      setMigrating(null);
      // Published for the DevTools extension's Geniro panel, which runs in an
      // extension origin with no preload and no module graph of ours — its only
      // channel to this page is `inspectedWindow.eval`, so the host, port and
      // per-launch token have to be reachable from a plain global. Re-published
      // on every attach because a daemon restart rotates the token, and a panel
      // holding the old one would be silently unauthorised.
      //
      // Not a leak: this is a loopback session token the renderer already holds
      // and sends on every request, in a window only this app loads.
      (window as unknown as { __geniroDaemon: DaemonHandle }).__geniroDaemon =
        daemonHandle;
      clientRef.current?.close();
      setConnected(false);
      const client = new DaemonClient(daemonHandle, {
        onOpen: () => {
          setConnected(true);
          // Cleared only on a connection that actually OPENED — the one event
          // that proves the previous reason no longer holds.
          setConnectionError(null);
          holdStarting(null);
          lossProbeRef.current += 1;
        },
        onClose: () => {
          setConnected(false);
          reportSocketLoss();
        },
        onError: () => {
          setConnected(false);
          reportSocketLoss();
        },
      });
      client.onTeamsChanged(announceTeamsChanged);
      client.onSavedAgentsChanged(announceSavedAgentsChanged);
      client.onReconnect(announceSavedAgentsChanged);
      client.onRunStatus(({ pullRequestMerged }) => {
        if (pullRequestMerged !== undefined) {
          announcePullRequestMerged(pullRequestMerged);
        }
      });
      if (!isRemoteRuntime()) {
        client.onProjectsChanged(nudgeAutopilotOn);
      }
      if (isRemoteRuntime()) {
        client.onAppSettingsChanged(announceRemoteSettingsChanged);
        client.onReconnect(announceRemoteSettingsChanged);
      }
      clientRef.current = client;
      client.connect();
      setHandle(daemonHandle);
      return false;
    },
    [],
  );

  const connectDaemon = useLatestCallback(
    async ({ retry }: { retry: boolean } = { retry: false }): Promise<void> => {
      setReconnecting(true);
      try {
        // Always ENSURES, on mount as on a Retry. On mount the launch's own start
        // is usually still in flight, and `ensureDaemon` joins it rather than
        // starting a second — so its answer is the one signal for both endings:
        // the handle once the daemon listens, or the supervisor's reason when it
        // gave up. Reading the handle instead answered "none" mid-boot, which
        // the window used to show as a red "not connected" on every launch.
        const kept = attachDaemon(await window.geniro.ensureDaemon());
        if (retry) {
          holdStarting(Date.now());
          if (kept) {
            clientRef.current?.reconnectNow();
          }
        }
      } catch (err) {
        setConnected(false);
        holdStarting(null);
        if (handleRef.current === null) {
          setStartError(
            err instanceof Error ? err.message : SERVICE_NOT_ANSWERING,
          );
        } else {
          setConnectionError(connectFailureReason(err, isRemoteRuntime()));
        }
      } finally {
        setReconnecting(false);
      }
    },
    [attachDaemon],
  );

  const daemonConnection = useMemo((): AlertStripConnection | null => {
    const reason = connectionError ?? startError;
    if (
      (handle === null && view !== 'settings') ||
      connected ||
      reason === null
    ) {
      return null;
    }
    return {
      reason,
      retrying: reconnecting || startingElsewhere || startingAfterRetry,
      onRetry: () => void connectDaemon({ retry: true }),
    };
  }, [
    handle,
    view,
    connected,
    startError,
    connectionError,
    reconnecting,
    startingElsewhere,
    startingAfterRetry,
    connectDaemon,
  ]);

  const readStatus = useLatestCallback(
    async (isCancelled: () => boolean = () => false): Promise<void> => {
      let status: Awaited<ReturnType<typeof window.geniro.getStatus>>;
      try {
        status = await window.geniro.getStatus();
      } catch (err) {
        if (!isCancelled()) {
          setStatusError(connectFailureReason(err, isRemoteRuntime()));
        }
        return;
      }
      if (isCancelled() || phaseRef.current !== 'loading') {
        return;
      }
      setStatusError(null);
      setTwelveHourClock(status.twelveHourClock);
      setMigrating(status.daemon.migrating);
      if (status.onboardingComplete) {
        setPhase('ready');
      } else {
        setPracticeQueued(false);
        setPhase('onboarding');
      }
      void connectDaemon();
    },
    [connectDaemon],
  );

  useEffect(() => {
    if (statusError === null) {
      return;
    }
    const again = (): void => {
      if (document.visibilityState === 'visible') {
        void readStatus();
      }
    };
    window.addEventListener('online', again);
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    const timer = remote ? setInterval(again, STATUS_RETRY_MS) : undefined;
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', again);
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [statusError, readStatus, remote]);

  useEffect(() => {
    let cancelled = false;
    const unsubscribeRestart = window.geniro.onDaemonRestarted(attachDaemon);
    const unsubscribeMigrating = window.geniro.onDaemonMigrating(setMigrating);
    const unsubscribeStarting = window.geniro.onDaemonStarting(followStart);
    void readStatus(() => cancelled);
    return () => {
      cancelled = true;
      unsubscribeRestart();
      unsubscribeMigrating();
      unsubscribeStarting();
      clientRef.current?.close();
    };
  }, [attachDaemon, readStatus, followStart]);

  const handleOnboardingDone = useLatestCallback(
    (destination?: FirstLaunch): void => {
      setPhase('ready');
      setOnboardingRerun(false);
      if (destination?.route === 'team' && destination.agent) {
        setTeamLaunch({ ...destination, agent: destination.agent });
        setView('teams');
      } else if (destination?.route === 'chat' && destination.agent) {
        setThreadRequest(null);
        setChatLaunch(destination.agent);
        setView('chats');
      } else if (destination?.route === 'practice' && !remote) {
        setView('chats');
        setPracticeQueued(true);
      } else if (destination?.route === 'explore') {
        setGuideOpen(true);
      }
      if (!handle) {
        void connectDaemon();
      }
    },
    [connectDaemon, handle, remote],
  );

  const countWorking = useLatestCallback(
    async (): Promise<number | null> =>
      apis === null ? null : countWorkingThreads(apis),
    [apis],
  );

  const runOnboardingAgain = useLatestCallback((): void => {
    setOnboardingRerun(true);
    setPracticeQueued(false);
    setPhase('onboarding');
  }, []);

  const closeOnboardingRerun = useLatestCallback((): void => {
    setOnboardingRerun(false);
    setPhase('ready');
  }, []);

  // This window's uncaught errors go to the daemon's log, so they outlive the
  // console and sit in order beside what the daemon was doing.
  useEffect(() => {
    if (!apis) {
      return;
    }
    return reportUiErrors(apis);
  }, [apis]);

  // The times this window stopped answering go to the Mac's own freeze log,
  // the phone's included, with no switch to turn on.
  useEffect(() => (apis ? recordUiFreezes(apis) : undefined), [apis]);

  useEffect(() => watchHardwareKeyboard(), []);

  useEffect(
    () => (connected ? preloadPages(PAGE_CHUNKS) : undefined),
    [connected],
  );

  // A run's banner brings the chat view with it — main has already raised the
  // window. Which thread it opens is `Chats`' own listener on the same channel;
  // it is split that way because the view is app state and the active run is
  // not. A search-model banner opens Settings on its Search page.
  useEffect(
    () =>
      window.geniro.onNotificationActivated((activation) => {
        inbox.opening.set(null);
        if (activation.kind === 'run') {
          setView('chats');
          return;
        }
        if (activation.kind === 'manager') {
          openManager();
          return;
        }
        if (activation.kind === 'schedule') {
          noteJump('scheduled', activation.scheduleId);
          setScheduleRequest({ scheduleId: activation.scheduleId });
          setView('scheduled');
          return;
        }
        setSettingsSection(activation.section);
        setSettingsSectionOpen(true);
        setView('settings');
      }),
    [],
  );
  useSearchModelFailureNotice(
    view === 'settings' && settingsSection === 'knowledge',
  );

  // ⌥⌘L opens the debug drawer, and since the title bar's trigger was removed
  // it is the only thing that does — which is the point rather than a gap: the
  // panel is a developer's answer to "what just happened", and it had been
  // occupying a slot in the one band every user sees. Settings' Diagnostics
  // section names the chord, so it is documented where somebody looking for it
  // would go.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // `event.code`, not `event.key`: with Alt held, macOS rewrites the key
      // for an `l` to `¬`, so matching on the character never fires.
      if (matchesShortcut(event, 'debug-log')) {
        event.preventDefault();
        setDebugOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleTerminal = useLatestCallback(
    (cwd: string | null) => terminals.toggle(cwd),
    [],
  );
  const toggleFolderTerminal = useLatestCallback(
    (cwd: string) => terminals.toggleFolder(cwd),
    [],
  );
  useTerminalShortcut(
    useLatestCallback(
      () => toggleTerminal(view === 'chats' ? chatFolder : null),
      [toggleTerminal, chatFolder, view],
    ),
    !remote,
  );

  /** The reading the last jump went to — where the cycle continues from. */
  const lastJumpRef = useRef<WaitReading | null>(null);
  const jumpAmong = (ranked: readonly WaitReading[]): WaitReading | null => {
    // The cycle continues only from the thread on show: from the board, or
    // after the user wandered to another thread, it starts at the longest wait.
    const onShow = view === 'chats' ? openRunId : null;
    const cursor =
      ranked.find(
        (reading) => reading.runId === onShow && waitsOnUser(reading.state),
      ) ?? (lastJumpRef.current?.runId === onShow ? lastJumpRef.current : null);
    const next = nextWaiting(ranked, cursor);
    // Re-opening the thread on show would reload its transcript and lose the
    // place the user scrolled to, for nothing.
    if (next === null || next.runId === onShow) {
      return null;
    }
    lastJumpRef.current = next;
    noteJump('chats', next.runId);
    setThreadRequest(next.runId);
    setView('chats');
    return next;
  };
  const jumpToNextWaiting = useLatestCallback((): void => {
    const { needs } = inbox.view.get();
    // A finish nobody opened asks nothing, so the cycle goes past it unless a card of its thread waits.
    jumpAmong(
      waiting.filter(
        ({ runId, state }) => state !== 'unseen' || needs.has(runId),
      ),
    );
  }, [waiting, view, openRunId, inbox]);
  /** The count's own press: the most urgent thread among what it counts, else the Inbox. */
  const openMostUrgent = useLatestCallback((): void => {
    const { needs } = inbox.view.get();
    if (jumpAmong(waiting.filter(({ runId }) => needs.has(runId))) === null) {
      inbox.opening.set({ key: null, option: null });
    }
  }, [waiting, view, openRunId, inbox]);
  useNextWaitingShortcut(jumpToNextWaiting);
  // A thread opened any other way ends the cycle: coming back to the last
  // jump's thread by hand later starts again at the longest wait.
  useEffect(() => {
    if (openRunId !== lastJumpRef.current?.runId) {
      lastJumpRef.current = null;
    }
  }, [openRunId]);
  const knowledgeCounts = useKnowledgeCounts(apis, clientRef.current);
  const mcpOverview = useMcpOverview(
    apis?.mcpRegistry ?? null,
    clientRef.current,
    view === 'mcp',
  );
  const mcpWaiting = (mcpOverview.servers ?? []).filter(serverNeedsYou).length;
  const schedules = useSchedules(apis, clientRef.current);
  const ackScheduleNotice = useLatestCallback(
    (scheduleId: string, kind: 'missed' | 'paused'): Promise<unknown> =>
      apis === null
        ? Promise.resolve()
        : apis.schedules.markScheduleNotified({
            scheduleId,
            scheduleNotifiedDto: { kind },
          }),
    [apis],
  );
  useScheduleNotifications({
    schedules: isRemoteRuntime() ? null : schedules.schedules,
    ack: ackScheduleNotice,
  });
  usePluginNotifications({
    client: isRemoteRuntime() ? null : clientRef.current,
    watching: () => view === 'chats' && managerOpen && isWindowWatched(),
  });
  const backgroundJobs = useBackgroundJobs(apis, clientRef.current);
  const backgroundHistory = useBackgroundJobHistory(
    apis,
    clientRef.current,
    activityOpen && activityPage === 'finished',
  );
  // Both writes, in this order, on `Tasks`' reason: the request is what
  // `Chats` acts on.
  const openThreadFromTitleBar = useLatestCallback((runId: string): void => {
    noteJump('chats', runId);
    setThreadRequest(runId);
    setView('chats');
  }, []);
  const openTaskFromTitleBar = useLatestCallback(
    (projectId: string, taskId: string): void => {
      noteJump('tasks', taskId);
      setBoardProjectRequest({ projectId, taskId });
      setView('tasks');
    },
    [],
  );
  const epicAskHost = useMemo(
    () => ({
      apis,
      client: clientRef.current,
      onOpenEpic: (projectId: string, epicId: string) => {
        inbox.opening.set(null);
        openTaskFromTitleBar(projectId, epicId);
      },
    }),
    [apis, inbox, openTaskFromTitleBar],
  );
  const openChatSearch = useLatestCallback((): void => {
    if (handle === null) {
      return;
    }
    setChatSearchSignal((value) => value + 1);
    setView('chats');
  }, []);
  useGlobalChord(isChatSearchChord, openChatSearch);
  // The title bar, the alert strip and the rail stay in reach beside a page on the Mac.
  const {
    leaveFor,
    noteFocus,
    question: leaveQuestion,
  } = useLeaveWindows<() => void>({
    navSlot: 'nav-rail',
    onLeave: (go) => go(),
  });
  const sendChatCommand = (kind: ChatCommand['kind']): void =>
    setChatCommand((current) => ({ kind, seq: (current?.seq ?? 0) + 1 }));
  const [tasksMenuHidden, setTasksMenuHidden] =
    useSideColumnHidden('tasks-menu');
  const [agentsMenuHidden, setAgentsMenuHidden] =
    useSideColumnHidden('agents-menu');
  const menuColumn = menuColumnOf(view);
  const [menuHidden, setMenuHidden] =
    menuColumn === 'agents-menu'
      ? [agentsMenuHidden, setAgentsMenuHidden]
      : [tasksMenuHidden, setTasksMenuHidden];
  const [, setSettingsListHidden] = useSideColumnHidden('settings');
  const runMenuCommand = useLatestCallback(
    (command: MenuCommand): void => {
      if (chordBlockedAt(document.activeElement)) {
        return;
      }
      switch (command) {
        case 'new-thread':
          sendChatCommand('new-thread');
          setView('chats');
          return;
        case 'close-thread':
          if (view === 'chats' && (openRunId !== null || managerOpen)) {
            sendChatCommand('close-thread');
          } else {
            void window.geniro.closeWindow();
          }
          return;
        case 'toggle-sidebar':
          if (view === 'chats') {
            sendChatCommand('toggle-sidebar');
          } else if (menuColumn !== null) {
            if (
              document.activeElement?.closest(
                '[data-slot="section-column"], [data-slot="side-column-toggle"]',
              )
            ) {
              passColumnFocus(menuColumn);
            }
            setMenuHidden((hidden) => !hidden);
          } else if (view === 'settings') {
            setSettingsListHidden((hidden) => !hidden);
          }
          return;
        case 'settings':
          setView('settings');
          return;
        case 'shortcuts':
          setShortcutsOpen(true);
          return;
      }
    },
    [view, openRunId, managerOpen],
  );
  useEffect(
    () => window.geniro.onMenuCommand(runMenuCommand),
    [runMenuCommand],
  );
  useEffect(() => window.geniro.onMenuChord(replayChord), []);
  const [debugPlace, setDebugPlace] = useState<HTMLDivElement | null>(null);
  /** Open a chat on the Chats screen from another page, with `draft` in its composer when it has none. */
  const openThreadFromPage = useLatestCallback(
    (runId: string, draft?: string): void => {
      setThreadDraft(draft ?? null);
      noteJump('chats', runId);
      setThreadRequest(runId);
      setView('chats');
    },
    [],
  );
  const openMemoryConflicts = useLatestCallback((): void => {
    setMemoryConflictsRequest(true);
    noteJump('settings', 'memory');
    setSettingsSection('memory');
    setSettingsSectionOpen(true);
    setView('settings');
  }, []);
  const openKnowledge = useLatestCallback((target: KnowledgeRequest): void => {
    if (target.documentId !== undefined || target.handle !== undefined) {
      noteJump('knowledge', target.documentId ?? null);
    }
    setKnowledgeRequest(target);
    setView('knowledge');
  }, []);
  const openMemory = useLatestCallback((memoryHandle: string): void => {
    setMemoryFocus(memoryHandle);
    noteJump('settings', 'memory');
    setSettingsSection('memory');
    setSettingsSectionOpen(true);
    setView('settings');
  }, []);
  const openLessonsReview = useLatestCallback((): void => {
    noteJump('settings', 'memory');
    setSettingsSection('memory');
    setSettingsSectionOpen(true);
    setView('settings');
  }, []);
  const memoryWaiting = useMemoryWaitingCount(apis, clientRef.current);
  const suggestedReplies = useSuggestedRepliesStatus(apis, clientRef.current);
  const suggestedRepliesNeedUser = suggestedReplies?.needsUser === true;
  const cliAttention = useCliAttention(clientRef.current);
  useNoticeReadingsReport({
    apis,
    client: clientRef.current,
    detections: cliAttention.detections,
    remote: isRemoteRuntime(),
  });
  const agentName = useLatestCallback(
    (kind: string): string => agentShortName(agentIdentities, kind),
    [agentIdentities],
  );
  const resourceAlerts = useResourceAlerts({
    apis,
    client: clientRef.current,
    agentName,
  });
  const {
    alerts: shownAlerts,
    stoppingId: stoppingAlertId,
    error: alertError,
    stop: stopAlertCommand,
    dismiss: dismissAlert,
    dismissError: dismissAlertError,
  } = resourceAlerts;
  const strip = useMemo(
    (): CoveredStrip => ({
      connection: daemonConnection,
      alerts: shownAlerts,
      agentName,
      stoppingId: stoppingAlertId,
      error: alertError,
      onStop: (alertId) => void stopAlertCommand(alertId),
      onDismiss: dismissAlert,
      onDismissError: dismissAlertError,
      wrap: remote,
    }),
    [
      daemonConnection,
      shownAlerts,
      agentName,
      stoppingAlertId,
      alertError,
      stopAlertCommand,
      dismissAlert,
      dismissAlertError,
      remote,
    ],
  );
  useEffect(() => shareCoveredStrip(strip), [strip]);
  useEffect(() => () => shareCoveredStrip(null), []);
  const settingsWaitingInput = {
    cliUpdatesAvailable: cliAttention.updatesAvailable,
    cliSignInsNeeded: cliAttention.signInsNeeded,
    memoryWaiting,
    suggestedRepliesNeedUser,
  };
  const documentsWaiting = knowledgeCounts?.waiting ?? 0;
  const schedulesWaiting = attentionCount(schedules.schedules);
  const navCounts = useMemo(
    () => ({
      chats: needsYou ?? 0,
      knowledge: documentsWaiting,
      mcp: mcpWaiting,
      scheduled: schedulesWaiting,
      settings: settingsWaitingCounts(settingsWaitingInput).total,
    }),
    [
      needsYou,
      documentsWaiting,
      mcpWaiting,
      schedulesWaiting,
      memoryWaiting,
      suggestedRepliesNeedUser,
      cliAttention.updatesAvailable,
      cliAttention.signInsNeeded,
    ],
  );
  const navDetails = useMemo<NavDetails>(() => {
    const total = settingsWaitingTitles(settingsWaitingInput).total;
    return {
      ...(documentsWaiting === 0
        ? {}
        : { knowledge: `${plural(documentsWaiting, 'document')} to review` }),
      ...(schedulesWaiting === 0
        ? {}
        : { scheduled: `${plural(schedulesWaiting, 'schedule')} to look at` }),
      ...(total === '' ? {} : { settings: total }),
      ...(mcpWaiting === 0
        ? {}
        : {
            mcp: `${plural(mcpWaiting, 'connection')} ${mcpWaiting === 1 ? 'needs' : 'need'} you`,
          }),
    };
  }, [
    documentsWaiting,
    schedulesWaiting,
    mcpWaiting,
    memoryWaiting,
    suggestedRepliesNeedUser,
    cliAttention.updatesAvailable,
    cliAttention.signInsNeeded,
  ]);
  /** A page's own name in its section's menu or tabs: its list, whatever it has open. */
  const openPage = useLatestCallback(
    (next: AppView): void => {
      if (next === view) {
        forgetJumps();
      } else {
        pushViewOverPage();
        openView(next);
      }
      showFirstPage(next);
    },
    [view, openView, showFirstPage],
  );
  const sectionNav = useMemo(
    () => ({
      onNavigate: openPage,
      counts: navCounts,
      details: navDetails,
      waits: taskWaits,
    }),
    [openPage, navCounts, navDetails, taskWaits],
  );

  /**
   * Keep the address bar naming the open view/thread. `history.replaceState`
   * rather than `location.hash =` or `pushState`: assigning the hash raises a
   * `hashchange` this same state would then read back as an incoming
   * navigation — a feedback loop — and `pushState` would put every thread a
   * click merely passed through onto the back stack.
   */
  const lastWrittenHashRef = useRef<string | null>(null);
  /**
   * Bumped by each link that moves the app: a link to the view already on show
   * changes none of the dependencies below, and its address still has to be
   * written back to what is shown.
   */
  const [linkArrivals, setLinkArrivals] = useState(0);
  useEffect(() => {
    const hash = formatRoute(
      currentRoute(
        view,
        openRunId,
        shownProjectId,
        shownDocumentId,
        settingsSectionOpen ? settingsSection : null,
        shownScheduleId,
        mcpPlace,
        managerOpen,
        shownAgentId,
      ),
    );
    if (hash !== window.location.hash) {
      // `history.state` is kept: it carries the phone back-entry marks
      // (`components/use-phone-back-entry.ts`).
      history.replaceState(history.state, '', hash);
    }
    lastWrittenHashRef.current = hash;
  }, [
    view,
    openRunId,
    shownProjectId,
    shownDocumentId,
    shownScheduleId,
    mcpPlace,
    managerOpen,
    shownAgentId,
    settingsSection,
    settingsSectionOpen,
    linkArrivals,
  ]);

  // A link pasted into this SAME already-open tab fires `hashchange` rather
  // than a reload, so this is what makes that act like a navigation. Guarded
  // against the write above by comparing against the hash THIS component
  // last wrote: `replaceState` does not itself raise `hashchange`, but the
  // comparison keeps this listener inert even if that ever stopped holding.
  useEffect(() => {
    const onHashChange = (): void => {
      const hash = window.location.hash;
      const written = lastWrittenHashRef.current;
      if (hash === written) {
        inbox.opening.set(null);
        return;
      }
      if (keepsHeldAddress(written)) {
        return;
      }
      const route = parseRoute(hash);
      if (!route) {
        // Unrecognised — leave the app on whatever view it is already on
        // rather than blanking it.
        return;
      }
      inbox.opening.set(null);
      const linkedId = itemOf(route);
      // A followed link makes an entry with no state; a Back lands on one the phone's pages marked.
      if (linkedId !== null && !history.state) {
        noteJump(viewOf(route.view), linkedId);
      }
      setView(viewOf(route.view));
      if (route.view === 'command-center') {
        setManagerOpen(true);
      }
      if (route.view === 'chats') {
        setManagerOpen(false);
        setThreadRequest(route.runId);
        if (route.list) {
          showFirstPage('chats');
        }
      }
      if (route.view === 'projects') {
        setProjectRequest({
          projectId: route.projectId,
          section: route.section,
        });
      }
      if (route.view === 'scheduled') {
        setScheduleRequest({ scheduleId: route.scheduleId });
      }
      if (route.view === 'mcp') {
        setMcpPlace(route.projectId);
      }
      if (route.view === 'knowledge' && route.documentId !== null) {
        setKnowledgeRequest({ documentId: route.documentId });
      }
      if (route.view === 'agents' && route.agentId !== null) {
        setAgentRequest(route.agentId);
      }
      if (route.view === 'teams' && route.slug !== null) {
        setTeamRequest(route.slug);
      }
      if (route.view === 'tasks' && route.projectId !== null) {
        setBoardProjectRequest({ projectId: route.projectId });
      }
      if (route.view === 'settings') {
        if (route.section !== null) {
          setSettingsSection(route.section);
          setSettingsSectionOpen(true);
        } else if (!history.state) {
          setSettingsSectionOpen(false);
        }
      }
      setLinkArrivals((count) => count + 1);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [showFirstPage]);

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
                    {remote ? null : (
                      <TitleBar
                        onOpenSearch={
                          showStartup
                            ? undefined
                            : () => leaveFor(openChatSearch)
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
                                leaveFor(() =>
                                  inbox.opening.set({ key, option: null }),
                                )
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
                              <SectionsBoundary
                                section={view}
                                narrow={narrowViewport}>
                                <SectionNavContext.Provider value={sectionNav}>
                                  <CameFromContext.Provider value={cameFrom}>
                                    {/* Chats stays mounted (hidden) across nav switches so its live WS room
            and active-run selection survive a trip to Settings/Teams. */}
                                    <div
                                      className={cn(
                                        'min-h-0 flex-1',
                                        (view !== 'chats' || showStartup) &&
                                          'hidden',
                                      )}>
                                      {handle && clientRef.current ? (
                                        <Chats
                                          client={clientRef.current}
                                          handle={handle}
                                          active={view === 'chats'}
                                          transcriptPageCap={
                                            isRemoteRuntime()
                                              ? REMOTE_HISTORY_PAGE
                                              : undefined
                                          }
                                          firstLaunchAgent={chatLaunch}
                                          onFirstLaunchHandled={() =>
                                            setChatLaunch(null)
                                          }
                                          onActiveRunChange={setOpenRunId}
                                          boardWaits={boardWaits}
                                          awaitingReplyRunIds={awaitingReply}
                                          onDismissDecision={(
                                            runId,
                                            finishKey,
                                          ) =>
                                            inbox.controls
                                              .get()
                                              .dismissFinish(runId, finishKey)
                                          }
                                          inbox={inbox}
                                          managerOpen={managerOpen}
                                          onManagerOpenChange={setManagerOpen}
                                          managerSlotRef={setManagerSlot}
                                          terminalSlotRef={setChatFoot}
                                          onToggleTerminal={
                                            remote
                                              ? undefined
                                              : toggleFolderTerminal
                                          }
                                          onOpenAgentTerminal={
                                            remote
                                              ? undefined
                                              : (agent) =>
                                                  terminals.openAgentTab(agent)
                                          }
                                          terminalOpen={terminals.open}
                                          onFolderChange={setChatFolder}
                                          // Chats has no route of its own to Settings — the nav rail is
                                          // this component's. Handing it one callback is what lets the
                                          // composer's "Manage fast actions" land ON the editor rather
                                          // than on General with a hunt for it.
                                          onOpenSettings={(section) => {
                                            noteJump('settings', section);
                                            setSettingsSection(section);
                                            setSettingsSectionOpen(true);
                                            setView('settings');
                                          }}
                                          onOpenManagerMessage={(message) => {
                                            setManagerMessage(message);
                                            openManager();
                                          }}
                                          onOpenKnowledge={openKnowledge}
                                          onOpenMemory={openMemory}
                                          onOpenTeam={(slug) => {
                                            noteJump('teams', slug);
                                            setTeamRequest(slug);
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
                                          phoneHomeSignal={
                                            homeSignals.chats ?? 0
                                          }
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
                                    <SectionPage
                                      view="agents"
                                      hidden={view !== 'agents' || showStartup}>
                                      {agentsMounted ? (
                                        <AgentsPage
                                          homeSignal={homeSignals.agents ?? 0}
                                          handle={handle}
                                          client={clientRef.current}
                                          active={view === 'agents'}
                                          openRequest={agentRequest}
                                          onOpenRequestHandled={() =>
                                            setAgentRequest(null)
                                          }
                                          newAgentIn={newAgentRequest}
                                          onNewAgentHandled={() =>
                                            setNewAgentRequest(null)
                                          }
                                          onAgentShown={setShownAgentId}
                                          onChat={(agentId) => {
                                            setThreadRequest(null);
                                            setChatLaunch(`agent:${agentId}`);
                                            setView('chats');
                                          }}
                                          onOpenTeam={(slug) => {
                                            noteJump('teams', slug);
                                            setTeamRequest(slug);
                                            setView('teams');
                                          }}
                                        />
                                      ) : null}
                                    </SectionPage>
                                    <SectionPage
                                      view="teams"
                                      hidden={view !== 'teams' || showStartup}>
                                      {teamsMounted ? (
                                        <Teams
                                          homeSignal={homeSignals.teams ?? 0}
                                          handle={handle}
                                          client={clientRef.current}
                                          active={view === 'teams'}
                                          firstLaunch={teamLaunch}
                                          onFirstLaunchHandled={() =>
                                            setTeamLaunch(null)
                                          }
                                          openRequest={teamRequest}
                                          onOpenRequestHandled={() =>
                                            setTeamRequest(null)
                                          }
                                          onTeamShown={setShownTeamSlug}
                                          onOpenSettings={(section) => {
                                            noteJump('settings', section);
                                            setSettingsSection(section);
                                            setSettingsSectionOpen(true);
                                            setView('settings');
                                          }}
                                          onOpenMcpServers={() =>
                                            openView('mcp')
                                          }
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
                                          onOpenThread={openThreadFromPage}
                                        />
                                      ) : null}
                                    </SectionPage>
                                    <SectionPage
                                      view={tasksPageRef.current}
                                      slot="tasks-view"
                                      hidden={
                                        (view !== 'tasks' &&
                                          view !== 'initiatives') ||
                                        showStartup
                                      }>
                                      {tasksMounted ? (
                                        <Tasks
                                          handle={handle}
                                          client={clientRef.current}
                                          page={tasksPageRef.current}
                                          active={
                                            view === 'tasks' ||
                                            view === 'initiatives'
                                          }
                                          homeSignal={
                                            (homeSignals.tasks ?? 0) +
                                            (homeSignals.initiatives ?? 0)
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
                                          onProjectRequestHandled={() =>
                                            setBoardProjectRequest(null)
                                          }
                                          onOpenProjectPage={(projectId) => {
                                            noteJump('projects', projectId);
                                            setProjectRequest({ projectId });
                                            setView('projects');
                                          }}
                                          onCardShown={noteShownCard}
                                          onCardLink={(taskId) =>
                                            noteJump('tasks', taskId)
                                          }
                                        />
                                      ) : null}
                                    </SectionPage>
                                    {view === 'scheduled' && !showStartup ? (
                                      <SectionPage view="scheduled">
                                        <Scheduled
                                          apis={apis}
                                          client={clientRef.current}
                                          list={schedules}
                                          listScroll={scheduledScroll}
                                          request={scheduleRequest}
                                          onRequestHandled={() =>
                                            setScheduleRequest(null)
                                          }
                                          onScheduleShown={setShownScheduleId}
                                          onOpenThread={openThreadFromPage}
                                          homeSignal={
                                            homeSignals.scheduled ?? 0
                                          }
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
                                          client={clientRef.current}
                                          request={projectRequest}
                                          onRequestHandled={() =>
                                            setProjectRequest(null)
                                          }
                                          onProjectShown={setShownProjectId}
                                          onSectionShown={noteProjectPart}
                                          phoneHomeSignal={
                                            homeSignals.projects ?? 0
                                          }
                                          onOpenBoard={(projectId) => {
                                            noteJump('tasks', projectId);
                                            setBoardProjectRequest({
                                              projectId,
                                            });
                                            setView('tasks');
                                          }}
                                          onOpenTeam={(slug) => {
                                            noteJump('teams', slug);
                                            setTeamRequest(slug);
                                            setView('teams');
                                          }}
                                          onNewAgent={(projectId) => {
                                            noteJump('agents', null);
                                            setNewAgentRequest(projectId);
                                            setView('agents');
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
                                    {handle !== null &&
                                    apis !== null &&
                                    clientRef.current !== null ? (
                                      <InboxHost
                                        apis={apis}
                                        handle={handle}
                                        client={clientRef.current}
                                        store={inbox}
                                        slot={managerSlot}
                                        active={
                                          view === 'chats' && !showStartup
                                        }
                                        open={managerOpen}
                                        managerMessage={managerMessage}
                                        onManagerMessageTaken={
                                          managerMessageTaken
                                        }
                                        onOpenThread={openThreadFromTitleBar}
                                        onOpenManager={openManager}
                                        onOpenMemoryConflicts={
                                          openMemoryConflicts
                                        }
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
                                          client={clientRef.current}
                                          place={knowledgePlace}
                                          onPlaceChange={setKnowledgePlace}
                                          request={knowledgeRequest}
                                          onRequestHandled={() =>
                                            setKnowledgeRequest(null)
                                          }
                                          onDocumentShown={setShownDocumentId}
                                          draft={knowledgeDraft}
                                          listPlace={knowledgeList}
                                          homeSignal={
                                            homeSignals.knowledge ?? 0
                                          }
                                        />
                                      </SectionPage>
                                    ) : null}
                                    {view === 'mcp' && !showStartup ? (
                                      <SectionPage view="mcp">
                                        <Mcp
                                          api={apis?.mcpRegistry ?? null}
                                          projects={apis?.projects ?? null}
                                          teams={apis?.teams ?? null}
                                          client={clientRef.current}
                                          store={mcpOverview}
                                          place={mcpPlace}
                                          onPlaceChange={setMcpPlace}
                                          listPlace={mcpList}
                                          homeSignal={homeSignals.mcp ?? 0}
                                          addRequest={mcpAddRequest}
                                          onAddRequestDone={() =>
                                            setMcpAddRequest(null)
                                          }
                                        />
                                      </SectionPage>
                                    ) : null}
                                    {view === 'settings' &&
                                    onboarding === null ? (
                                      <SectionPage view="settings">
                                        <Settings
                                          handle={handle}
                                          client={clientRef.current}
                                          memoryFocus={
                                            settingsSection === 'memory'
                                              ? memoryFocus
                                              : null
                                          }
                                          onMemoryFocusDone={() =>
                                            setMemoryFocus(null)
                                          }
                                          memoryConflicts={
                                            settingsSection === 'memory' &&
                                            memoryConflictsRequest
                                          }
                                          onMemoryConflictsOpened={() =>
                                            setMemoryConflictsRequest(false)
                                          }
                                          memoryWaiting={memoryWaiting}
                                          suggestedReplies={suggestedReplies}
                                          onOpenThread={openThreadFromPage}
                                          section={settingsSection}
                                          onSectionChange={setSettingsSection}
                                          onAddMcpByHand={addMcpByHand}
                                          onOpenKnowledge={() =>
                                            openKnowledge({})
                                          }
                                          onRunOnboarding={runOnboardingAgain}
                                          countWorking={countWorking}
                                          practice={practice}
                                          onStartPractice={() =>
                                            void startPractice()
                                          }
                                          onContinuePractice={continuePractice}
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
                          <FolderPromptDialog />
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
                  <WhatsNewDialog
                    open={whatsNew.releases.length > 0}
                    releases={whatsNew.releases}
                    changes={whatsNew.changes}
                    current={whatsNew.current ?? ''}
                    onClose={whatsNew.dismiss}
                    onOpenFullChangelog={() => {
                      whatsNew.dismiss();
                      noteJump('settings', 'changelog');
                      setSettingsSection('changelog');
                      setSettingsSectionOpen(true);
                      setView('settings');
                    }}
                  />
                  {leaveQuestion}
                  <GuideDialog open={guideOpen} onClose={closeGuide} />
                  {practiceRestart.dialog}
                  {coachedStep !== undefined &&
                  (coachedStep.sampleTitle === null ||
                    coachedRunId !== null) ? (
                    <CoachMark
                      step={coachedStep.id}
                      context={{
                        runId: coachedRunId,
                        title: coachedStep.sampleTitle,
                        projectName: practice.sampleProject?.name ?? null,
                        runsAsTeam:
                          practice.sampleProject !== null &&
                          projectTeamOf(practice.sampleProject) !== null,
                        teamName: practice.sampleTeamName,
                      }}
                      onStop={() => setCoachStep(null)}
                    />
                  ) : null}
                  {remote ? null : (
                    <DictationHost
                      onOpenVoiceSettings={() => {
                        noteJump('settings', 'voice');
                        setSettingsSection('voice');
                        setSettingsSectionOpen(true);
                        setView('settings');
                      }}
                    />
                  )}
                  <ShortcutsDialog
                    open={shortcutsOpen}
                    onClose={() => setShortcutsOpen(false)}
                  />
                  <HeldRunsDialog
                    open={heldRuns.open}
                    runs={heldRuns.runs}
                    answering={heldRuns.answering}
                    error={heldRuns.error}
                    onAnswer={heldRuns.answer}
                    onDismiss={heldRuns.dismiss}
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
                  <MachinePlacesContext.Provider value={machinePlaces}>
                    <SavedAgentsContext.Provider value={savedAgents.agents}>
                      <SavedAgentsUnreadContext.Provider
                        value={savedAgentsUnreadOf(savedAgents)}>
                        {shell}
                      </SavedAgentsUnreadContext.Provider>
                    </SavedAgentsContext.Provider>
                  </MachinePlacesContext.Provider>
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
