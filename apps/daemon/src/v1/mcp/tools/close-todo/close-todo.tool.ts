import { HOST_CLOSE_TODO_TOOL } from '../../../agents/chat.types';
import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { closeTodoInstructions } from './close-todo.instructions';
import {
  closeTodoRefused,
  closeTodoResultText,
  readCloseTodoArgs,
} from './close-todo.reader';
import { closeTodoSchema } from './close-todo.schema';

/**
 * `close_todo` — offered only on a command-center manager turn. `tools/call`
 * skips `isOffered`, so the command center refuses any other run from its row.
 */
export class CloseTodoTool extends BaseMcpTool {
  readonly name = HOST_CLOSE_TODO_TOOL;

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
    return closeTodoInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return closeTodoSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readCloseTodoArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.ops.closeTodo(runId, read.query);
    return 'error' in answer
      ? this.text(answer.error, true)
      : this.text(closeTodoResultText(answer), closeTodoRefused(answer));
  }
}
