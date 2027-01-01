import type { ProjectSection } from './projects/project-detail';
import {
  SETTINGS_SECTIONS,
  type SettingsSection,
} from './settings/settings-sections';

/**
 * The address bar's view of the app — one member per `AppView` (see
 * `components/nav-rail.tsx`), each carrying whatever id that view can be
 * opened directly to. `chats`/`teams`/`tasks` carry `null` for "this
 * view, nothing further selected" rather than splitting into a separate
 * list-vs-item pair of members, which is what lets `App.tsx` build one from
 * its own state (`threadRequest`) without a branch per shape.
 */
export type Route =
  /** `list` asks for the list of chats itself, whatever thread is open. */
  | { view: 'chats'; runId: string | null; list?: true }
  | { view: 'agents'; agentId: string | null }
  | { view: 'teams'; slug: string | null; section?: 'triggers' }
  | { view: 'tasks'; projectId: string | null; taskId?: string }
  | { view: 'initiatives'; projectId?: string; taskId?: string }
  | { view: 'scheduled'; scheduleId: string | null }
  | { view: 'projects'; projectId: string | null; section?: ProjectSection }
  | { view: 'knowledge'; documentId: string | null }
  /** `server` opens one connection, by name, of that project or of the global list. */
  | { view: 'mcp'; projectId: string | null; server?: string }
  | { view: 'command-center' }
  | {
      view: 'settings';
      section: SettingsSection | null;
      /** The setting its section opens at. */
      setting?: IntegrationsSetting;
    };

/** The teams view's hash before the rename, still found in saved links. */
const LEGACY_TEAMS_VIEW = 'workflows';

/** The services of Settings → Integrations an address can open it at. */
const INTEGRATIONS_LINKS = ['github', 'linear', 'jira'] as const;
type IntegrationsSetting = (typeof INTEGRATIONS_LINKS)[number];

function isIntegrationsSetting(
  name: string | undefined,
): name is IntegrationsSetting {
  return INTEGRATIONS_LINKS.some((known) => known === name);
}

/** The settings section the Connections page was, still named by links in old messages. */
const LEGACY_MCP_SECTION = 'mcp';

/** Search by meaning's own section before it joined Knowledge. */
const LEGACY_SEARCH_SECTION = 'search';

/** The GitHub and GitLab accounts' own section before it joined Integrations. */
const LEGACY_CODE_ACCOUNTS_SECTION = 'code-accounts';

/** The statistics page before it became the Usage section of Settings. */
const LEGACY_STATS_VIEW = 'stats';

/** The phone's page of the views its tabs left out; every one of them has a place of its own now. */
const LEGACY_MORE_VIEW = 'more';

/**
 * Decode a hash's id segment, folding a malformed percent-escape into `null`
 * rather than throwing into a render — a pasted link is untrusted input, and
 * `decodeURIComponent` throws on a lone `%`.
 */
function decodeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/**
 * Parse a `window.location.hash` into a {@link Route}, or `null` for
 * anything this build does not recognise — an unknown view, a hash carrying a
 * stray id segment, or an id segment that fails to decode.
 * The caller's job on `null` is to leave the app on its current view rather
 * than blank it; this function only reads, it never falls back.
 */
