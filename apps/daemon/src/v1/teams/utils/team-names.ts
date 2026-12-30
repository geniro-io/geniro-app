interface NamedTeam {
  slug: string;
  name: string;
  projectId: string | null;
  basedOn: string | null;
}

/**
 * What each team is called where its project is said already, by slug. A team
 * named exactly by the one it follows and its project ("Dev Team · Shop") goes
 * by the name of that other one; any other name is its own and is kept.
 *
 * TWIN: `ownNameIn` in `apps/ui/src/renderer/teams/team-title.tsx`.
 */
export function shownTeamNames(
  teams: readonly NamedTeam[],
  projects: readonly { id: string; name: string }[],
): Map<string, string> {
  return new Map(
    teams.map((team) => {
      const base = teams.find(({ slug }) => slug === team.basedOn);
      const project = projects.find(({ id }) => id === team.projectId);
      return [
        team.slug,
        base !== undefined &&
        project !== undefined &&
        team.name === `${base.name} · ${project.name}`
          ? base.name
          : team.name,
      ] as const;
    }),
  );
}
