import { describe, expect, it, vi } from 'vitest';

import type { AgentTurnHandle } from '../adapters/adapter.types';
import { HostCallWaits } from './host-call-waits';

function turn() {
  let end!: () => void;
  const resume = vi.fn();
  const pauseSilence = vi.fn(() => resume);
  const handle = {
    done: new Promise<void>((resolve) => {
      end = resolve;
    }),
    pauseSilence,
  } as unknown as AgentTurnHandle;
  return { handle, end, pauseSilence, resume };
}

describe('HostCallWaits', () => {
  it('pauses only the turn that asked, and resumes it when its call fails too', async () => {
    const waits = new HostCallWaits();
    const asking = turn();
    const beside = turn();
    waits.turnStarted('run', 'worker', asking.handle);
    waits.turnStarted('run', 'worker::call-1', beside.handle);

    await expect(
      waits.during('run', 'worker', () => Promise.reject(new Error('gone'))),
    ).rejects.toThrow('gone');

    expect(asking.pauseSilence).toHaveBeenCalledTimes(1);
    expect(asking.resume).toHaveBeenCalledTimes(1);
    expect(beside.pauseSilence).not.toHaveBeenCalled();
  });

  it('keeps the newer turn when an earlier one of the same caller ends after it started', async () => {
    const waits = new HostCallWaits();
    const earlier = turn();
    const newer = turn();
    waits.turnStarted('run', 'agent', earlier.handle);
    waits.turnStarted('run', 'agent', newer.handle);
    earlier.end();
    await earlier.handle.done;

    await waits.during('run', 'agent', () => Promise.resolve());
    expect(newer.pauseSilence).toHaveBeenCalledTimes(1);

    newer.end();
    await newer.handle.done;
    await Promise.resolve();
    await waits.during('run', 'agent', () => Promise.resolve());
    expect(newer.pauseSilence).toHaveBeenCalledTimes(1);
  });
});
