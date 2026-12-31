import { asNumber, asRecord, asString } from '../../../utils/json-util';
import type { ModelPrice } from '../../../utils/model-prices';
import type {
  AgentPlainAnswer,
  AgentPlainFailure,
  AgentUsage,
} from '../../adapter.types';
import { CODEX_RECONNECTING } from '../codex.const';
import type { CodexTokenBreakdown } from '../codex.types';
import { baselineOf, turnUsageOf } from './codex-usage.utils';

/**
 * What `codex exec --json` said last, and the tokens it counted for the turn.
 * `output` may be cut short, or hold what the CLI wrote to stderr too.
 */
export function readCodexExecAnswer(
  output: string,
  model: string,
  price: ModelPrice | null,
  failureFrom: (message: string) => AgentPlainFailure,
): AgentPlainAnswer {
  let text: string | null = null;
  let usage: AgentUsage | null = null;
  let failure: AgentPlainFailure = 'refused';
  let said = '';
  for (const line of output.split('\n')) {
    const event = eventOf(line);
    if (event?.type === 'item.completed') {
      const item = asRecord(event.item);
      if (item?.type === 'agent_message') {
        text = asString(item.text)?.trim() || null;
      }
    } else if (event?.type === 'turn.completed') {
      usage = execUsage(event.usage, model, price);
    } else if (event?.type === 'error') {
      said = asString(event.message) ?? '';
      failure = said.startsWith(CODEX_RECONNECTING)
        ? 'unreachable'
        : failureFrom(said);
    }
  }
  return text === null
    ? { text, usage, failure, ...(failure === 'limited' ? { said } : {}) }
    : { text, usage, failure: null };
}

function eventOf(line: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(line));
  } catch {
    return null;
  }
}

function execUsage(
  value: unknown,
  model: string,
  price: ModelPrice | null,
): AgentUsage | null {
  const counted = asRecord(value);
  const inputTokens = asNumber(counted?.input_tokens);
  const outputTokens = asNumber(counted?.output_tokens);
  if (inputTokens === null || outputTokens === null) {
    return null;
  }
  const spent: CodexTokenBreakdown = {
    totalTokens: inputTokens + outputTokens,
    inputTokens,
    cachedInputTokens: asNumber(counted?.cached_input_tokens) ?? 0,
    cacheWriteInputTokens: asNumber(counted?.cache_write_input_tokens) ?? 0,
    outputTokens,
    reasoningOutputTokens: asNumber(counted?.reasoning_output_tokens) ?? 0,
  };
  const latest = { total: spent, last: spent, modelContextWindow: null };
  return turnUsageOf({
    latest,
    baseline: baselineOf(latest),
    model,
    durationMs: null,
    price,
  });
}
