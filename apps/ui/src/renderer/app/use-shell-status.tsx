import { useEffect, useMemo } from 'react';

import { agentShortName } from '../agent-identity';
import { useNoticeReadingsReport } from '../chats/use-notice-readings-report';
import {
  type CoveredStrip,
  shareCoveredStrip,
} from '../components/alert-strip';
import {
  type AppView,
  type NavDetails,
  sectionOf,
} from '../components/nav-rail';
import { useLatestCallback } from '../components/use-latest-callback';
import { pushViewOverPage } from '../components/use-phone-back-entry';
import { plural } from '../plural';
import { isRemoteRuntime } from '../remote/remote-session';
import { useResourceAlerts } from '../resource-alerts/use-resource-alerts';
import { attentionCount } from '../scheduled/schedule-model';
import {
  settingsWaitingCounts,
  settingsWaitingTitles,
} from '../settings/settings-attention';
import { useCliAttention } from '../settings/use-cli-attention';
import { useMemoryWaitingCount } from '../settings/use-memory-waiting-count';
import { useSuggestedRepliesStatus } from '../settings/use-suggested-replies-status';
import type { AppPagesPart } from './use-app-pages';
import type { AppStartPart } from './use-app-start';
import type { DaemonConnectionPart } from './use-daemon-connection';
import type { ShellActionsPart } from './use-shell-actions';
import type { ShellDataPart } from './use-shell-data';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

/** Counts on the navigation and the alert strip. */
export function useShellStatus({
  appPages,
  windowState,
  wayAround,
  shellData,
  startParts,
  daemonParts,
  shellActions,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  startParts: AppStartPart;
  daemonParts: DaemonConnectionPart;
  shellActions: ShellActionsPart;
}) {
  const {
    view,
    setView,
    taskWaits,
    shownProjectId,
    setProjectRequest,
    shownScheduleId,
    setScheduleRequest,
    shownDocumentId,
    setKnowledgeRequest,
  } = appPages;
  const { showFirstPage } = windowState;
  const { forgetJumps, projectPartRef } = wayAround;
  const { apis, client, agentIdentities, remote, needsYou } = shellData;
  const { openView } = startParts;
  const { daemonConnection } = daemonParts;
  const { knowledgeCounts, schedules, mcpWaiting } = shellActions;

  const memoryWaiting = useMemoryWaitingCount(apis, client);
  const suggestedReplies = useSuggestedRepliesStatus(apis, client);
  const suggestedRepliesNeedUser = suggestedReplies?.needsUser === true;
  const cliAttention = useCliAttention(client);
  useNoticeReadingsReport({
    apis,
    client,
    detections: cliAttention.detections,
    remote: isRemoteRuntime(),
  });
  const agentName = useLatestCallback(
    (kind: string): string => agentShortName(agentIdentities, kind),
    [agentIdentities],
  );
  const resourceAlerts = useResourceAlerts({
    apis,
    client,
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
  const settingsWaiting = settingsWaitingCounts(settingsWaitingInput).total;
  const settingsDetail = settingsWaitingTitles(settingsWaitingInput).total;
  const documentsWaiting = knowledgeCounts?.waiting ?? 0;
  const schedulesWaiting = attentionCount(schedules.schedules);
  const navCounts = useMemo(
    () => ({
      chats: needsYou ?? 0,
      knowledge: documentsWaiting,
      mcp: mcpWaiting,
      scheduled: schedulesWaiting,
      settings: settingsWaiting,
    }),
    [needsYou, documentsWaiting, mcpWaiting, schedulesWaiting, settingsWaiting],
  );
  const navDetails = useMemo<NavDetails>(() => {
    return {
      ...(documentsWaiting === 0
        ? {}
        : { knowledge: `${plural(documentsWaiting, 'document')} to review` }),
      ...(schedulesWaiting === 0
        ? {}
        : { scheduled: `${plural(schedulesWaiting, 'schedule')} to look at` }),
      ...(settingsDetail === '' ? {} : { settings: settingsDetail }),
      ...(mcpWaiting === 0
        ? {}
        : {
            mcp: `${plural(mcpWaiting, 'MCP server')} ${mcpWaiting === 1 ? 'needs' : 'need'} you`,
          }),
    };
  }, [documentsWaiting, schedulesWaiting, mcpWaiting, settingsDetail]);
  /** A page's own name in a phone's tabs, or in the menu while its section is on show: its list, whatever it has open. */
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
  /** Asks a page that is drawn afresh for what stood open on it when it was left. */
  const reopenKept = (next: AppView): void => {
    if (next === 'projects' && shownProjectId !== null) {
      setProjectRequest({
        projectId: shownProjectId,
        section: projectPartRef.current,
        kept: true,
      });
    } else if (next === 'scheduled' && shownScheduleId !== null) {
      setScheduleRequest({ scheduleId: shownScheduleId });
    } else if (next === 'knowledge' && shownDocumentId !== null) {
      setKnowledgeRequest({ documentId: shownDocumentId, kept: true });
    }
  };
  /** A press in the menu: its list from its own section, from another one the page as it was left. */
  const openFromMenu = useLatestCallback(
    (next: AppView): void => {
      if (sectionOf(next) !== sectionOf(view)) {
        forgetJumps();
        reopenKept(next);
        setView(next);
      } else if (next === 'chats' || next === 'settings') {
        // Their list stands beside what is open.
        openView(next);
      } else {
        openPage(next);
      }
    },
    [view, openView, openPage],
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

  return {
    strip,
    sectionNav,
    memoryWaiting,
    suggestedReplies,
    navCounts,
    navDetails,
    openFromMenu,
  };
}

export type ShellStatusPart = ReturnType<typeof useShellStatus>;
