import { HOST_SAVE_PROJECT_TOOL } from '../../../agents/chat.types';
import { resourceCardWait } from '../resource-card-tool';

/** What a model reads about `delete_project`. */
export function deleteProjectInstructions(answersAtOnce: boolean): string {
  return (
    'Delete a project and every card on its board. Its chats are kept and unlinked from it, its folder on disk is untouched, and its knowledge and memory move to Global. It never writes Geniro’s database directly; the card is the only write. ' +
    'Use it when the user asks to delete a project. The card names how many cards and label instructions go with it. ' +
    resourceCardWait(answersAtOnce, 'Delete project') +
    'Do NOT use it to change a project (' +
    HOST_SAVE_PROJECT_TOOL +
    '), or for a deletion the user did not ask for.'
  );
}
