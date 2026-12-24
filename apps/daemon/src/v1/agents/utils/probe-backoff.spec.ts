import { describe, expect, it, vi } from 'vitest';

import { ProbeBackoff } from './probe-backoff';

describe('ProbeBackoff', () => {
  it('keeps the wait a new ask earned when an ask from before a reset answers late', async () => {
    const backoff = new ProbeBackoff();
    let answerLate!: (listed: string[]) => void;
    const overtaken = backoff.list(
      null,
      '1.0.0',
      () =>
        new Promise<string[]>((resolve) => {
          answerLate = resolve;
        }),
    );
    backoff.clear();
    await backoff.list(null, '1.0.0', async () => []);
    answerLate(['gpt']);
    await overtaken;

    const probe = vi.fn(async () => ['gpt']);
    await backoff.list(null, '1.0.0', probe);

    expect(probe).not.toHaveBeenCalled();
  });
});
