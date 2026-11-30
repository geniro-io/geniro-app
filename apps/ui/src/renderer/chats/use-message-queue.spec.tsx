// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { useMessageQueue } from './use-message-queue';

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
