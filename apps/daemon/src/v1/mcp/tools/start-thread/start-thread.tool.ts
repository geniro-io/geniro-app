import { HOST_START_THREAD_TOOL } from '../../../agents/chat.types';
import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { startThreadInstructions } from './start-thread.instructions';
import {
  readStartThreadArgs,
  startThreadResultText,
} from './start-thread.reader';
import { startThreadSchema } from './start-thread.schema';

/**
 * `start_thread` — offered only to the command center's manager and a project's own chat. `tools/call`
 * skips `isOffered`, so the command center refuses any other run from its row.
 */
export class StartThreadTool extends BaseMcpTool {
  readonly name = HOST_START_THREAD_TOOL;

  constructor(
    private readonly managers: CommandCenterBroker,
    private readonly ops: CommandCenterOpsBroker,
  ) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canReachThreads(runId, memberId);
  }

  protected instructions({ runId, memberId }: McpListContext): string {
    return startThreadInstructions(this.managers.canManage(runId, memberId));
  }

  protected inputSchema({
    runId,
    memberId,
  }: McpListContext): Record<string, unknown> {
    return startThreadSchema(this.managers.canManage(runId, memberId));
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readStartThreadArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.ops.start(runId, read.query);
    return 'error' in answer
      ? this.text(answer.error, true)
      : this.answerTo(
          answer,
          startThreadResultText(answer),
          answer.status === 'refused',
        );
  }
}
