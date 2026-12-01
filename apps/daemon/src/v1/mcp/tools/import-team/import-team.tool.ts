import { HOST_IMPORT_TEAM_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { importTeamInstructions } from './import-team.instructions';
import { type ImportTeamQuery, readImportTeamArgs } from './import-team.reader';
import { importTeamSchema } from './import-team.schema';

export class ImportTeamTool extends ResourceCardTool<ImportTeamQuery> {
  readonly name = HOST_IMPORT_TEAM_TOOL;

  protected readArgs(args: Record<string, unknown>): ToolArgs<ImportTeamQuery> {
    return readImportTeamArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return importTeamInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return importTeamSchema();
  }
}
