import type { AgentPlainAnswer, AgentUsage } from '../adapters/adapter.types';

/** What one Claude title cost on 2.1.354. */
export const PLAIN_USAGE: AgentUsage = {
  inputTokens: 890,
  outputTokens: 17,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  thinkingTokens: 0,
  contextTokens: 907,
  contextWindowTokens: 200_000,
  contextModel: 'claude-haiku-5-5',
  costUsd: 0.0002,
  durationMs: null,
  apiMs: null,
  ttftMs: null,
  timeToRequestMs: null,
  numTurns: null,
};

export function plainAnswer(
  text: string | null,
  usage: AgentUsage | null = null,
): AgentPlainAnswer {
  return text === null
    ? { text, usage, failure: 'refused' }
    : { text, usage, failure: null };
}
