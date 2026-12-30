interface NamedTeam {
  slug: string;
  name: string;
  projectId: string | null;
  basedOn: string | null;
}

/**
 * What each team is called where its project is said already, by slug. A team
 * that only takes another into a project ("Dev Team · Shop") goes by the name
 * of that other one; one with a name of its own keeps it, and so do two that
 * follow the same team in one project.
 */
export function shownTeamNames(
  teams: readonly NamedTeam[],
  projects: readonly { id: string; name: string }[],
): Map<string, string> {
  return new Map(
    teams.map((team) => {
      const base = teams.find(({ slug }) => slug === team.basedOn);
      const project = projects.find(({ id }) => id === team.projectId);
      const alone =
        teams.filter(
          ({ basedOn, projectId }) =>
            basedOn === team.basedOn && projectId === team.projectId,
        ).length === 1;
      return [
        team.slug,
        base !== undefined &&
        project !== undefined &&
        alone &&
        team.name.endsWith(` · ${project.name}`)
          ? base.name
          : team.name,
      ] as const;
    }),
  );
}
