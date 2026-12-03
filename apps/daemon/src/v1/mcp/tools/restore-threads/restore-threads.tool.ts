import { HOST_RESTORE_THREADS_TOOL } from '../../../agents/chat.types';
import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { restoreThreadsInstructions } from './restore-threads.instructions';
import {
  readRestoreThreadsArgs,
  restoreThreadsResultText,
} from './restore-threads.reader';
import { restoreThreadsSchema } from './restore-threads.schema';

/**
 * `restore_threads` — offered only on a command-center manager turn. `tools/call`
 * skips `isOffered`, so the command center refuses any other run from its row.
 */
export class RestoreThreadsTool extends BaseMcpTool {
  readonly name = HOST_RESTORE_THREADS_TOOL;

  constructor(
    private readonly managers: CommandCenterBroker,
    private readonly ops: CommandCenterOpsBroker,
  ) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canManage(runId, memberId);
  }

  protected instructions(): string {
    return restoreThreadsInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return restoreThreadsSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readRestoreThreadsArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.ops.restore(runId, read.query);
    return 'error' in answer
      ? this.text(answer.error, true)
      : this.text(restoreThreadsResultText(answer));
  }
}
