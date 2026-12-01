import { toolInputSchema } from '../tool-args';
import { DeleteProjectArgsSchema } from './delete-project.reader';

/** `delete_project`'s arguments, generated from the schema they are read with. */
export function deleteProjectSchema(): Record<string, unknown> {
  return toolInputSchema(DeleteProjectArgsSchema);
}
