import { HOST_ADD_TODO_TOOL } from '../../../agents/chat.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { addTodoInstructions } from './add-todo.instructions';
import { addTodoResultText, readAddTodoArgs } from './add-todo.reader';
import { addTodoSchema } from './add-todo.schema';

export class AddTodoTool extends CommandCenterMcpTool {
  readonly name = HOST_ADD_TODO_TOOL;

  protected instructions(): string {
    return addTodoInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return addTodoSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readAddTodoArgs(args),
      (input) => this.ops.addTodo(runId, input),
      (answer) => this.text(addTodoResultText(answer)),
    );
  }
}
