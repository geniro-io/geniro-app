import {
  type PlanEpicArgs,
  PlanEpicArgsSchema,
} from '../../../tasks/epics.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

export function readPlanEpicArgs(
  args: Record<string, unknown>,
): ToolArgs<PlanEpicArgs> {
  return readToolArgs(PlanEpicArgsSchema.strict(), args);
}
