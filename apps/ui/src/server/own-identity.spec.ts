import { describe, expect, it } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { OwnIdentity } from './own-identity';

const daemon = (token: string) => ({ token }) as DaemonHandle;

describe('OwnIdentity', () => {
  it('stops vouching for the data of a daemon that was replaced, until the new one has answered', async () => {
    let running: DaemonHandle | null = daemon('first');
    const answers = new Map([
      ['first', 'mine'],
      ['second', 'another'],
    ]);
    const own = new OwnIdentity(
      () => running,
      async ({ token }) => answers.get(token) ?? '',
    );
    await own.learn();
    expect(own.current()).toBe('mine');

    running = daemon('second');
    expect(own.current()).toBeNull();
    await own.learn();
    expect(own.current()).toBe('another');

    running = null;
    expect(own.current()).toBeNull();
  });

  it('does not take a late answer of the daemon before', async () => {
    let running = daemon('first');
    let answer = (_id: string): void => undefined;
    const own = new OwnIdentity(
      () => running,
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const late = own.learn();
    running = daemon('second');
    answer('mine');

    await expect(late).resolves.toBe(false);
    expect(own.current()).toBeNull();
  });
});
