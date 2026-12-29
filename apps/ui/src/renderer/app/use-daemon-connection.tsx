import { useEffect, useMemo, useRef, useState } from 'react';

import type { DaemonHandle, DaemonStartPhase } from '../../shared/contracts';
import { matchesShortcut } from '../../shared/shortcuts';
import { announceSavedAgentsChanged } from '../agents/agent-write-signals';
import { announcePullRequestMerged } from '../chats/pull-request-merges';
import { setTwelveHourClock } from '../clock';
import {
  type AlertStripConnection,
  connectFailureReason,
  SERVICE_NOT_ANSWERING,
  socketFailureReason,
} from '../components/alert-strip';
import { watchHardwareKeyboard } from '../components/hardware-keyboard';
import { useLatestCallback } from '../components/use-latest-callback';
import { DaemonClient, type ProjectsChangedEvent } from '../daemon-client';
import { reportUiErrors } from '../debug/report-ui-errors';
import { recordUiFreezes } from '../debug/ui-freeze-recorder';
import type { FirstLaunch } from '../onboarding/first-launch';
import { preloadPages } from '../page-chunk';
import { announceRemoteSettingsChanged } from '../remote/install-remote-bridge';
import { isRemoteRuntime, macAnswers } from '../remote/remote-session';
import { useSearchModelFailureNotice } from '../settings/search';
import { announceTeamsChanged } from '../teams/team-write-signals';
import { countWorkingThreads } from '../updates/count-working-threads';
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
import type { ShellDataPart } from './use-shell-data';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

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

// A socket failure this soon after a Retry brought the daemon back is the socket catching up.
const RETRY_SETTLE_MS = 6_000;

/** How often a phone asks a Mac that did not answer, while the page is on screen. */
const STATUS_RETRY_MS = 5_000;

// Main's autopilot holds no socket until it finds a project armed, so a switch just turned on is told to it here.
function nudgeAutopilotOn(event: ProjectsChangedEvent): void {
  if (!event.textsOnly) {
    void window.geniro.nudgeAutopilot().catch(() => undefined);
  }
}

/** Starting the daemon, attaching to it and saying when it is lost. */
export function useDaemonConnection({
  appPages,
  windowState,
  wayAround,
  shellData,
  practiceParts,
  startParts,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  practiceParts: AppPracticePart;
  startParts: AppStartPart;
}) {
  const {
    view,
    setStatusError,
    setPhase,
    statusError,
    setOnboardingRerun,
    setTeamLaunch,
    setView,
    setThreadRequest,
    setChatLaunch,
    setScheduleRequest,
    setSettingsSection,
    settingsSection,
  } = appPages;
  const {
    connected,
    setConnectionError,
    handleRef,
    setStartError,
    setMigrating,
    setConnected,
    setHandle,
    setReconnecting,
    connectionError,
    startError,
    handle,
    reconnecting,
    setSettingsSectionOpen,
    setDebugOpen,
  } = windowState;
  const { noteJump } = wayAround;
  const { clientRef, remote, setGuideOpen, apis, inbox } = shellData;
  const { setPracticeQueued, openManager } = practiceParts;
  const { phaseRef } = startParts;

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

  return {
    daemonConnection,
    countWorking,
    runOnboardingAgain,
    readStatus,
    handleOnboardingDone,
    closeOnboardingRerun,
    connectDaemon,
  };
}

export type DaemonConnectionPart = ReturnType<typeof useDaemonConnection>;
