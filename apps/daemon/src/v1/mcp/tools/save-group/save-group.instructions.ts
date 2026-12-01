import { resourceCardWait } from '../resource-card-tool';

export function saveGroupInstructions(answersAtOnce: boolean): string {
  return `Create a sidebar group, or change one's name, colour, auto-file folder or auto-file team. Pass an id to change an existing group; a null auto-file field clears that rule. Use it when the user asks for a new group of chats, a rename, a new colour, or new chats in a folder or from a team to file into one. Do NOT use it to move a chat or a project into a group, or to delete a group (delete_group). ${resourceCardWait(answersAtOnce, 'Create group or Save changes')}`;
}
