import { HOST_CLOSE_TODO_TOOL } from '../../../agents/chat.types';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { closeTodoInstructions } from './close-todo.instructions';
import {
  closeTodoRefused,
  closeTodoResultText,
  readCloseTodoArgs,
} from './close-todo.reader';
import { closeTodoSchema } from './close-todo.schema';

export class CloseTodoTool extends CommandCenterMcpTool {
  readonly name = HOST_CLOSE_TODO_TOOL;

  protected instructions(): string {
    return closeTodoInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return closeTodoSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readCloseTodoArgs(args),
      (input) => this.ops.closeTodo(runId, input),
      (answer) =>
        this.text(closeTodoResultText(answer), closeTodoRefused(answer)),
    );
  }
}
