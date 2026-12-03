import { HOST_DELETE_GROUP_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { deleteGroupInstructions } from './delete-group.instructions';
import {
  type DeleteGroupQuery,
  readDeleteGroupArgs,
} from './delete-group.reader';
import { deleteGroupSchema } from './delete-group.schema';

export class DeleteGroupTool extends ResourceCardTool<DeleteGroupQuery> {
  readonly name = HOST_DELETE_GROUP_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<DeleteGroupQuery> {
    return readDeleteGroupArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return deleteGroupInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return deleteGroupSchema();
  }
}
