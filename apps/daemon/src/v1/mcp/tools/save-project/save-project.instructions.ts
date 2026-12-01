import {
  HOST_DELETE_PROJECT_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
} from '../../../agents/chat.types';
import { resourceCardWait } from '../resource-card-tool';

/** What a model reads about `save_project`. */
export function saveProjectInstructions(answersAtOnce: boolean): string {
  return (
    'Create a project, or change one: its name, folder, default agent or team, approval mode, model, CLI profile, group and autopilot. It never writes Geniro’s database directly; the card is the only write. ' +
    'Use it when the user asks to create a project or to change one of those settings. To change a project, read it first with list_projects (its id and current values) and pass its projectId; leave projectId out to create one. A folder is an absolute path. A configDir is the <set:…> token list_projects or read_teams shows, never a path. ' +
    resourceCardWait(answersAtOnce, 'Create project or Save changes') +
    'Project instructions are changed with ' +
    HOST_PROJECT_INSTRUCTIONS_TOOL +
    ', and the description with the app. ' +
    'Do NOT use it to delete a project (' +
    HOST_DELETE_PROJECT_TOOL +
    '), to change a team (' +
    HOST_PROPOSE_TEAM_TOOL +
    ') or for a change the user did not ask for.'
  );
}
