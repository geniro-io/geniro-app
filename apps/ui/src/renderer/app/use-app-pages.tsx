import { useEffect, useRef, useState } from 'react';

import type { CliKind } from '../../shared/contracts';
import { createBeforeSendGuards } from '../chats/before-send-guards';
import type { ThreadMessage } from '../chats/hosted-thread';
import type { ChatsSplitReport } from '../chats/screen/chats-screen';
import type { WaitReading } from '../chats/waiting';
import { useReportOverlayOpen } from '../components/browser-occlusion';
import { type AppView, sectionOf } from '../components/nav-rail';
import { useStoredProject } from '../components/project-filter';
import type { KeptScroll } from '../components/use-kept-scroll';
import { useLatestCallback } from '../components/use-latest-callback';
import type {
  KnowledgeDraft,
  KnowledgeListPlace,
  KnowledgeRequest,
} from '../knowledge/Knowledge';
import { ALL_DOCUMENTS } from '../knowledge/use-knowledge';
import type { McpListPlace } from '../mcp/Mcp';
import { ALL_CONNECTIONS } from '../mcp/mcp-groups';
import type { TeamLaunch } from '../onboarding/first-launch';
import type { ProjectsRequest } from '../projects/Projects';
import { parseRoute } from '../routing';
import type { ScheduledRequest } from '../scheduled/Scheduled';
import type { SettingsSection } from '../settings/Settings';
import type { BoardRequest, TaskAddress } from '../tasks/Tasks';
import type { TeamOpenRequest } from '../teams/screen/teams-screen';
import { teamRequestOf, viewOf } from './app-shared';

/** What this device kept and no longer reads. */
const RETIRED_KEYS = [
  'geniro:board:project',
  'geniro:board:project-folds',
  'geniro:scheduled:project',
  'geniro:column-hidden:tasks',
  'geniro:task-detail:dialog',
];

const ONE_CHAT: ChatsSplitReport = { pair: false, managerHidden: false };

type Phase = 'loading' | 'onboarding' | 'ready';

/** Which page is on show, and what each page was asked to open. */
export function useAppPages() {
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
  /** Where that chat runs (`RunDto.location`); null leaves the place to the page. */
  const [chatLaunchAt, setChatLaunchAt] = useState<string | null>(null);
  const [teamLaunch, setTeamLaunch] = useState<TeamLaunch | null>(null);
  // A library team the chat screen asked the builder to open.
  const [teamRequest, setTeamRequest] = useState<TeamOpenRequest | null>(() =>
    initialRoute?.view === 'teams' && initialRoute.slug !== null
      ? teamRequestOf(initialRoute.slug, initialRoute.section)
      : null,
  );
  const [view, setView] = useState<AppView>(() =>
    viewOf(initialRoute?.view ?? 'chats'),
  );
  /** Which of the two pages of the board was shown last: off screen it stays that one, with what stood open on it. */
  const [tasksPage, setTasksPage] = useState<'tasks' | 'initiatives'>('tasks');
  if ((view === 'tasks' || view === 'initiatives') && view !== tasksPage) {
    setTasksPage(view);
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
  /** Counts the times the manager was asked for, so one already in a half is gone to. */
  const [managerAsks, setManagerAsks] = useState(0);
  const openManagerHere = useLatestCallback((): void => {
    setManagerOpen(true);
    setManagerAsks((asks) => asks + 1);
  }, []);
  /** How the Chats page is split, as it reports it. */
  const [chatsSplit, setChatsSplit] = useState(ONE_CHAT);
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
      (initialRoute?.view === 'tasks' ||
        initialRoute?.view === 'initiatives') &&
      initialRoute.projectId
        ? {
            projectId: initialRoute.projectId,
            taskId: initialRoute.taskId,
          }
        : null,
    );
  /** The card the board shows, for the address; seeded so a reload keeps it. */
  const [shownTask, setShownTask] = useState<TaskAddress | null>(() =>
    (initialRoute?.view === 'tasks' || initialRoute?.view === 'initiatives') &&
    initialRoute.projectId &&
    initialRoute.taskId !== undefined
      ? {
          page: initialRoute.view,
          projectId: initialRoute.projectId,
          taskId: initialRoute.taskId,
        }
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
  /** The connection to open there, by name. */
  const [mcpServerRequest, setMcpServerRequest] = useState<string | null>(
    initialRoute?.view === 'mcp' ? (initialRoute.server ?? null) : null,
  );
  const knowledgeDraftRef = useRef<KnowledgeDraft | null>(null);
  const knowledgeListRef = useRef<KnowledgeListPlace>({
    narrowing: ALL_DOCUMENTS,
    search: '',
    top: 0,
  });
  const mcpListRef = useRef<McpListPlace>({
    place: null,
    search: '',
    filter: ALL_CONNECTIONS,
    scroll: { current: { of: '', top: 0 } },
  });
  const scheduledScrollRef = useRef<KeptScroll>({ of: '', top: 0 });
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

  return {
    initialRoute,
    view,
    setProjectRequest,
    setBoardProjectRequest,
    openRunId,
    setThreadRequest,
    shownAgentId,
    setAgentRequest,
    setTeamRequest,
    setScheduleRequest,
    setKnowledgeRequest,
    setSettingsSection,
    setView,
    shownProjectId,
    shownScheduleId,
    shownDocumentId,
    settingsSection,
    setManagerOpen,
    setManagerMessage,
    phase,
    setMcpPlace,
    setMcpServerRequest,
    setStatusError,
    setPhase,
    statusError,
    setOnboardingRerun,
    setTeamLaunch,
    setChatLaunch,
    chatLaunchAt,
    setChatLaunchAt,
    waiting,
    managerOpen,
    managerAsks,
    openManagerHere,
    chatsSplit,
    setChatsSplit,
    setThreadDraft,
    taskWaits,
    mcpPlace,
    mcpServerRequest,
    setProcessesRequest,
    chatLaunch,
    setOpenRunId,
    setManagerSlot,
    setChatFoot,
    setWaiting,
    threadRequest,
    threadDraft,
    processesRequest,
    agentsMounted,
    agentRequest,
    newAgentRequest,
    setNewAgentRequest,
    setShownAgentId,
    teamsMounted,
    teamLaunch,
    teamRequest,
    tasksPage,
    tasksMounted,
    taskProject,
    chooseTaskProject,
    setTaskWaits,
    boardProjectRequest,
    shownTask,
    setShownTask,
    scheduledScrollRef,
    scheduleRequest,
    setShownScheduleId,
    projectRequest,
    setShownProjectId,
    managerSlot,
    managerMessage,
    knowledgeRequest,
    setShownDocumentId,
    knowledgeDraftRef,
    knowledgeListRef,
    mcpListRef,
    chatFoot,
    terminalFoot,
    onboardingRerun,
    beforeSendGuards,
    setTerminalFoot,
  };
}

export type AppPagesPart = ReturnType<typeof useAppPages>;
