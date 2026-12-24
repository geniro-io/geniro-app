// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { type TrackedSave, useTrackedSave } from './use-tracked-save';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

function mountTracker(onResolved?: (message: string) => void): TrackedSave {
  let tracked: TrackedSave | null = null;
  function Harness(): null {
    tracked = useTrackedSave({ onResolved });
    return null;
  }
  const { root } = openRoot();
  act(() => root.render(<Harness />));
  return tracked!;
}

describe('useTrackedSave · writes of different keys', () => {
  it('keeps each refusal until its own keys are written again', () => {
    const tracked = mountTracker();
    const name = vi.fn();
    const rest = vi.fn();

    tracked.begin(['name'], name).refused('disk full');
    tracked.begin(['lessons'], rest).landed();

    expect(tracked.facts.get().kind).toBe('error');
    tracked.facts.get().retry!();
    expect(name).toHaveBeenCalledOnce();
    expect(rest).not.toHaveBeenCalled();
  });

  it('drops a refused write whole once a newer one writes any of its keys', () => {
    const tracked = mountTracker();

    tracked.begin(['agentKind', 'model'], vi.fn()).refused('refused');
    tracked.begin(['model'], vi.fn()).landed();

    expect(tracked.facts.get().kind).toBe('saved');
    expect(tracked.facts.get().retry).toBeNull();
  });

  it('ignores the late refusal of a write that a newer one replaced', () => {
    const tracked = mountTracker();

    const older = tracked.begin(['model'], vi.fn());
    tracked.begin(['model'], vi.fn()).landed();

    expect(older.refused('late')).toBe(false);
    expect(tracked.facts.get().kind).toBe('saved');
  });

  it('says a refusal is gone once no refused write still carries its words', () => {
    const onResolved = vi.fn();
    const tracked = mountTracker(onResolved);

    tracked.begin(['name'], vi.fn()).refused('disk full');
    tracked.begin(['lessons'], vi.fn()).refused('disk full');
    tracked.begin(['name'], vi.fn()).landed();
    expect(onResolved).not.toHaveBeenCalled();
    tracked.begin(['lessons'], vi.fn()).landed();

    expect(onResolved).toHaveBeenCalledExactlyOnceWith('disk full');
  });
});
