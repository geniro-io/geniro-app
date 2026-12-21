/**
 * The share of a CLI's own tool-call deadline (`AdapterConfig.mcp.
 * toolCallDeadlineMs`) that geniro's side may spend before it answers with
 * what it has: an answer that lands after the client gave up reaches nobody,
 * and the model is handed the CLI's own timeout error instead.
 *
 * 0.8 of claude's 300 s is the 240 s `MAX_AWAIT_TIMEOUT_MS` already measured
 * safe; of cursor's 60 s, 48 s.
 */
export const TOOL_CALL_HAND_BACK_FRACTION = 0.8;

/** How long one tool call may run before it must answer, for a CLI that holds it open `toolCallDeadlineMs`. */
export function toolCallHandBackMs(toolCallDeadlineMs: number): number {
  return Math.floor(toolCallDeadlineMs * TOOL_CALL_HAND_BACK_FRACTION);
}
