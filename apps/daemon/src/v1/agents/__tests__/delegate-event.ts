import { type AgentEvent } from '../adapters/adapter.types';

export const delegateEvent = (open: boolean): AgentEvent => ({
  type: 'subagent_info',
  id: 'call_spawn',
  label: null,
  kind: null,
  prompt: null,
  model: null,
  durationMs: null,
  tokens: null,
  toolUses: null,
  inputTokens: null,
  outputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  costUsd: null,
  stepsUnavailableReason: null,
  backgroundOpen: open,
  backgroundOutcome: open ? null : 'completed',
});
