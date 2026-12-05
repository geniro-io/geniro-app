// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import {
  type MessageQueueHandlers,
  useMessageQueue,
} from './use-message-queue';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function mount(): { current: ReturnType<typeof useMessageQueue> } {
  const result = {
    current: null as unknown as ReturnType<typeof useMessageQueue>,
  };
  const Harness = (): null => {
    result.current = useMessageQueue({ persist: false });
    return null;
  };
  root = createRoot(document.createElement('div'));
  act(() => root!.render(createElement(Harness)));
  return result;
}

describe('useMessageQueue enqueue', () => {
  it('returns the id of the entry it queued', () => {
    const queue = mount();
    let first = '';
    let second = '';
    act(() => {
      first = queue.current.enqueue('run-1', { text: 'one', images: [] });
      second = queue.current.enqueue('run-1', { text: 'two', images: [] });
    });

    expect(first).not.toBe('');
    expect(second).not.toBe(first);
    expect(queue.current.queues['run-1']?.map((entry) => entry.id)).toEqual([
      first,
      second,
    ]);
    expect(queue.current.queues['run-1']?.[1]?.text).toBe('two');
  });
});

function busy(reason: string): Error {
  return new Error(
    `daemon POST /v1/chats/run-1/messages failed (409): ${JSON.stringify({ code: 'RUN_BUSY', message: reason })}`,
  );
}

describe('useMessageQueue steer', () => {
  it('keeps each refused row refused when another row is refused after it', async () => {
    const queue = mount();
    const refusals = ['first refusal', 'second refusal'];
    const handlers: MessageQueueHandlers = {
      activeRunId: () => 'run-1',
      send: () => Promise.reject(busy(refusals.shift()!)),
      isWorking: () => true,
      onHeldForAnswer: () => {},
      onFailed: () => {},
    };
    queue.current.handlersRef.current = handlers;
    let first = '';
    let second = '';
    act(() => {
      first = queue.current.enqueue('run-1', { text: 'one', images: [] });
      second = queue.current.enqueue('run-1', { text: 'two', images: [] });
    });

    await act(() => queue.current.steer(first));
    await act(() => queue.current.steer(second));

    expect(queue.current.steerOutcomes.get(first)).toEqual({
      state: 'held',
      reason: 'first refusal',
    });
    expect(queue.current.steerOutcomes.get(second)).toEqual({
      state: 'held',
      reason: 'second refusal',
    });
  });

  it('retires the refusals of a settled turn when the queue drains', async () => {
    const queue = mount();
    let refuse = true;
    const handlers: MessageQueueHandlers = {
      activeRunId: () => 'run-1',
      send: () => (refuse ? Promise.reject(busy('busy')) : Promise.resolve()),
      isWorking: () => true,
      onHeldForAnswer: () => {},
      onFailed: () => {},
    };
    queue.current.handlersRef.current = handlers;
    let first = '';
    let second = '';
    act(() => {
      first = queue.current.enqueue('run-1', { text: 'one', images: [] });
      second = queue.current.enqueue('run-1', { text: 'two', images: [] });
    });
    await act(() => queue.current.steer(second));
    expect(queue.current.steerOutcomes.get(second)?.state).toBe('held');

    refuse = false;
    await act(() => queue.current.drain('run-1'));

    expect(queue.current.steerOutcomes.has(second)).toBe(false);
    expect(queue.current.queues['run-1']?.map((entry) => entry.id)).toEqual([
      second,
    ]);
    expect(first).not.toBe('');
  });
});
