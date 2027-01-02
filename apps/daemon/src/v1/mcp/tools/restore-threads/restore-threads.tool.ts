import { HOST_RESTORE_THREADS_TOOL } from '../../../agents/chat.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { restoreThreadsInstructions } from './restore-threads.instructions';
import {
  readRestoreThreadsArgs,
  restoreThreadsResultText,
} from './restore-threads.reader';
import { restoreThreadsSchema } from './restore-threads.schema';

export class RestoreThreadsTool extends CommandCenterMcpTool {
  readonly name = HOST_RESTORE_THREADS_TOOL;

  protected instructions(): string {
    return restoreThreadsInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return restoreThreadsSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readRestoreThreadsArgs(args),
      (input) => this.ops.restore(runId, input),
      (answer) => this.text(restoreThreadsResultText(answer)),
    );
  }
}
