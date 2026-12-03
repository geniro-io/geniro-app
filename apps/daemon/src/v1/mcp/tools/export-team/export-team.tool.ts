import { HOST_EXPORT_TEAM_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { exportTeamInstructions } from './export-team.instructions';
import { type ExportTeamQuery, readExportTeamArgs } from './export-team.reader';
import { exportTeamSchema } from './export-team.schema';

export class ExportTeamTool extends ResourceCardTool<ExportTeamQuery> {
  readonly name = HOST_EXPORT_TEAM_TOOL;

  protected readArgs(args: Record<string, unknown>): ToolArgs<ExportTeamQuery> {
    return readExportTeamArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return exportTeamInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return exportTeamSchema();
  }
}
