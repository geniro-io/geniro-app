import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';

import { afterEach, describe, expect, it } from 'vitest';

import { fakeGroupChild } from '../v1/agents/adapters/__tests__/fake-group-child';
import { killProcessGroup } from '../v1/agents/utils/kill-tree';
import { refusedSignals } from './host-signal-guard';

const left: number[] = [];

// Above Linux's PID_MAX_LIMIT and macOS's pid range: never a live process.
const NEVER_A_PID = 4_200_000;

function alive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function goneWithin(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (!alive(pid)) {
      return true;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
  }
  return !alive(pid);
}

function strangerProcess(script: string): number {
  const out = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8' });
  const pid = Number(out.stdout.trim());
  expect(pid).toBeGreaterThan(1);
  left.push(pid);
  return pid;
}

afterEach(() => {
  for (const pid of left.splice(0)) {
    spawnSync('/bin/kill', ['-KILL', String(pid)]);
  }
});

describe('the host signal guard of the daemon specs', () => {
  it('refuses a signal to a live process this worker did not start, and sends nothing', () => {
    const pid = strangerProcess('sleep 30 >/dev/null 2>&1 & echo $!');
    const before = refusedSignals().length;

    expect(() => process.kill(pid, 'SIGTERM')).toThrow(
      expect.objectContaining({ code: 'ESRCH' }),
    );

    expect(alive(pid)).toBe(true);
    expect(refusedSignals().slice(before)).toEqual([
      { pid, signal: 'SIGTERM' },
    ]);
  });

  it('refuses a signal to a process group this worker did not start', () => {
    const pid = strangerProcess('set -m; sleep 30 >/dev/null 2>&1 & echo $!');

    expect(() => process.kill(-pid, 'SIGKILL')).toThrow(
      expect.objectContaining({ code: 'ESRCH' }),
    );

    expect(alive(pid)).toBe(true);
  });

  it('lets a group reap of a double with an invented pid fall back to the double', () => {
    const fake = fakeGroupChild(NEVER_A_PID);
    const before = refusedSignals().length;

    killProcessGroup(fake.child.pid, 'SIGKILL', () =>
      fake.child.kill('SIGKILL'),
    );

    expect(refusedSignals().slice(before)).toEqual([
      { pid: -NEVER_A_PID, signal: 'SIGKILL' },
    ]);
    expect(fake.directKills).toEqual(['SIGKILL']);
  });

  it('stops counting a child of its own once that child is gone, since its pid goes to the next process', async () => {
    const child = spawn('/bin/sh', ['-c', 'exit 0'], { stdio: 'ignore' });
    const pid = child.pid as number;
    await once(child, 'exit');
    const before = refusedSignals().length;

    expect(() => process.kill(pid, 'SIGTERM')).toThrow(
      expect.objectContaining({ code: 'ESRCH' }),
    );

    expect(refusedSignals().slice(before)).toEqual([
      { pid, signal: 'SIGTERM' },
    ]);
  });

  it('still signals a child this worker spawned', async () => {
    const child = spawn('/bin/sleep', ['30'], { stdio: 'ignore' });
    const exited = once(child, 'exit');

    process.kill(child.pid as number, 'SIGTERM');

    expect(await exited).toEqual([null, 'SIGTERM']);
  });

  it('still signals a grandchild it saw under its own child after that child is gone', async () => {
    const parent = spawn(
      '/bin/sh',
      ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!; exec sleep 30'],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const [line] = (await once(parent.stdout, 'data')) as [Buffer];
    const grandchild = Number(line.toString().trim());
    left.push(grandchild);
    const exited = once(parent, 'exit');

    process.kill(parent.pid as number, 'SIGKILL');
    await exited;
    process.kill(grandchild, 'SIGTERM');

    expect(await goneWithin(grandchild, 5_000)).toBe(true);
  });
});
