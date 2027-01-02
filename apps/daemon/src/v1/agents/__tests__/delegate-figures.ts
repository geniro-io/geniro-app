import { type DelegateFigures } from '../adapters/adapter.types';

export const delegateFigures = (
  overrides: Partial<DelegateFigures> = {},
): DelegateFigures => ({
  requests: 4,
  inputTokens: 2_000,
  outputTokens: 800,
  cacheReadTokens: 30_000,
  cacheCreationTokens: 1_000,
  contextTokens: 31_000,
  model: 'claude-haiku-5-5',
  costUsd: 0.02,
  estimatedCostUsd: 0.019,
  ...overrides,
});
