import { HOST_READ_COMMAND_CENTER_TOOL } from '../../../agents/chat.types';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { readCommandCenterInstructions } from './read-command-center.instructions';
import {
  readCommandCenterResultText,
  readReadCommandCenterArgs,
} from './read-command-center.reader';
import { readCommandCenterSchema } from './read-command-center.schema';

/** `read_command_center` — offered only to the command center's manager and a project's own chat. */
export class ReadCommandCenterTool extends CommandCenterMcpTool {
  readonly name = HOST_READ_COMMAND_CENTER_TOOL;

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canReachThreads(runId, memberId);
  }

  protected instructions(): string {
    return readCommandCenterInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return readCommandCenterSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readReadCommandCenterArgs(args),
      () => this.ops.read(runId),
      (answer) => this.noteThenJson(readCommandCenterResultText(answer)),
    );
  }
}
