import { resourceCardWait } from '../resource-card-tool';

export function importTeamInstructions(answersAtOnce: boolean): string {
  return `Import a team into the library from a .yaml or .yml file on this Mac, given by its absolute path. The file is checked before the card; a file that is not a valid team is refused without its contents. Use it when the user asks to bring in a team file they already have. Do NOT use it to build a team from words (propose_team) or to read a team (read_teams). ${resourceCardWait(answersAtOnce, 'Import')}`;
}
