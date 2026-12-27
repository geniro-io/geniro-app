import { resourceCardWait } from '../resource-card-tool';

export function saveLabelInstructionsInstructions(
  answersAtOnce: boolean,
): string {
  return `Create the instructions a task label or a task type (\`type\`) attaches to every card carrying it, for every project or for one project: what an agent running on such a card is told. A change to a label or type that already has instructions in that scope is made by passing its id. Use it when the user asks to add, change or scope what a label makes agents do. Do NOT use it to delete instructions (delete_label_instructions), to change a project's own instructions (save_project), or to label a card (create_task, update_task). ${resourceCardWait(answersAtOnce, 'Create label instructions or Save changes')}`;
}
