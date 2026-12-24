import { HOST_BROWSER_WAIT_FOR_TOOL } from '../../../agents/chat.types';
import type { BrowserOp } from '../../../browser/browser.types';
import type { McpCallContext, McpToolResult, ToolArgs } from '../../mcp.types';
import { BrowserTool } from '../browser-shared/browser-tool';
import { browserWaitForInstructions } from './browser-wait-for.instructions';
import { readBrowserWaitFor } from './browser-wait-for.reader';
import { browserWaitForSchema } from './browser-wait-for.schema';

/** `browser_wait_for` */
export class BrowserWaitForTool extends BrowserTool {
  readonly name = HOST_BROWSER_WAIT_FOR_TOOL;

  protected override readonly readsPage = true;

  protected instructions(): string {
    return browserWaitForInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return browserWaitForSchema();
  }

  protected readOp(args: Record<string, unknown>): ToolArgs<BrowserOp> {
    return readBrowserWaitFor(args);
  }

  /**
   * A call the CLI makes itself is answered inside that CLI's own deadline; one
   * a script makes outlives it, its answer reaching the agent as a message.
   */
  protected override async drive(
    op: BrowserOp,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const ceiling =
      context.scriptCallId === undefined
        ? this.broker.callCeilingMs(context.runId, context.memberId)
        : null;
    if (op.kind !== 'waitFor' || ceiling === null || op.timeoutMs <= ceiling) {
      return super.drive(op, context);
    }
    const result = await super.drive({ ...op, timeoutMs: ceiling }, context);
    if (result.isError) {
      return result;
    }
    const note = `The wait was limited to ${ceiling / 1000} s, because this agent's CLI gives up on a tool call soon after. Call again to keep waiting.`;
    return {
      ...result,
      content: result.content.map((part) => ({
        ...part,
        text: `${part.text}\n${note}`,
      })),
    };
  }
}
