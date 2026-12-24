import { type ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeReadable } from '../__tests__/fake-child';
import { ProcessRegistry } from '../services/process-registry';
import type * as commandShell from './command-shell';
import { GROUP_KILL_GRACE_MS } from './kill-tree';
import { startManagedStream } from './managed-stream';
import type { PlainProcess } from './run-process-scan';

const PGID = 424_242;
const STARTED = Date.parse('Tue Oct 20 10:00:00 2026');

/** The shell, as `spawn` hands it back: it exits when the spec says so. */
class FakeShell extends EventEmitter {
  readonly pid = PGID;
  readonly stdout = new FakeReadable();
  readonly stderr = new FakeReadable();
  /** Both places the output may be read from, zsh's and /bin/sh's. */
  readonly stdio = [
    null,
    this.stdout,
    this.stderr,
    null,
    null,
    null,
    null,
    this.stdout,
    this.stderr,
  ];
  kill = vi.fn(() => true);
}

/** A process of the shell's group, as `ps` lists it. */
const member = (pid: number, startedAt: number): PlainProcess => ({
  pid,
  ppid: 1,
  pgid: PGID,
  uid: 501,
  tty: null,
  startedAt,
  args: 'sleep 900',
});

describe('startManagedStream — the group once the shell has exited', () => {
  let signals: [number, string | number | undefined][];

  beforeEach(() => {
    vi.useFakeTimers();
    signals = [];
    vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      signals.push([pid, signal]);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Run a stream whose shell exits at once, the table reading as `tables` in turn. */
  async function exitWith(tables: (PlainProcess[] | null)[]): Promise<void> {
    const shell = new FakeShell();
    const listProcesses = vi.fn(async () => tables.shift() ?? null);
    startManagedStream({
      registryKey: 'monitor:run-1:m1',
      commandLine: 'sleep 900 &',
      timeoutMs: 60_000,
      processes: new ProcessRegistry(),
      onData: () => undefined,
      spawn: () => shell as unknown as ChildProcess,
      listProcesses,
    });
    shell.emit('exit', 0, null);
    shell.emit('close', 0, null);
    await vi.advanceTimersByTimeAsync(GROUP_KILL_GRACE_MS + 100);
  }

  it('asks the group to stop the moment the shell exits', async () => {
    await exitWith([[], []]);
    expect(signals).toContainEqual([-PGID, 'SIGTERM']);
  });

  it('force-kills what is still in the group after the grace', async () => {
    const stubborn = member(5001, STARTED);
    await exitWith([[stubborn], [stubborn]]);
    expect(signals).toEqual([
      [-PGID, 'SIGTERM'],
      [-PGID, 'SIGKILL'],
    ]);
  });

  it('never signals a group the SIGTERM emptied, even if its id is reissued meanwhile', async () => {
    const reissued = member(5002, STARTED + 60_000);
    await exitWith([[member(5001, STARTED)], [reissued]]);
    expect(signals).toEqual([[-PGID, 'SIGTERM']]);
  });

  it('never signals again when the group was already empty at the exit', async () => {
    await exitWith([[], [member(5002, STARTED)]]);
    expect(signals).toEqual([[-PGID, 'SIGTERM']]);
  });
});

describe('startManagedStream — the output of the shell', () => {
  afterEach(() => {
    vi.doUnmock('./command-shell');
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it('closes its pipes once the drain is over, though a start-up job outside the group still holds them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'managed-stream-'));
    const holder = join(dir, 'holder.pid');
    writeFileSync(
      join(dir, '.zshenv'),
      // The holder leaves once the test's folder is gone.
      `perl -MPOSIX -e 'POSIX::setsid(); open(F, ">", $ARGV[0]); print F $$; close F; for (1..600) { last unless -e $ARGV[0]; sleep 1 }' ${holder} &\nwhile [[ ! -s ${holder} ]]; do sleep 0.05; done\n`,
    );
    vi.stubEnv('HOME', dir);
    vi.stubEnv('ZDOTDIR', dir);
    const spawn = vi.fn(nodeSpawn);
    const data: string[] = [];
    try {
      const stream = startManagedStream({
        registryKey: 'monitor:run-1:m3',
        commandLine: 'echo done',
        timeoutMs: 30_000,
        processes: new ProcessRegistry(),
        onData: (chunk) => data.push(chunk),
        spawn,
      });
      expect(await stream.ended).toMatchObject({ code: 0 });
      // The holder still runs, so the drain is what ended the stream.
      expect(process.kill(Number(readFileSync(holder, 'utf8')), 0)).toBe(true);
      expect(data.join('')).toBe('done\n');
      const child = spawn.mock.results[0]?.value as ChildProcess;
      const [out, errors] = [7, 8].map((fd) => child.stdio[fd] as Readable);
      expect([out?.destroyed, errors?.destroyed]).toEqual([true, true]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs the line as it is under the /bin/sh fallback, with the same options', async () => {
    vi.resetModules();
    vi.doMock('./command-shell', async (importOriginal) => {
      const actual = await importOriginal<typeof commandShell>();
      return {
        ...actual,
        COMMAND_SHELL: actual.pickCommandShell(() => false),
      };
    });
    const { startManagedStream: start } = await import('./managed-stream');
    const spawn = vi.fn(nodeSpawn);
    const data: string[] = [];
    const stream = start({
      registryKey: 'monitor:run-1:m2',
      commandLine: 'echo hi; echo there >&2',
      timeoutMs: 60_000,
      processes: new ProcessRegistry(),
      onData: (chunk) => data.push(chunk),
      spawn,
    });
    expect(await stream.ended).toMatchObject({ code: 0 });
    expect(spawn).toHaveBeenCalledWith(
      '/bin/sh',
      ['-c', 'echo hi; echo there >&2'],
      {
        env: expect.any(Object),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      },
    );
    expect(data.join('').split('\n').filter(Boolean).sort()).toEqual([
      'hi',
      'there',
    ]);
  });
});
