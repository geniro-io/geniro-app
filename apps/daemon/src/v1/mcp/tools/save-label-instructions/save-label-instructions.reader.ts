import type { z } from 'zod';

import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { saveLabelInstructionsArgsSchema } from './save-label-instructions.schema';

export type SaveLabelInstructionsQuery = z.infer<
  typeof saveLabelInstructionsArgsSchema
>;

export function readSaveLabelInstructionsArgs(
  args: Record<string, unknown>,
): ToolArgs<SaveLabelInstructionsQuery> {
  return readToolArgs(saveLabelInstructionsArgsSchema, args);
}
