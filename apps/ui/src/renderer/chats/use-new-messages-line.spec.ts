import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSeenMeter } from './use-new-messages-line';

describe('what the reader saw, measured once the scroll settles', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('measures once the scroll has settled', () => {
    vi.useFakeTimers();
    const measure = vi.fn();
    const meter = createSeenMeter(measure, 200);

    meter.schedule();
    meter.schedule();
    vi.advanceTimersByTime(199);
    expect(measure).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(measure).toHaveBeenCalledTimes(1);
  });

});
