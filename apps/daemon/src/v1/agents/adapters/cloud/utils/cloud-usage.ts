import type { CloudSpent } from '../../../utils/cloud-state';
import type { AgentUsage } from '../../adapter.types';
import type { CloudRunUsage } from '../cloud-agents.client';

/** The vendor shows zeros for a run it did not count, so all of them mean "not measured". */
export function addCloudRun(
  spent: CloudSpent | null,
  usage: CloudRunUsage | null,
  durationMs: number | null,
): CloudSpent | null {
  if (usage === null || Object.values(usage).every((tokens) => tokens === 0)) {
    return spent;
  }
  return {
    inputTokens: (spent?.inputTokens ?? 0) + usage.inputTokens,
    outputTokens: (spent?.outputTokens ?? 0) + usage.outputTokens,
    cacheReadTokens: (spent?.cacheReadTokens ?? 0) + usage.cacheReadTokens,
    cacheWriteTokens: (spent?.cacheWriteTokens ?? 0) + usage.cacheWriteTokens,
    durationMs:
      (spent?.durationMs ?? null) === null && durationMs === null
        ? null
        : (spent?.durationMs ?? 0) + (durationMs ?? 0),
  };
}

export function cloudUsage(spent: CloudSpent | null): AgentUsage | null {
  return spent === null
    ? null
    : {
        inputTokens: spent.inputTokens,
        outputTokens: spent.outputTokens,
        cacheReadTokens: spent.cacheReadTokens,
        cacheCreationTokens: spent.cacheWriteTokens,
        thinkingTokens: null,
        contextTokens: null,
        contextWindowTokens: null,
        contextModel: null,
        costUsd: null,
        durationMs: spent.durationMs,
        apiMs: null,
        ttftMs: null,
        timeToRequestMs: null,
        numTurns: null,
      };
}
