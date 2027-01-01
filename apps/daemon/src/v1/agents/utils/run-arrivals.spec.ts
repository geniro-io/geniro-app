import { describe, expect, it } from 'vitest';

import { yieldToEventLoop } from './event-loop-slices';
import {
  arriving,
  handOver,
  messagesArrived,
  waitingItsTurn,
} from './run-arrivals';

function held(): { wait: Promise<void>; release: () => void } {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe('messagesArrived', () => {
  it('waits for a message its call refused until the sender has sent it elsewhere', async () => {
    const order: string[] = [];
    const reading = held();
    const sending = arriving('run-1', async () => {
      await handOver('run-1', () =>
        Promise.reject(new Error('the call has ended')),
      ).catch(() => undefined);
      await reading.wait;
      await handOver('run-1', async () => {
        order.push('message');
      });
    });
    const stopping = Promise.resolve(messagesArrived('run-1')).then(() =>
      order.push('stop'),
    );
    await yieldToEventLoop();
    await yieldToEventLoop();
    reading.release();
    await Promise.all([sending, stopping]);

    expect(order).toEqual(['message', 'stop']);
  });

  it('does not wait for a turn that is slow to start, nor for a message queued behind it', async () => {
    const starting = held();
    const first = arriving('run-1', () =>
      handOver('run-1', () => starting.wait),
    );
    const second = arriving('run-1', async () => {
      waitingItsTurn('run-1');
      await first;
    });

    await messagesArrived('run-1');
    expect(messagesArrived('run-1')).toBeUndefined();

    starting.release();
    await Promise.all([first, second]);
  });

  it('waits only for messages of its own run', async () => {
    const reading = held();
    const sending = arriving('run-1', () => reading.wait);

    expect(messagesArrived('run-2')).toBeUndefined();

    reading.release();
    await sending;
    expect(messagesArrived('run-1')).toBeUndefined();
  });
});
