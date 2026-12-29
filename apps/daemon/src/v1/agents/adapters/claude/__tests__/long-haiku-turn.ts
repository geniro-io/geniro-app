import type { ModelPrice, ModelPriceLookup } from '../../../utils/model-prices';

const HAIKU: ModelPrice = {
  input: 0.1,
  output: 0.5,
  cacheRead: 0.01,
  cacheWrite: 0.125,
  tiers: [
    {
      input: 0.5,
      output: 2.5,
      cacheRead: 0.05,
      cacheWrite: 0.625,
      aboveContextTokens: 100_000,
    },
  ],
  contextTokens: 1_000_000,
};

export const LONG_HAIKU_COST_USD = 0.17405337;

export const longHaikuPrices: ModelPriceLookup = {
  priceOf: (provider, model) =>
    provider === 'anthropic' && model === 'claude-haiku-5-5' ? HAIKU : null,
};

export function longHaikuBill(totalCostUsd = LONG_HAIKU_COST_USD) {
  return {
    total_cost_usd: totalCostUsd,
    usage: {
      input_tokens: 20,
      output_tokens: 1_532,
      cache_read_input_tokens: 1_185_765,
      cache_creation_input_tokens: 155_350,
    },
    modelUsage: {
      'claude-haiku-5-5': {
        inputTokens: 20,
        outputTokens: 1_532,
        cacheReadInputTokens: 1_185_765,
        cacheCreationInputTokens: 155_350,
        costUSD: totalCostUsd,
        contextWindow: 1_000_000,
      },
    },
  };
}
