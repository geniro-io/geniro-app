import { afterEach, describe, expect, it, vi } from 'vitest';

import { fakeSpawn } from '../v1/agents/__tests__/fake-child';
import type { AgentTurnHandle } from '../v1/agents/adapters/adapter.types';
import { SessionfulAdapter } from '../v1/agents/services/__tests__/sessionful-adapter';
import { AgentSessionRegistry } from '../v1/agents/services/agent-session.registry';
import { ProcessRegistry } from '../v1/agents/services/process-registry';
import { InstanceLockLifecycle } from './instance-lock.lifecycle';
import { PidfileLifecycle } from './pidfile.lifecycle';

const { removePidfile, releaseInstanceLock } = vi.hoisted(() => ({
  removePidfile: vi.fn(),
  releaseInstanceLock: vi.fn(),
}));
vi.mock('./pidfile', () => ({ removePidfile }));
vi.mock('./instance-lock', () => ({
  DAEMON_LOCK_FILE_NAME: 'daemon.lock',
  releaseInstanceLock,
}));

/** `SHUTDOWN_GRACE_MS` in apps/ui/src/main/daemon-supervisor.ts: past it the app SIGKILLs. */
const APP_KILL_GRACE_MS = 7_000;

afterEach(() => {
  vi.useRealTimers();
});

describe('the daemon shutting down, on a controlled clock', () => {
  it('lets go of the pidfile and the lock inside the app’s kill grace, with a turn and a process that never end', async () => {
    vi.useFakeTimers();
    const processes = new ProcessRegistry();
    processes.tryClaim('turn-that-never-ends');
    processes.register('turn-that-never-ends', {
      done: new Promise<void>(() => {}),
      cancel: vi.fn(),
    } as unknown as AgentTurnHandle);
    const sessions = new AgentSessionRegistry(1);
    sessions.startTurn(
      'process-that-never-ends',
      new SessionfulAdapter(fakeSpawn().spawn),
      { prompt: 'p', cwd: '/proj' },
      () => {},
    );

    // As Nest runs the two hooks of the root module: together.
    void Promise.all([
      new PidfileLifecycle(processes, sessions).onApplicationShutdown(),
      new InstanceLockLifecycle(processes, sessions).onApplicationShutdown(),
    ]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(removePidfile).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(APP_KILL_GRACE_MS - 1_000 - 1);

    expect(removePidfile).toHaveBeenCalledOnce();
    expect(releaseInstanceLock).toHaveBeenCalledOnce();
  });
});
