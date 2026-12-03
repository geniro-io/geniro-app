import { z } from 'zod';

import { toolInputSchema } from '../tool-args';

export const deleteTeamArgsSchema = z
  .object({
    slug: z.string().min(1).describe('The library slug of the team to delete'),
  })
  .strict();

export function deleteTeamSchema(): Record<string, unknown> {
  return toolInputSchema(deleteTeamArgsSchema);
}
