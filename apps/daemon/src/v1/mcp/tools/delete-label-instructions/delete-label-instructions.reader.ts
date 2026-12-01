import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { deleteLabelInstructionsArgsSchema } from './delete-label-instructions.schema';

export type DeleteLabelInstructionsQuery = z.infer<
  typeof deleteLabelInstructionsArgsSchema
>;

export function readDeleteLabelInstructionsArgs(
  args: Record<string, unknown>,
): ToolArgs<DeleteLabelInstructionsQuery> {
  return readToolArgs(deleteLabelInstructionsArgsSchema, args);
}
