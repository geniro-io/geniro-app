import {
  asArray,
  asNumber,
  asRecord,
  asString,
} from '../../../utils/json-util';
import type { AgentEvent, AgentUsage } from '../../adapter.types';
import type { CodexItem } from '../codex.types';
import { itemCompletedEvents, itemStartedEvents } from './codex-items.utils';

/** One line of `codex exec --json`, as far as a turn needs it. */
export type CodexCloudLine =
  | { type: 'thread'; threadId: string }
  | { type: 'events'; events: AgentEvent[] }
  | { type: 'completed'; usage: AgentUsage | null }
  | { type: 'failed'; message: string }
  /** Said beside the turn, which goes on or ends by a line of its own. */
  | { type: 'trouble'; message: string };

/**
 * Reads `codex exec --json` (rust-v0.177.4, `exec_events.rs`) as the rows a
 * local codex turn makes. Null for a line this build does not know.
 */
export function readCodexCloudLine(
  value: unknown,
  /** codex counts items from zero in every process. */
  turnId: string,
  /** The calls this turn has a row for: codex reports some only once they are over. */
  opened: Set<string>,
): CodexCloudLine | null {
  const line = asRecord(value);
  switch (line?.type) {
    case 'thread.started': {
      const threadId = asString(line.thread_id);
      return threadId === null ? null : { type: 'thread', threadId };
    }
    case 'turn.started':
      return { type: 'events', events: [] };
    case 'item.started':
    case 'item.updated':
    case 'item.completed': {
      const item = itemOf(line.item, turnId);
      return item === null
        ? null
        : { type: 'events', events: eventsOf(line.type, item, opened) };
    }
    case 'turn.completed':
      return { type: 'completed', usage: usageOf(line.usage) };
    case 'turn.failed':
      return {
        type: 'failed',
        message: asString(asRecord(line.error)?.message) ?? 'The turn failed',
      };
    case 'error':
      return { type: 'trouble', message: asString(line.message) ?? '' };
    default:
      return null;
  }
}

/** The names `codex app-server` gives the same items. */
const ITEM_TYPES: Record<string, string> = {
  agent_message: 'agentMessage',
  reasoning: 'reasoning',
  command_execution: 'commandExecution',
  file_change: 'fileChange',
  mcp_tool_call: 'mcpToolCall',
  collab_tool_call: 'collabAgentToolCall',
  web_search: 'webSearch',
  todo_list: 'todoList',
  error: 'error',
};

function itemOf(value: unknown, turnId: string): CodexItem | null {
  const item = asRecord(value);
  const type = ITEM_TYPES[asString(item?.type) ?? ''];
  const id = asString(item?.id);
  if (item === null || type === undefined || id === null) {
    return null;
  }
  return {
    type,
    id: `${turnId}-${id}`,
    record: {
      ...item,
      aggregatedOutput: item.aggregated_output,
      exitCode: item.exit_code,
      summary: [item.text],
      receiverThreadIds: item.receiver_thread_ids,
      agentsStates: item.agents_states,
      changes: asArray(item.changes).map((change) => {
        const { path, kind } = asRecord(change) ?? {};
        return { path, kind: { type: kind } };
      }),
    },
  };
}

function eventsOf(
  phase: string,
  item: CodexItem,
  opened: Set<string>,
): AgentEvent[] {
  if (item.type === 'todoList') {
    return [
      {
        type: 'task_list',
        mode: 'snapshot',
        toolCallId: null,
        tasks: asArray(item.record.items).map((value, index) => {
          const task = asRecord(value);
          return {
            id: String(index + 1),
            title: asString(task?.text),
            status: task?.completed === true ? 'completed' : 'pending',
            activeForm: null,
          };
        }),
      },
    ];
  }
  if (item.type === 'error') {
    return phase === 'item.completed'
      ? [
          {
            type: 'notice',
            message: asString(item.record.message) ?? 'Codex reported an error',
            severity: 'warning',
          },
        ]
      : [];
  }
  if (phase === 'item.updated') {
    return [];
  }
  const started = opened.has(item.id) ? [] : itemStartedEvents(item);
  opened.add(item.id);
  return phase === 'item.started'
    ? started
    : [...started, ...itemCompletedEvents(item)];
}

/** No price: a cloud turn is paid from the ChatGPT plan. */
function usageOf(value: unknown): AgentUsage | null {
  const counted = asRecord(value);
  const input = asNumber(counted?.input_tokens) ?? 0;
  const output = asNumber(counted?.output_tokens) ?? 0;
  if (input === 0 && output === 0) {
    return null;
  }
  const cached = asNumber(counted?.cached_input_tokens) ?? 0;
  const written = asNumber(counted?.cache_write_input_tokens) ?? 0;
  return {
    inputTokens: Math.max(0, input - cached - written),
    outputTokens: output,
    cacheReadTokens: cached,
    cacheCreationTokens: written,
    thinkingTokens: asNumber(counted?.reasoning_output_tokens),
    contextTokens: null,
    contextWindowTokens: null,
    contextModel: null,
    costUsd: null,
    durationMs: null,
    apiMs: null,
    ttftMs: null,
    timeToRequestMs: null,
    numTurns: null,
  };
}
