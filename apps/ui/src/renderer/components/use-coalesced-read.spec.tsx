// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { useCoalescedRead } from './use-coalesced-read';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function renderHook(run: (live: () => boolean) => Promise<void>): {
  result: { current: () => void };
  unmount: () => void;
} {
  const result: { current: () => void } = { current: () => undefined };
  function Probe(): null {
    result.current = useCoalescedRead(run);
    return null;
  }
  const mounted = createRoot(document.createElement('div'));
  root = mounted;
  act(() => mounted.render(<Probe />));
  return {
    result,
    unmount: () => {
      act(() => mounted.unmount());
      root = null;
    },
  };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('useCoalescedRead', () => {
  it('runs one more read after the running one, however many calls came in', async () => {
    const pending: (() => void)[] = [];
    let runs = 0;
    const { result } = renderHook(async () => {
      runs += 1;
      const gate = deferred();
      pending.push(gate.resolve);
      await gate.promise;
    });

    act(() => {
      result.current();
      result.current();
      result.current();
      result.current();
    });
    expect(runs).toBe(1);

    await act(async () => {
      pending.shift()?.();
      await Promise.resolve();
    });
    expect(runs).toBe(2);

    await act(async () => {
      pending.shift()?.();
      await Promise.resolve();
    });
    expect(runs).toBe(2);
  });

  it('never lets an older answer land after a newer one', async () => {
    const applied: number[] = [];
    const gates: (() => void)[] = [];
    let call = 0;
    const { result } = renderHook(async () => {
      call += 1;
      const mine = call;
      const gate = deferred();
      gates.push(gate.resolve);
      await gate.promise;
      applied.push(mine);
    });

    act(() => {
      result.current();
      result.current();
    });
    await act(async () => {
      gates[0]?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      gates[1]?.();
      await Promise.resolve();
    });

    expect(applied).toEqual([1, 2]);
  });

  it('tells the read when the component is gone', async () => {
    const gate = deferred();
    let seen: (() => boolean) | null = null;
    const { result, unmount } = renderHook(async (live) => {
      seen = live;
      await gate.promise;
    });

    act(() => result.current());
    unmount();

    expect(seen).not.toBeNull();
    expect(seen!()).toBe(false);
    gate.resolve();
  });
});
