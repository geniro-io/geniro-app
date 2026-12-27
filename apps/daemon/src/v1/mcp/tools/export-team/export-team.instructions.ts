import { resourceCardWait } from '../resource-card-tool';

export function exportTeamInstructions(answersAtOnce: boolean): string {
  return `Export a library team, or one saved agent, to a .yaml file at an absolute path the user chose on this Mac. A team's file holds its agents, the team it is based on and the documents that live in it, so another Mac can open it by itself; accounts and pictures stay behind. A file already at that path is replaced once the user presses Export. Use it when the user asks to save or share a team or an agent as a file. Do NOT use it to read a team (read_teams) or to change one (propose_team). ${resourceCardWait(answersAtOnce, 'Export')}`;
}
