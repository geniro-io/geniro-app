import { resourceCardWait } from '../resource-card-tool';

export function deleteGroupInstructions(answersAtOnce: boolean): string {
  return `Delete a sidebar group. Its chats and projects are released to the loose list; nothing is deleted with it. Use it when the user asks to remove a group. Do NOT use it to delete chats or projects. ${resourceCardWait(answersAtOnce, 'Delete group')}`;
}
