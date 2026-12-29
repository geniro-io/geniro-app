import { type ScopedEntry, standInsOf } from './library-scope';

/**
 * The team that runs in a project which chose `teamSlug`: the project's own one
 * standing in for it, else itself; null where several stand in, which the daemon
 * refuses to run.
 */
export function projectTeamSlug(
  project: { id: string; teamSlug: string },
  teams: readonly {
    slug: string;
    projectId: string | null;
    basedOn: string | null;
    insteadOf: string | null;
  }[],
): string | null {
  const standIns = standInsOf(
    teams.map(({ slug, ...team }) => ({ id: slug, ...team })),
    project.teamSlug,
    project.id,
  );
  if (standIns.length === 0) {
    return project.teamSlug;
  }
  return standIns.length === 1 ? standIns[0]!.id : null;
}

/**
 * The saved agents that work in a project: the ones that live only there, the
 * one it chose to do the work, and the members of the team it chose.
 */
export function agentsInProject(
  project: { id: string; agentId: string | null },
  agents: readonly ScopedEntry[],
  teamMembers: readonly string[],
): ReadonlySet<string> {
  const chosen =
    project.agentId !== null &&
    standInsOf(agents, project.agentId, project.id).length === 0
      ? [project.agentId]
      : [];
  return new Set([
    ...agents
      .filter((agent) => agent.projectId === project.id)
      .map((agent) => agent.id),
    ...chosen,
    ...teamMembers,
  ]);
}
