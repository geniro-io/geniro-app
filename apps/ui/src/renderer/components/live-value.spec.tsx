// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createLiveValue,
  type LiveValue,
  useSettledLiveValue,
} from './live-value';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let renders = 0;
let seen = '';

function Reader({ store }: { store: LiveValue<string> }): null {
  renders += 1;
  seen = useSettledLiveValue(store, 300);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  renders = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('useSettledLiveValue', () => {
  it('redraws its reader once the typing pauses, not once per key', () => {
    const store = createLiveValue('');
    act(() => root.render(<Reader store={store} />));
    const before = renders;

    act(() => {
      store.set('a');
      store.set('ab');
      store.set('abc');
      vi.advanceTimersByTime(299);
    });
    expect(seen).toBe('');
    expect(renders).toBe(before);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(seen).toBe('abc');
    expect(renders).toBe(before + 1);
  });

  it('settles an emptied text at once', () => {
    const store = createLiveValue('abc');
    act(() => root.render(<Reader store={store} />));
    expect(seen).toBe('abc');

    act(() => {
      store.set('');
    });

    expect(seen).toBe('');
  });
});
