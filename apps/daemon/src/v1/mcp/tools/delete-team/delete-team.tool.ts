import { HOST_DELETE_TEAM_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { deleteTeamInstructions } from './delete-team.instructions';
import { type DeleteTeamQuery, readDeleteTeamArgs } from './delete-team.reader';
import { deleteTeamSchema } from './delete-team.schema';

export class DeleteTeamTool extends ResourceCardTool<DeleteTeamQuery> {
  readonly name = HOST_DELETE_TEAM_TOOL;

  protected readArgs(args: Record<string, unknown>): ToolArgs<DeleteTeamQuery> {
    return readDeleteTeamArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return deleteTeamInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return deleteTeamSchema();
  }
}
