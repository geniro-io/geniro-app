import { resourceCardWait } from '../resource-card-tool';

export function deleteTeamInstructions(answersAtOnce: boolean): string {
  return `Delete a team from the library by its slug: its file moves to the library's .backups folder and its builder chat goes, its memory is kept, its knowledge moves to Global, and the projects that default to it are listed on the card. Use it when the user asks to delete a team. Do NOT use it to change a team (propose_team) or to stop a team that is running. ${resourceCardWait(answersAtOnce, 'Delete team')}`;
}
