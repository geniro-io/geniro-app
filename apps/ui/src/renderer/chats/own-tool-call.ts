import { formatClockTime } from './relative-time';
import { recordOf, resultTextOf, toolCallArgsOf } from './tool-result-text';
import type { ToolPair } from './transcript-groups';
import { payloadString } from './transcript-payload';

/** One call of a geniro tool that draws a row of its own. */
export interface OwnToolCall<Tool> {
  tool: Tool;
  args: Record<string, unknown>;
  /** What the call answered, null while it runs or when it carried no text. */
  text: string | null;
  failed: boolean;
  at: string;
}

/** The call as its row reads it; null when `toolOf` does not claim it or its arguments cannot be read. */
export function ownToolCallOf<Tool>(
  pair: ToolPair,
  toolOf: (name: string, runId: string) => Tool | null,
): OwnToolCall<Tool> | null {
  const tool = toolOf(
    payloadString(pair.call.payload, 'name') ?? '',
    pair.call.runId,
  );
  const args = toolCallArgsOf(pair.call.payload);
  if (tool === null || args === null) {
    return null;
  }
  const result = recordOf(pair.result?.payload);
  return {
    tool,
    args,
    text: resultTextOf(result?.result),
    failed: result?.isError === true,
    at: formatClockTime(pair.call.createdAt),
  };
}
