// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { useTimeouts } from './use-timeouts';

const mount = mountRoots();

function Probe({
  onSchedule,
}: {
  onSchedule: (schedule: ReturnType<typeof useTimeouts>) => void;
}): null {
  onSchedule(useTimeouts());
  return null;
}

describe('useTimeouts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs a callback once its delay is over, and keeps no timer after it', () => {
    let schedule: ReturnType<typeof useTimeouts> | null = null;
    const { root } = mount();
    act(() => {
      root.render(<Probe onSchedule={(next) => (schedule = next)} />);
    });
    const fired = vi.fn();
    schedule!(fired, 500);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(500);

    expect(fired).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears every pending timer when the component unmounts', () => {
    let schedule: ReturnType<typeof useTimeouts> | null = null;
    const { root } = mount();
    act(() => {
      root.render(<Probe onSchedule={(next) => (schedule = next)} />);
    });
    const fired = vi.fn();
    schedule!(fired, 500);
    schedule!(fired, 5000);

    act(() => {
      root.unmount();
    });

    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(fired).not.toHaveBeenCalled();
  });
});
