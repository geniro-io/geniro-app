import { HOST_SAVE_GROUP_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { saveGroupInstructions } from './save-group.instructions';
import { readSaveGroupArgs, type SaveGroupQuery } from './save-group.reader';
import { saveGroupSchema } from './save-group.schema';

export class SaveGroupTool extends ResourceCardTool<SaveGroupQuery> {
  readonly name = HOST_SAVE_GROUP_TOOL;

  protected readArgs(args: Record<string, unknown>): ToolArgs<SaveGroupQuery> {
    return readSaveGroupArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return saveGroupInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return saveGroupSchema();
  }
}
