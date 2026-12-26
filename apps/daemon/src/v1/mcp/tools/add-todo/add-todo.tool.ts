import { HOST_ADD_TODO_TOOL } from '../../../agents/chat.types';
import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { addTodoInstructions } from './add-todo.instructions';
import { addTodoResultText, readAddTodoArgs } from './add-todo.reader';
import { addTodoSchema } from './add-todo.schema';

/**
 * `add_todo` — offered only on a command-center manager turn. `tools/call`
 * skips `isOffered`, so the command center refuses any other run from its row.
 */
export class AddTodoTool extends BaseMcpTool {
  readonly name = HOST_ADD_TODO_TOOL;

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
    return addTodoInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return addTodoSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readAddTodoArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.ops.addTodo(runId, read.query);
    return 'error' in answer
      ? this.text(answer.error, true)
      : this.text(addTodoResultText(answer));
  }
}
