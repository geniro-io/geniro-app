import type { AgentUsage } from '../../adapter.types';
import type { CloudRunUsage } from '../cloud-agents.client';

/** The vendor shows zeros for a run it did not count, so all of them mean "not measured". */
export function cloudUsage(
  usage: CloudRunUsage | null,
  durationMs: number | null,
): AgentUsage | null {
  if (usage === null || Object.values(usage).every((tokens) => tokens === 0)) {
    return null;
  }
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheCreationTokens: usage.cacheWriteTokens,
    thinkingTokens: null,
    contextTokens: null,
    contextWindowTokens: null,
    contextModel: null,
    costUsd: null,
    durationMs,
    apiMs: null,
    ttftMs: null,
    timeToRequestMs: null,
    numTurns: null,
  };
}
