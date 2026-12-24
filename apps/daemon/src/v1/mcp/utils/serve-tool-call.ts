import type { CallToolResult } from '@modelcontextprotocol/server';

import type { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { McpCallContext, McpTool, McpToolResult } from '../mcp.types';
import type {
  ServedToolCall,
  ToolFailureFlagsService,
} from '../services/tool-failure-flags.service';

/** What serving one call records beside answering it. */
export interface ToolCallRecorders {
  toolFailures: Pick<ToolFailureFlagsService, 'threw' | 'answered'>;
  bus: Pick<AgentEventBus, 'publishUsageSignal'>;
}

/** A refusal is an error answer geniro served without a failure of its own. */
function answerOutcome(result: McpToolResult): 'ok' | 'refused' | 'failed' {
  if (result.failure !== undefined) {
    return 'failed';
  }
  return result.isError === true ? 'refused' : 'ok';
}

/** A tool's answer as the MCP wire carries it: its pictures become `image` parts after the text. */
export function wireResult({
  failure: _failure,
  answerFollows: _answerFollows,
  endedByStop: _endedByStop,
  failedInCall: _failedInCall,
  noteThenJson: _noteThenJson,
  expected: _expected,
  ...result
}: McpToolResult): CallToolResult {
  if (result.images === undefined) {
    return result;
  }
  const { images, ...answer } = result;
  return {
    ...answer,
    content: [
      ...answer.content,
      ...images.map((image) => ({ type: 'image' as const, ...image })),
    ],
  };
}

/**
 * Serve one call of one tool and record it: the failure flags and the usage
 * signal. The ONE pipeline a call goes through, whether the CLI sent it
 * (`McpServerService`) or a code-mode script made it (`CodeModeService`), so
 * the two can never count or flag a call differently.
 */
export async function serveToolCall(
  recorders: ToolCallRecorders,
  tool: McpTool,
  args: Record<string, unknown>,
  context: McpCallContext,
  served: ServedToolCall,
): Promise<McpToolResult> {
  let result: McpToolResult;
  try {
    result = await tool.call(served.tool, args, context);
  } catch (err) {
    recorders.toolFailures.threw(served, err);
    throw err;
  }
  recorders.toolFailures.answered(served, result);
  recorders.bus.publishUsageSignal({
    kind: 'geniro_tool_answered',
    runId: context.runId,
    memberId: context.memberId,
    tool: served.tool,
    outcome: answerOutcome(result),
  });
  return result;
}