export function parseRoute(hash: string): Route | null {
  // Strip a leading `#` and an optional `/`, so `#/chats/<id>` and the bare
  // `#chats/<id>` both resolve the same way.
  const path = hash.replace(/^#\/?/, '');
  const [rawView, rawId, rawSection] = path.split('/');
  if (rawId !== undefined && rawId.length > 0) {
    const id = decodeId(rawId);
    if (id === null) {
      return null;
    }
    switch (rawView) {
      case 'chats':
        return { view: 'chats', runId: id };
      case 'agents':
        return { view: 'agents', agentId: id };
      case 'teams':
      case LEGACY_TEAMS_VIEW:
        return rawSection === 'triggers'
          ? { view: 'teams', slug: id, section: rawSection }
          : { view: 'teams', slug: id };
      case 'tasks':
        return rawSection === undefined || rawSection === ''
          ? { view: 'tasks', projectId: id }
          : taskRoute('tasks', id, rawSection);
      case 'initiatives':
        return rawSection === undefined || rawSection === ''
          ? null
          : taskRoute('initiatives', id, rawSection);
      case 'scheduled':
        return { view: 'scheduled', scheduleId: id };
      case 'projects':
        return projectRoute(id, rawSection);
      case 'knowledge':
        return { view: 'knowledge', documentId: id };
      case 'mcp':
        return mcpRoute(id, rawSection);
      case 'settings': {
        if (id === LEGACY_MCP_SECTION) {
          return { view: 'mcp', projectId: null };
        }
        const section = sectionNamed(id);
        return section === null
          ? null
          : section === 'integrations' && isIntegrationsSetting(rawSection)
            ? { view: 'settings', section, setting: rawSection }
            : { view: 'settings', section };
      }
      default:
        return null;
    }
  }
  switch (rawView) {
    case 'chats':
      return { view: 'chats', runId: null };
    case 'agents':
      return { view: 'agents', agentId: null };
    case 'teams':
    case LEGACY_TEAMS_VIEW:
      return { view: 'teams', slug: null };
    case 'tasks':
      return { view: 'tasks', projectId: null };
    case 'initiatives':
      return { view: 'initiatives' };
    case 'scheduled':
      return { view: 'scheduled', scheduleId: null };
    case 'projects':
      return { view: 'projects', projectId: null };
    case 'knowledge':
      return { view: 'knowledge', documentId: null };
    case 'mcp':
      return { view: 'mcp', projectId: null };
    case 'command-center':
      return { view: 'command-center' };
    case 'settings':
      return { view: 'settings', section: null };
    case LEGACY_STATS_VIEW:
      return { view: 'settings', section: 'usage' };
    case LEGACY_MORE_VIEW:
      return { view: 'chats', runId: null, list: true };
    default:
      return null;
  }
}

/** The pages a project's page opens inside itself, as its address names them. */
const PROJECT_SECTIONS = [
  'instructions',
  'tools',
  'autopilot',
  'run-configurations',
] as const satisfies readonly ProjectSection[];

/** What an address could name before the page lost its tabs: the project itself now. */
const FORMER_PROJECT_TABS: readonly string[] = ['team', 'settings'];

/** The projects view on one project, and on one of its sections when the address names it. */
function projectRoute(
  projectId: string,
  rawSection: string | undefined,
): Route | null {
  if (
    rawSection === undefined ||
    rawSection === '' ||
    FORMER_PROJECT_TABS.includes(rawSection)
  ) {
    return { view: 'projects', projectId };
  }
  const section = PROJECT_SECTIONS.find((name) => name === rawSection);
  return section === undefined
    ? null
    : { view: 'projects', projectId, section };
}

/** What an address names the global list by, where a project's id would stand. */
const EVERY_PROJECT_MCP = 'global';

/** The Connections page on one place, and on one connection of it when the address names it. */
function mcpRoute(place: string, rawServer: string | undefined): Route | null {
  const projectId = place === EVERY_PROJECT_MCP ? null : place;
  if (rawServer === undefined || rawServer === '') {
    return { view: 'mcp', projectId };
  }
  const server = decodeId(rawServer);
  return server === null ? null : { view: 'mcp', projectId, server };
}

/** The page of the board on one card, named by its project and its own id. */
function taskRoute(
  view: 'tasks' | 'initiatives',
  projectId: string,
  rawTaskId: string,
): Route | null {
  const taskId = decodeId(rawTaskId);
  return taskId === null ? null : { view, projectId, taskId };
}

function sectionNamed(name: string): SettingsSection | null {
  if (name === LEGACY_SEARCH_SECTION) {
    return 'knowledge';
  }
  if (name === LEGACY_CODE_ACCOUNTS_SECTION) {
    return 'integrations';
  }
  return SETTINGS_SECTIONS.find((section) => section === name) ?? null;
}

/**
 * The id a route's address carries after its view, or null when it carries
 * none. Exhaustive over the views, so a new one must say what it carries.
 */
function idOf(route: Route): string | null {
  switch (route.view) {
    case 'chats':
      return route.runId;
    case 'agents':
      return route.agentId;
    case 'teams':
      return route.slug;
    case 'tasks':
    case 'projects':
      return route.projectId;
    case 'mcp':
      return (
        route.projectId ??
        (route.server === undefined ? null : EVERY_PROJECT_MCP)
      );
    case 'initiatives':
      return route.projectId ?? null;
    case 'scheduled':
      return route.scheduleId;
    case 'knowledge':
      return route.documentId;
    case 'settings':
      return route.section;
    case 'command-center':
      return null;
  }
}

/**
 * The inverse of {@link parseRoute} — `parseRoute(formatRoute(route))` must
 * round-trip for every arm, which is what `routing.spec.ts` pins.
 */
export function formatRoute(route: Route): string {
  const id = idOf(route);
  if (id === null) {
    return `#/${route.view}`;
  }
  const tail =
    route.view === 'projects' || route.view === 'teams'
      ? route.section
      : route.view === 'tasks' || route.view === 'initiatives'
        ? route.taskId
        : route.view === 'mcp'
          ? route.server
          : route.view === 'settings'
            ? route.setting
            : undefined;
  return `#/${route.view}/${encodeURIComponent(id)}${
    tail === undefined ? '' : `/${encodeURIComponent(tail)}`
  }`;
}
