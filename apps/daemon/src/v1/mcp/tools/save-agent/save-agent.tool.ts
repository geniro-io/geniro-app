import { HOST_SAVE_AGENT_TOOL } from '../../../agents/chat.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { saveAgentInstructions } from './save-agent.instructions';
import { readSaveAgentArgs, type SaveAgentQuery } from './save-agent.reader';
import { saveAgentSchema } from './save-agent.schema';

export class SaveAgentTool extends ResourceCardTool<SaveAgentQuery> {
  readonly name = HOST_SAVE_AGENT_TOOL;

  protected readArgs(args: Record<string, unknown>): ToolArgs<SaveAgentQuery> {
    return readSaveAgentArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return saveAgentInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return saveAgentSchema();
  }
}
