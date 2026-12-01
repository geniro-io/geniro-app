import { toolInputSchema } from '../tool-args';
import { SaveProjectArgsSchema } from './save-project.reader';

/** `save_project`'s arguments, generated from the schema they are read with. */
export function saveProjectSchema(): Record<string, unknown> {
  return toolInputSchema(SaveProjectArgsSchema);
}
