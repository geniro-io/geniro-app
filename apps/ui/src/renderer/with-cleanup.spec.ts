import { describe, expect, it } from 'vitest';

import { withCleanup } from './with-cleanup';

describe('withCleanup', () => {
  it('answers what the work answered, once the cleanup is over', async () => {
    const order: string[] = [];
    const answer = await withCleanup(
      async () => {
        order.push('work');
        return 7;
      },
      async () => {
        await Promise.resolve();
        order.push('cleanup');
      },
    );
    order.push('after');

    expect(answer).toBe(7);
    expect(order).toEqual(['work', 'cleanup', 'after']);
  });

  it('cleans up after work that throws, and passes the failure on', async () => {
    let cleaned = 0;
    const failure = new Error('refused');

    await expect(
      withCleanup(
        () => Promise.reject(failure),
        () => {
          cleaned += 1;
        },
      ),
    ).rejects.toBe(failure);
    expect(cleaned).toBe(1);
  });
});
