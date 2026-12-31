import type { AppView } from '../components/nav-rail';
import { pageChunk } from '../page-chunk';
import type { Route } from '../routing';
import type { TeamOpenRequest } from '../teams/screen/teams-screen';
import type { TeamSection } from '../teams/team-page';

// Code-split the conditionally-rendered views: Teams and Settings each bring
// their own tree — eager imports would put both in the startup chunk of the
// always-mounted shell.
export const Teams = pageChunk(() =>
  import('../teams/Teams').then((m) => m.Teams),
);

export const AgentsPage = pageChunk(() =>
  import('../agents/agents-page').then((m) => m.AgentsPage),
);

export const Settings = pageChunk(() =>
  import('../settings/Settings').then((m) => m.Settings),
);

export const Tasks = pageChunk(() =>
  import('../tasks/Tasks').then((m) => m.Tasks),
);

export const Scheduled = pageChunk(() =>
  import('../scheduled/Scheduled').then((m) => m.Scheduled),
);

export const Projects = pageChunk(() =>
  import('../projects/Projects').then((m) => m.Projects),
);

export const Knowledge = pageChunk(() =>
  import('../knowledge/Knowledge').then((m) => m.Knowledge),
);

export const Mcp = pageChunk(() => import('../mcp/Mcp').then((m) => m.Mcp));

/** The view an address opens; the manager's own address is the Chats page. */
export function viewOf(view: Route['view']): AppView {
  return view === 'command-center' ? 'chats' : view;
}

/** The team an address opens, on the section it names. */
export function teamRequestOf(
  slug: string,
  section?: TeamSection,
): TeamOpenRequest {
  return section === undefined ? { slug } : { slug, section, linked: true };
}
