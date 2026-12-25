import type { AgentEvent } from '../adapters/adapter.types';

const ANSWERING_EVENTS: ReadonlySet<AgentEvent['type']> = new Set([
  'text',
  'text_delta',
  'reasoning',
  'reasoning_delta',
  'thinking_progress',
  'tool_compose',
  'tool_call',
  'turn_complete',
]);

/** Whether an event of a turn shows its agent read the prompt. A session opening does not. */
export function showsPromptTaken(event: AgentEvent): boolean {
  return (
    event.parentToolUseId === undefined && ANSWERING_EVENTS.has(event.type)
  );
}
