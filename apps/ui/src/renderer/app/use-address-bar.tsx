import { useEffect, useRef, useState } from 'react';

import type { AppView } from '../components/nav-rail';
import { keepsHeldAddress } from '../components/use-phone-back-entry';
import { formatRoute, parseRoute, type Route } from '../routing';
import type { SettingsSection } from '../settings/Settings';
import { viewOf } from './app-shared';
import type { AppPagesPart } from './use-app-pages';
import type { ShellDataPart } from './use-shell-data';
import type { WayAroundPart } from './use-way-around';
import type { WindowStatePart } from './use-window-state';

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

/** The page on show, written into the address and read from it. */
export function useAddressBar({
  appPages,
  windowState,
  wayAround,
  shellData,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
  wayAround: WayAroundPart;
  shellData: ShellDataPart;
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
    shownAgentId,
    setView,
    setManagerOpen,
    setThreadRequest,
    setProjectRequest,
    setScheduleRequest,
    setMcpPlace,
    setKnowledgeRequest,
    setAgentRequest,
    setTeamRequest,
    setBoardProjectRequest,
    setSettingsSection,
  } = appPages;
  const { settingsSectionOpen, showFirstPage, setSettingsSectionOpen } =
    windowState;
  const { noteJump } = wayAround;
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
        setTeamRequest({ slug: route.slug });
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
}
