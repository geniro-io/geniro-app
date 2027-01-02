import { HOST_ARCHIVE_THREADS_TOOL } from '../../../agents/chat.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { archiveThreadsInstructions } from './archive-threads.instructions';
import {
  archiveThreadsResultText,
  readArchiveThreadsArgs,
} from './archive-threads.reader';
import { archiveThreadsSchema } from './archive-threads.schema';

export class ArchiveThreadsTool extends CommandCenterMcpTool {
  readonly name = HOST_ARCHIVE_THREADS_TOOL;

  protected instructions(): string {
    return archiveThreadsInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return archiveThreadsSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readArchiveThreadsArgs(args),
      (input) => this.ops.archive(runId, input),
      (answer) => this.text(archiveThreadsResultText(answer)),
    );
  }
}
