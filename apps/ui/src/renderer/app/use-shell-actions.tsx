import { useEffect, useMemo, useRef, useState } from 'react';

import type { NotificationActivation } from '../../shared/contracts';
import { matchesShortcut, type MenuCommand } from '../../shared/shortcuts';
import type { ChatCommand } from '../chats/Chats';
import { useNextWaitingShortcut } from '../chats/use-next-waiting-shortcut';
import { isWindowWatched } from '../chats/use-unseen-runs';
import { nextWaiting, type WaitReading, waitsOnUser } from '../chats/waiting';
import { useSideColumnHidden } from '../components/side-column';
import {
  chordBlockedAt,
  replayChord,
  useGlobalChord,
} from '../components/use-global-chord';
import { useLatestCallback } from '../components/use-latest-callback';
import { useMainMenu } from '../components/use-main-menu';
import type { KnowledgeRequest } from '../knowledge/Knowledge';
import { useKnowledgeCounts } from '../knowledge/use-knowledge';
import { useMcpOverview } from '../mcp/use-mcp-overview';
import { usePluginNotifications } from '../notifications/use-plugin-notifications';
import { useScheduleNotifications } from '../notifications/use-schedule-notifications';
import { isRemoteRuntime } from '../remote/remote-session';
import { useSchedules } from '../scheduled/use-schedules';
import { needsYou as serverNeedsYou } from '../settings/mcp-server-needs';
import type { SettingsSection } from '../settings/Settings';
import { useTerminalShortcut } from '../terminal/use-terminal-shortcut';
import type { TerminalPlace } from '../terminal/use-terminal-tabs';
import {
  useBackgroundJobHistory,
  useBackgroundJobs,
} from '../use-background-jobs';
import { useCliLogin } from '../use-cli-login';
import { useLeaveWindows } from '../use-leave-windows';
import type { AppPagesPart } from './use-app-pages';
import type { AppPracticePart } from './use-app-practice';
import type { ShellDataPart } from './use-shell-data';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

const isChatSearchChord = (event: KeyboardEvent): boolean =>
  matchesShortcut(event, 'chat-search');

/** The daemon itself starts what waited for a sign-in. */
const noFollowUp = (): void => undefined;

/** Jumps between pages, menu commands and shortcuts. */
export function useShellActions({
  appPages,
  windowState,
  wayAround,
  shellData,
  practiceParts,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  practiceParts: AppPracticePart;
}) {
  const {
    view,
    openRunId,
    setThreadRequest,
    setView,
    waiting,
    managerOpen,
    chatsSplit,
    setBoardProjectRequest,
    setThreadDraft,
    settingsSection,
    setSettingsSection,
    setKnowledgeRequest,
    setScheduleRequest,
  } = appPages;
  const { openManager } = practiceParts;
  const {
    handle,
    setChatSearchSignal,
    setChatCommand,
    setShortcutsOpen,
    setMemoryConflictsRequest,
    setSettingsSectionOpen,
    setMemoryFocus,
  } = windowState;
  const { noteJump } = wayAround;
  const {
    terminals,
    chatFolder,
    remote,
    inbox,
    apis,
    client,
    activityOpen,
    activityPage,
  } = shellData;

  const toggleTerminal = useLatestCallback(
    (place: TerminalPlace | null) => terminals.toggle(place),
    [],
  );
  const toggleFolderTerminal = useLatestCallback(
    (place: TerminalPlace) => terminals.toggleFolder(place),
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
      inbox.opening.set({ key: null });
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
  const knowledgeCounts = useKnowledgeCounts(apis, client);
  const mcpOverview = useMcpOverview(
    apis?.mcpRegistry ?? null,
    client,
    // Both pages draw it, so a change is on them at once.
    view === 'mcp' ||
      (view === 'settings' && settingsSection === 'integrations'),
  );
  const mcpWaiting = (mcpOverview.servers ?? []).filter(serverNeedsYou).length;
  const schedules = useSchedules(apis, client);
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
    client: isRemoteRuntime() ? null : client,
    watching: () =>
      view === 'chats' &&
      managerOpen &&
      !chatsSplit.managerHidden &&
      isWindowWatched(),
  });
  const backgroundJobs = useBackgroundJobs(apis, client);
  const backgroundLogin = useCliLogin(apis, noFollowUp, client);
  const backgroundHistory = useBackgroundJobHistory(
    apis,
    client,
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
      client,
      onOpenEpic: (projectId: string, epicId: string) => {
        inbox.opening.set(null);
        openTaskFromTitleBar(projectId, epicId);
      },
    }),
    [apis, client, inbox, openTaskFromTitleBar],
  );
  const openChatSearch = useLatestCallback((): void => {
    if (handle === null) {
      return;
    }
    setChatSearchSignal((value) => value + 1);
    setView('chats');
  }, []);
  useGlobalChord(isChatSearchChord, openChatSearch);
  // The title bar, the alert strip and the menu stay in reach beside a page on the Mac.
  const {
    leaveFor,
    noteFocus,
    question: leaveQuestion,
  } = useLeaveWindows<() => void>({
    navSlot: 'main-menu',
    onLeave: (go) => go(),
  });
  // A run's banner brings the chat view with it — main has already raised the
  // window. Which thread it opens is `Chats`' own listener on the same channel;
  // it is split that way because the view is app state and the active run is
  // not. A search-model banner opens Settings on its Search page.
  const openFromNotification = useLatestCallback(
    (activation: NotificationActivation): void => {
      noteFocus();
      leaveFor(() => {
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
      });
    },
    [],
  );
  useEffect(
    () => window.geniro.onNotificationActivated(openFromNotification),
    [openFromNotification],
  );
  const sendChatCommand = (kind: ChatCommand['kind']): void =>
    setChatCommand((current) => ({ kind, seq: (current?.seq ?? 0) + 1 }));
  const menu = useMainMenu();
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
          if (
            view === 'chats' &&
            (openRunId !== null || managerOpen || chatsSplit.pair)
          ) {
            sendChatCommand('close-thread');
          } else {
            void window.geniro.closeWindow();
          }
          return;
        case 'toggle-sidebar':
          if (view === 'chats') {
            sendChatCommand('toggle-sidebar');
          } else if (view === 'settings') {
            setSettingsListHidden((hidden) => !hidden);
          } else {
            menu.toggle();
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
    [view, openRunId, managerOpen, chatsSplit.pair],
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
  const openSettings = useLatestCallback((section: SettingsSection): void => {
    noteJump('settings', section);
    setSettingsSection(section);
    setSettingsSectionOpen(true);
    setView('settings');
  }, []);
  const openFastActions = useLatestCallback(
    (): void => openSettings('fast-actions'),
    [openSettings],
  );
  const openLessonsReview = useLatestCallback((): void => {
    noteJump('settings', 'memory');
    setSettingsSection('memory');
    setSettingsSectionOpen(true);
    setView('settings');
  }, []);

  return {
    knowledgeCounts,
    schedules,
    mcpWaiting,
    leaveFor,
    openChatSearch,
    openThreadFromTitleBar,
    backgroundJobs,
    backgroundHistory,
    backgroundLogin,
    openLessonsReview,
    toggleFolderTerminal,
    openKnowledge,
    openMemory,
    openMostUrgent,
    openThreadFromPage,
    openMemoryConflicts,
    openSettings,
    openFastActions,
    mcpOverview,
    leaveQuestion,
    noteFocus,
    openTaskFromTitleBar,
    menu,
    debugPlace,
    setDebugPlace,
    epicAskHost,
  };
}

export type ShellActionsPart = ReturnType<typeof useShellActions>;
