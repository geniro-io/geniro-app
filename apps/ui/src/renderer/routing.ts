import type { ProjectTab } from './projects/project-detail';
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
  | { view: 'chats'; runId: string | null }
  | { view: 'teams'; slug: string | null }
  | { view: 'tasks'; projectId: string | null }
  | { view: 'scheduled'; scheduleId: string | null }
  | { view: 'projects'; projectId: string | null; tab?: ProjectTab }
  | { view: 'knowledge'; documentId: string | null }
  | { view: 'command-center' }
  | { view: 'settings'; section: SettingsSection | null }
  | { view: 'stats' }
  | { view: 'more' };

/** The teams view's hash before the rename, still found in saved links. */
const LEGACY_TEAMS_VIEW = 'workflows';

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
 * anything this build does not recognise — an unknown view, a settings/stats
 * hash carrying a stray id segment, or an id segment that fails to decode.
 * The caller's job on `null` is to leave the app on its current view rather
 * than blank it; this function only reads, it never falls back.
 */
export function parseRoute(hash: string): Route | null {
  // Strip a leading `#` and an optional `/`, so `#/chats/<id>` and the bare
  // `#chats/<id>` both resolve the same way.
  const path = hash.replace(/^#\/?/, '');
  const [rawView, rawId, rawTab] = path.split('/');
  if (rawId !== undefined && rawId.length > 0) {
    const id = decodeId(rawId);
    if (id === null) {
      return null;
    }
    switch (rawView) {
      case 'chats':
        return { view: 'chats', runId: id };
      case 'teams':
      case LEGACY_TEAMS_VIEW:
        return { view: 'teams', slug: id };
      case 'tasks':
        return { view: 'tasks', projectId: id };
      case 'scheduled':
        return { view: 'scheduled', scheduleId: id };
      case 'projects':
        return projectRoute(id, rawTab);
      case 'knowledge':
        return { view: 'knowledge', documentId: id };
      case 'settings': {
        const section = sectionNamed(id);
        return section === null ? null : { view: 'settings', section };
      }
      default:
        // `stats` takes no id at all — a stray segment names no route rather
        // than one this build merely ignores.
        return null;
    }
  }
  switch (rawView) {
    case 'chats':
      return { view: 'chats', runId: null };
    case 'teams':
    case LEGACY_TEAMS_VIEW:
      return { view: 'teams', slug: null };
    case 'tasks':
      return { view: 'tasks', projectId: null };
    case 'scheduled':
      return { view: 'scheduled', scheduleId: null };
    case 'projects':
      return { view: 'projects', projectId: null };
    case 'knowledge':
      return { view: 'knowledge', documentId: null };
    case 'command-center':
      return { view: 'command-center' };
    case 'settings':
      return { view: 'settings', section: null };
    case 'stats':
      return { view: 'stats' };
    case 'more':
      return { view: 'more' };
    default:
      return null;
  }
}

/** The tabs a project's page can open on, as its address names them. */
const PROJECT_TABS = [
  'instructions',
  'team',
  'settings',
] as const satisfies readonly ProjectTab[];

/** The projects view on one project, and on one of its tabs when the address names it. */
function projectRoute(
  projectId: string,
  rawTab: string | undefined,
): Route | null {
  if (rawTab === undefined || rawTab === '') {
    return { view: 'projects', projectId };
  }
  const tab = PROJECT_TABS.find((name) => name === rawTab);
  return tab === undefined ? null : { view: 'projects', projectId, tab };
}

function sectionNamed(name: string): SettingsSection | null {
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
    case 'teams':
      return route.slug;
    case 'tasks':
    case 'projects':
      return route.projectId;
    case 'scheduled':
      return route.scheduleId;
    case 'knowledge':
      return route.documentId;
    case 'settings':
      return route.section;
    case 'command-center':
    case 'stats':
    case 'more':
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
  const tab =
    route.view === 'projects' && route.tab !== undefined ? `/${route.tab}` : '';
  return `#/${route.view}/${encodeURIComponent(id)}${tab}`;
}
