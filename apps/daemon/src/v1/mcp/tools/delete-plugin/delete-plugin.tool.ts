import { HOST_DELETE_PLUGIN_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { deletePluginInstructions } from './delete-plugin.instructions';
import {
  type DeletePluginQuery,
  readDeletePluginArgs,
} from './delete-plugin.reader';
import { deletePluginSchema } from './delete-plugin.schema';

export class DeletePluginTool extends ResourceCardTool<DeletePluginQuery> {
  readonly name = HOST_DELETE_PLUGIN_TOOL;

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<DeletePluginQuery> {
    return readDeletePluginArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return deletePluginInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return deletePluginSchema();
  }
}
