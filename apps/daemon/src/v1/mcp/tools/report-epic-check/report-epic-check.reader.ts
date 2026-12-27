import {
  type ReportEpicCheckArgs,
  ReportEpicCheckArgsSchema,
} from '../../../tasks/epics.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

export function readReportEpicCheckArgs(
  args: Record<string, unknown>,
): ToolArgs<ReportEpicCheckArgs> {
  return readToolArgs(ReportEpicCheckArgsSchema.strict(), args);
}
