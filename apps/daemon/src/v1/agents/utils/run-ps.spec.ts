import type * as ChildProcess from 'node:child_process';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const execFile = vi.hoisted(() => vi.fn());

vi.mock('node:child_process', () => ({ execFile }));

import { runPs } from './run-ps';

type Callback = (error: Error | null, out: string) => void;

describe('runPs', () => {
  beforeEach(() => {
    execFile.mockReset();
  });

  it('reads `ps` under the C locale, whatever the user’s is', async () => {
    // `lstart` and `%cpu` follow the locale (`вторник, 13 октября…`, `1,5`),
    // and every parser of this output reads the C form.
    execFile.mockImplementation(
      (_cmd: string, _args: string[], _opts: unknown, done: Callback) =>
        done(null, 'out'),
    );
    const userLocale = process.env.LC_ALL;
    process.env.LC_ALL = 'ru_RU.UTF-8';
    try {
      expect(await runPs(['-o', 'lstart='])).toBe('out');
    } finally {
      if (userLocale === undefined) {
        delete process.env.LC_ALL;
      } else {
        process.env.LC_ALL = userLocale;
      }
    }
    const options = execFile.mock.calls[0]?.[2] as {
      env: NodeJS.ProcessEnv;
    };
    expect(execFile.mock.calls[0]?.[0]).toBe('ps');
    expect(options.env.LC_ALL).toBe('C');
  });

  it('takes the answer `ps` had ready while the daemon could not read it', async () => {
    const real =
      await vi.importActual<typeof ChildProcess>('node:child_process');
    let child: ChildProcess.ChildProcess | undefined;
    execFile.mockImplementation((...args: Parameters<typeof real.execFile>) => {
      child = real.execFile(...args);
      return child;
    });
    const exited = (): boolean =>
      real
        .execFileSync('ps', ['-o', 'stat=', '-p', String(child?.pid)])
        .toString()
        .trim()
        .startsWith('Z');

    const reading = runPs(['-o', 'pid=', '-p', String(process.pid)], 1024, 500);
    const until = Date.now() + 1_500;
    // The event loop is held past the timeout, and until `ps` has its answer.
    while (Date.now() < until || !exited()) {
      // Nothing here yields.
    }

    expect((await reading)?.trim()).toBe(String(process.pid));
  });

  it('still gives up on a `ps` that does not answer while the daemon listens', async () => {
    vi.useFakeTimers();
    try {
      let done: Callback = () => {};
      const kill = vi.fn(() => {
        done(new Error('killed'), '');
        return true;
      });
      execFile.mockImplementation(
        (_cmd: string, _args: string[], _opts: unknown, callback: Callback) => {
          done = callback;
          return { kill };
        },
      );
      const reading = runPs(['-ax'], 1024, 1_000);

      await vi.advanceTimersByTimeAsync(900);
      expect(kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);

      expect(kill).toHaveBeenCalledTimes(1);
      expect(await reading).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers null when `ps` fails, rather than an empty table', async () => {
    execFile.mockImplementation(
      (_cmd: string, _args: string[], _opts: unknown, done: Callback) =>
        done(new Error('timed out'), ''),
    );
    expect(await runPs(['-ax'])).toBeNull();
  });
});
