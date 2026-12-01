import { resourceCardWait } from '../resource-card-tool';

export function exportTeamInstructions(answersAtOnce: boolean): string {
  return `Export a library team to a .yaml file at an absolute path the user chose on this Mac. A file already at that path is replaced once the user presses Export. Use it when the user asks to save a copy of a team as a file. Do NOT use it to read a team (read_teams) or to change one (propose_team). ${resourceCardWait(answersAtOnce, 'Export')}`;
}
