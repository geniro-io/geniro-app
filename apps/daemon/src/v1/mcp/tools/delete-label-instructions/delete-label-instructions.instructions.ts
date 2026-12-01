import { resourceCardWait } from '../resource-card-tool';

export function deleteLabelInstructionsInstructions(
  answersAtOnce: boolean,
): string {
  return `Delete the instructions a task label attaches to every card carrying it. The cards keep their labels; they stop getting these instructions. Use it when the user asks to remove what a label makes agents do. Do NOT use it to change instructions (save_label_instructions) or to remove a label from a card. ${resourceCardWait(answersAtOnce, 'Delete label instructions')}`;
}
