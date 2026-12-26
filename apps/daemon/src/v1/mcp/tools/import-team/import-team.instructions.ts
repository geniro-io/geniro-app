import { resourceCardWait } from '../resource-card-tool';

export function importTeamInstructions(answersAtOnce: boolean): string {
  return `Import a team or a saved agent into the library from a .yaml or .yml file on this Mac, given by its absolute path. Nothing of the user's is overwritten: an identical agent is reused, another of the same name is added under a new one. The file is checked before the card; one that is neither a valid team nor an agent is refused without its contents. Use it when the user asks to bring in a file they already have. Do NOT use it to build a team or an agent from words (propose_team, save_agent) or to read a team (read_teams). ${resourceCardWait(answersAtOnce, 'Import')}`;
}
