import { describe, expect, it } from 'vitest';

import { withModelRefusalHint } from './codex-model-errors.utils';

const REFUSAL =
  "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.";

describe('withModelRefusalHint', () => {
  it('says where the model came from and what to pick when the chat named none', () => {
    const message = withModelRefusalHint(REFUSAL, 'modelNotFound', false);

    expect(message.startsWith(REFUSAL)).toBe(true);
    expect(message).toContain("codex's config.toml");
    expect(message).toContain("Pick a model in the chat's model menu");
  });

  it('leaves the message alone when the chat picked the model itself', () => {
    expect(withModelRefusalHint(REFUSAL, 'modelNotFound', true)).toBe(REFUSAL);
  });

  it('leaves any other failure alone', () => {
    expect(withModelRefusalHint('stream disconnected', null, false)).toBe(
      'stream disconnected',
    );
    expect(withModelRefusalHint(REFUSAL, 'usageLimitExceeded', false)).toBe(
      REFUSAL,
    );
  });
});
