import { describe, expect, it, vi } from 'vitest';

import { closeOverlays, registerOverlayCloser } from './overlay-closers';

describe('overlay closers', () => {
  it('closes every registered overlay once, through its own close', () => {
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registerOverlayCloser(first);
    const unregisterSecond = registerOverlayCloser(second);

    closeOverlays();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    unregisterFirst();
    unregisterSecond();
  });

  it('leaves out an overlay that has unregistered', () => {
    const closed = vi.fn();
    const unregister = registerOverlayCloser(closed);
    unregister();

    closeOverlays();

    expect(closed).not.toHaveBeenCalled();
  });
});
