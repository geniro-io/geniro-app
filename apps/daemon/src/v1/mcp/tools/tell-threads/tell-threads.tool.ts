import { HOST_TELL_THREADS_TOOL } from '../../../agents/chat.types';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { tellThreadsInstructions } from './tell-threads.instructions';
import {
  readTellThreadsArgs,
  tellThreadsResultText,
} from './tell-threads.reader';
import { tellThreadsSchema } from './tell-threads.schema';

/** `tell_threads` — offered only to the command center's manager and a project's own chat. */
export class TellThreadsTool extends CommandCenterMcpTool {
  readonly name = HOST_TELL_THREADS_TOOL;

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canReachThreads(runId, memberId);
  }

  protected instructions({ runId, memberId }: McpListContext): string {
    return tellThreadsInstructions(this.managers.canManage(runId, memberId));
  }

  protected inputSchema({
    runId,
    memberId,
  }: McpListContext): Record<string, unknown> {
    return tellThreadsSchema(this.managers.canManage(runId, memberId));
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readTellThreadsArgs(args),
      (input) => this.ops.tell(runId, input),
      (answer) => this.text(tellThreadsResultText(answer)),
    );
  }
}
