import { resourceCardWait } from '../resource-card-tool';

export function deletePluginInstructions(answersAtOnce: boolean): string {
  return `Delete a plugin by its slug: its folder and its approved copy go; its backups stay, and so does what it saved between runs unless the user ticks that on the card. Use it when the user asks to remove a plugin. Do NOT use it to change a plugin's command or folders (save_plugin). ${resourceCardWait(answersAtOnce, 'Delete plugin')}`;
}
