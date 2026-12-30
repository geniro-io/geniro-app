import { describe, expect, it } from 'vitest';

import { SuggestedRepliesConfigSchema } from './suggested-replies.types';

describe('SuggestedRepliesConfigSchema', () => {
  it('reads a chosen writer saved without run settings as its CLI’s own', () => {
    const chosen = { agent: 'claude', model: 'haiku', configDir: null };
    expect(
      SuggestedRepliesConfigSchema.parse({
        enabled: true,
        writer: 'chosen',
        chosen,
      }).chosen,
    ).toEqual({ ...chosen, effort: null, modelParameters: {} });
  });
});
