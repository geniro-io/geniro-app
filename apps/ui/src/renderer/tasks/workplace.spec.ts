import { describe, expect, it } from 'vitest';

import { cardWorkplace, threadWorkplace } from './workplace';

describe('cardWorkplace', () => {
  const fresh = { createWorktree: null, workplace: null, runAttached: false };

  it('says where the last run worked, whatever the option says now', () => {
    expect(
      cardWorkplace(
        { ...fresh, workplace: 'worktree' },
        { createWorktree: false },
      ),
    ).toBe('worktree');
    expect(
      cardWorkplace(
        { ...fresh, workplace: 'checkout' },
        { createWorktree: true },
      ),
    ).toBe('checkout');
  });

  it('warns on a card not run yet that it will get no worktree, by its own answer or its project’s', () => {
    expect(cardWorkplace(fresh, { createWorktree: false })).toBe('checkout');
    expect(
      cardWorkplace(
        { ...fresh, createWorktree: false },
        { createWorktree: true },
      ),
    ).toBe('checkout');
    expect(cardWorkplace(fresh, { createWorktree: true })).toBeNull();
    expect(
      cardWorkplace(
        { ...fresh, createWorktree: true },
        { createWorktree: false },
      ),
    ).toBe('worktree');
  });

  it('says nothing of a card in its attached thread’s folder', () => {
    expect(
      cardWorkplace({ ...fresh, runAttached: true }, { createWorktree: false }),
    ).toBeNull();
  });
});

describe('threadWorkplace', () => {
  it.each<[string | null, string | null, 'worktree' | 'checkout' | null]>([
    ['t1', '/data/worktrees/t1', 'worktree'],
    ['t1', '/Users/dev/acme', 'checkout'],
    [null, '/Users/dev/acme', null],
    ['t1', null, null],
  ])('reads card %s in %s as %s', (taskId, cwd, expected) => {
    expect(threadWorkplace({ taskId, cwd })).toBe(expected);
  });
});
