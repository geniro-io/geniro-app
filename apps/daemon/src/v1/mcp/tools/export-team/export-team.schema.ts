import { z } from 'zod';

import { isAbsoluteYamlPath } from '../../../teams/utils/team-file-paths';
import { toolInputSchema } from '../tool-args';

export const exportTeamArgsSchema = z
  .object({
    slug: z.string().min(1).describe('The library slug of the team to export'),
    path: z
      .string()
      .refine(
        isAbsoluteYamlPath,
        'must be an absolute path to a .yaml or .yml file',
      )
      .describe('Absolute path of the file to write, chosen with the user'),
  })
  .strict();

export function exportTeamSchema(): Record<string, unknown> {
  return toolInputSchema(exportTeamArgsSchema);
}
