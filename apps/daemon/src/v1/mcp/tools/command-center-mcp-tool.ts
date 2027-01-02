import type { CommandCenterBroker } from '../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../agents/services/command-center-ops.broker';
import type { McpListContext, McpToolResult, ToolArgs } from '../mcp.types';
import { BaseMcpTool } from './base-mcp-tool';

/**
 * The base for the command center's tools, offered only on a manager turn
 * unless a tool widens it. `tools/call` skips `isOffered`, so the command
 * center refuses any other run from its row.
 */
export abstract class CommandCenterMcpTool extends BaseMcpTool {
  constructor(
    protected readonly managers: CommandCenterBroker,
    protected readonly ops: CommandCenterOpsBroker,
  ) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canManage(runId, memberId);
  }

  protected async ask<TInput, TAnswer extends object>(
    read: ToolArgs<TInput>,
    send: (input: TInput) => Promise<TAnswer | { error: string }>,
    answered: (answer: TAnswer) => McpToolResult,
  ): Promise<McpToolResult> {
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await send(read.query);
    return isError(answer) ? this.text(answer.error, true) : answered(answer);
  }
}

function isError(answer: object): answer is { error: string } {
  return 'error' in answer;
}
