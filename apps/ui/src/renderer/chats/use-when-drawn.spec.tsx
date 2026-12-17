// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { useWhenDrawn } from './use-when-drawn';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function mount(): {
  show: (drawn: string | null, active: string | null) => void;
  wait: (runId: string) => { done: boolean };
} {
  const activeRef: { current: string | null } = { current: null };
  let whenDrawn: (runId: string) => Promise<void> = () => Promise.resolve();
  const Harness = (props: {
    drawn: string | null;
    active: string | null;
  }): null => {
    whenDrawn = useWhenDrawn(props.drawn, props.active, activeRef);
    return null;
  };
  root = openRoot(document.createElement('div')).root;
  return {
    show: (drawn, active) => {
      activeRef.current = active;
      act(() => root!.render(<Harness drawn={drawn} active={active} />));
    },
    wait: (runId) => {
      const state = { done: false };
      void whenDrawn(runId).then(() => {
        state.done = true;
      });
      return state;
    },
  };
}

const settle = (): Promise<void> => act(async () => undefined);

describe('useWhenDrawn', () => {
  it('waits for the open thread to draw, and not at all once it has', async () => {
    const harness = mount();
    harness.show(null, 'a');
    const waiting = harness.wait('a');
    await settle();
    expect(waiting.done).toBe(false);

    harness.show('a', 'a');
    await settle();
    expect(waiting.done).toBe(true);
    const drawn = harness.wait('a');
    await settle();
    expect(drawn.done).toBe(true);
  });

  it('lets go when the reader opens another thread, which keeps its own wait', async () => {
    const harness = mount();
    harness.show(null, 'a');
    const left = harness.wait('a');
    harness.show(null, 'b');
    const opening = harness.wait('b');
    await settle();
    expect(left.done).toBe(true);
    expect(opening.done).toBe(false);
  });

  it('never waits for a thread that is not on screen', async () => {
    const harness = mount();
    harness.show(null, 'a');
    const elsewhere = harness.wait('b');
    await settle();
    expect(elsewhere.done).toBe(true);
  });

  it('lets go when the screen closes', async () => {
    const harness = mount();
    harness.show(null, 'a');
    const waiting = harness.wait('a');
    act(() => root!.unmount());
    root = null;
    await settle();
    expect(waiting.done).toBe(true);
  });
});
