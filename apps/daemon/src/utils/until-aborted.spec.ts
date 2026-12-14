import { describe, expect, it } from 'vitest';

import { untilAborted, WaitAbortedError } from './until-aborted';

describe('untilAborted', () => {
  it('hands on what the work resolves or rejects with', async () => {
    const { signal } = new AbortController();
    await expect(
      untilAborted(Promise.resolve(7), signal, 'stopped'),
    ).resolves.toBe(7);
    await expect(
      untilAborted(Promise.reject(new Error('broken')), signal, 'stopped'),
    ).rejects.toThrow('broken');
  });

  it('stops waiting as soon as the signal aborts, whatever the work does later', async () => {
    const stop = new AbortController();
    let fail = (_err: Error): void => {};
    const work = new Promise<never>((_resolve, reject) => {
      fail = reject;
    });
    const waiting = untilAborted(work, stop.signal, 'stopped early');
    stop.abort();
    await expect(waiting).rejects.toThrow(
      new WaitAbortedError('stopped early'),
    );
    fail(new Error('too late to matter'));
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  });

  it('refuses at once when the signal had already aborted', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(
      untilAborted(new Promise<never>(() => {}), stop.signal, 'stopped'),
    ).rejects.toBeInstanceOf(WaitAbortedError);
  });
});
