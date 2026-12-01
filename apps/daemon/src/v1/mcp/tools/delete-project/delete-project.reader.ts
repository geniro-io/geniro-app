import { z } from 'zod';

import type { DeleteProjectArgs } from '../../../projects/projects.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** `delete_project`'s arguments, read strictly. */
export const DeleteProjectArgsSchema = z
  .object({
    projectId: z
      .string()
      .min(1)
      .describe('The project to delete, by id (list_projects shows them).'),
  })
  .strict();

export function readDeleteProjectArgs(
  args: Record<string, unknown>,
): ToolArgs<DeleteProjectArgs> {
  return readToolArgs<DeleteProjectArgs>(DeleteProjectArgsSchema, args);
}
