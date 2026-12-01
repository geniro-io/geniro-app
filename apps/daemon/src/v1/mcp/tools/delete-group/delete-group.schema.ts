import { z } from 'zod';

import { toolInputSchema } from '../tool-args';

export const deleteGroupArgsSchema = z
  .object({ id: z.string().min(1).describe('The id of the group to delete') })
  .strict();

export function deleteGroupSchema(): Record<string, unknown> {
  return toolInputSchema(deleteGroupArgsSchema);
}
