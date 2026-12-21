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

  it('measures at once when the reader leaves before it settles, and not again', () => {
    vi.useFakeTimers();
    const measure = vi.fn();
    const meter = createSeenMeter(measure, 200);

    meter.schedule();
    meter.flush();
    expect(measure).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('measures nothing on a leave with no scroll waiting, or once cancelled', () => {
    vi.useFakeTimers();
    const measure = vi.fn();
    const meter = createSeenMeter(measure, 200);

    meter.flush();
    meter.schedule();
    meter.cancel();
    vi.advanceTimersByTime(500);
    expect(measure).not.toHaveBeenCalled();
  });
});
