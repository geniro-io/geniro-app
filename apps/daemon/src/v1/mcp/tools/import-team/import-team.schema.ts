import { z } from 'zod';

import { isAbsoluteYamlPath } from '../../../teams/utils/team-file-paths';
import { toolInputSchema } from '../tool-args';

export const importTeamArgsSchema = z
  .object({
    path: z
      .string()
      .refine(
        isAbsoluteYamlPath,
        'must be an absolute path to a .yaml or .yml file',
      )
      .describe('Absolute path of the team file on this Mac'),
  })
  .strict();

export function importTeamSchema(): Record<string, unknown> {
  return toolInputSchema(importTeamArgsSchema);
}
