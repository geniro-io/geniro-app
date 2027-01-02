import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OwnGitIdentity } from './own-git-identity';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('OwnGitIdentity', () => {
  it('reads nothing with no machine, and passes on a name set later', async () => {
    let machines = 0;
    let set: { name: string; email: string } | null = null;
    const read = vi.fn(async () => set);
    const found = vi.fn();
    const own = new OwnGitIdentity(() => machines > 0, found, read);
    own.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(read).not.toHaveBeenCalled();

    machines = 1;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(found).not.toHaveBeenCalled();
    set = { name: 'Ada', email: 'ada@example.com' };
    await vi.advanceTimersByTimeAsync(60_000);
    expect(found).toHaveBeenCalledOnce();
    expect(own.current()).toEqual(set);
    own.stop();
  });
});
