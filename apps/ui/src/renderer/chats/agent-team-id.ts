/** TWIN: `agentTeamIdOf` and its prefix in the daemon's `run-kind.ts`. */
const PREFIX = 'agent:';

export function agentTeamIdOf(agentId: string): string {
  return `${PREFIX}${agentId}`;
}

/** The saved agent a run's `teamId` stands for, or null for a team's. */
export function agentIdOfTeamId(teamId: string): string | null {
  return teamId.startsWith(PREFIX) ? teamId.slice(PREFIX.length) : null;
}
