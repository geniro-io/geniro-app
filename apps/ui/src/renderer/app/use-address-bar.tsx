import { useEffect, useRef, useState } from 'react';

import type { AppView } from '../components/nav-rail';
import { useLatestCallback } from '../components/use-latest-callback';
import {
  keepsHeldAddress,
  underPhonePage,
} from '../components/use-phone-back-entry';
import { formatRoute, parseRoute, type Route } from '../routing';
import { INTEGRATIONS_SETTINGS } from '../settings/catalog/integrations';
import type { SettingsSection } from '../settings/Settings';
import type { TaskAddress } from '../tasks/Tasks';
import { teamRequestOf, viewOf } from './app-shared';
import type { AppPagesPart } from './use-app-pages';
import type { ShellActionsPart } from './use-shell-actions';
import type { ShellDataPart } from './use-shell-data';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

/** Marks the entry a link to a card made, so a Back onto it is not read as the link again. */
const LINKED_CARD = 'geniroLinkedCard';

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
    case 'tasks':
    case 'initiatives':
      return route.taskId ?? null;
    default:
      return null;
  }
}

/** The board's page on the card it shows, else the page alone. */
function boardRoute(
  page: 'tasks' | 'initiatives',
  shownTask: TaskAddress | null,
): Route {
  if (shownTask?.page === page) {
    const { projectId, taskId } = shownTask;
    return { view: page, projectId, taskId };
  }
  return page === 'tasks' ? { view: page, projectId: null } : { view: page };
}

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
 * `teams` picks its own open item internally (the builder's selection), so from
 * here it is addressed by view alone. `tasks` and `initiatives` are addressed
 * by the card the board reports on show, `projects` by the project its page
 * reports on show, and `settings` by its section only while that section is
 * open, the list being the bare view.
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
  shownTask: TaskAddress | null,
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
    case 'initiatives':
      return boardRoute(view, shownTask);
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

/** The page on show, written into the address and read from it. */
export function useAddressBar({
  appPages,
  windowState,
  wayAround,
  shellData,
  shellActions,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
  shellActions: ShellActionsPart;
}) {
  const {
    view,
    openRunId,
    shownProjectId,
    shownDocumentId,
    settingsSection,
    shownScheduleId,
    mcpPlace,
    managerOpen,
    chatsSplit,
    shownAgentId,
    shownTask,
    setView,
    setManagerOpen,
    openManagerHere,
    setThreadRequest,
    setProjectRequest,
    setScheduleRequest,
    setMcpPlace,
    setMcpServerRequest,
    setKnowledgeRequest,
    setAgentRequest,
    setTeamRequest,
    setBoardProjectRequest,
    setSettingsSection,
  } = appPages;
  const {
    settingsSectionOpen,
    showFirstPage,
    setSettingsSectionOpen,
    setSettingOpensAt,
  } = windowState;
  const { noteJump, returnTo } = wayAround;
  const leaveWindows = useLatestCallback(shellActions.leaveFor, []);
  const noteFocus = useLatestCallback(shellActions.noteFocus, []);
  const isShown = useLatestCallback(
    (projectId: string, taskId: string): boolean =>
      shownTask?.projectId === projectId && shownTask.taskId === taskId,
    [],
  );
  const isSplit = useLatestCallback((): boolean => chatsSplit.pair, []);
  const { inbox } = shellData;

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
        // Beside a thread the manager has the address only while it is the half in use.
        managerOpen && (!chatsSplit.pair || openRunId === null),
        shownAgentId,
        shownTask,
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
    shownTask,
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
    const follow = (route: Route, followed: boolean): void => {
      inbox.opening.set(null);
      const linkedId = itemOf(route);
      if (linkedId !== null && followed) {
        // Both pages of the board keep their way back under `tasks`.
        noteJump(
          route.view === 'initiatives' ? 'tasks' : viewOf(route.view),
          linkedId,
        );
      }
      setView(viewOf(route.view));
      if (route.view === 'command-center') {
        openManagerHere();
      }
      if (route.view === 'chats') {
        if (!isSplit()) {
          setManagerOpen(false);
        }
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
        setMcpServerRequest(route.server ?? null);
      }
      if (route.view === 'knowledge' && route.documentId !== null) {
        setKnowledgeRequest({ documentId: route.documentId });
      }
      if (route.view === 'agents' && route.agentId !== null) {
        setAgentRequest(route.agentId);
      }
      if (route.view === 'teams' && route.slug !== null) {
        setTeamRequest(teamRequestOf(route.slug, route.section));
      }
      if (route.view === 'tasks' || route.view === 'initiatives') {
        if (route.taskId === undefined) {
          if (route.projectId) {
            setBoardProjectRequest({ projectId: route.projectId });
          }
        } else if (route.projectId) {
          const { projectId, taskId } = route;
          if (followed) {
            setBoardProjectRequest({ projectId, taskId });
            history.replaceState({ [LINKED_CARD]: true }, '');
          } else if (
            !underPhonePage() &&
            !isShown(projectId, taskId) &&
            !returnTo(route.view, projectId, taskId)
          ) {
            setBoardProjectRequest({ projectId, taskId });
          }
        }
      }
      if (route.view === 'settings') {
        if (route.section !== null) {
          setSettingsSection(route.section);
          setSettingsSectionOpen(true);
          if (route.setting !== undefined) {
            setSettingOpensAt(INTEGRATIONS_SETTINGS[route.setting]);
          }
        } else if (followed) {
          setSettingsSectionOpen(false);
        }
      }
      setLinkArrivals((count) => count + 1);
    };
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
      // A followed link makes an entry with no state; a Back lands on one the
      // phone's pages marked, and those close what stands over them themselves.
      const followed = !history.state;
      if (!followed) {
        follow(route, followed);
        return;
      }
      noteFocus();
      if (leaveWindows(() => follow(route, followed)) && written !== null) {
        history.replaceState(history.state, '', written);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [showFirstPage]);
}
