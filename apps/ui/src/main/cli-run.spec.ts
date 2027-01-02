import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withHeartbeatLimit } from '../../../../vitest.test-limit';
import { runCli } from './cli-run';

let dir = '';

/** A stand-in `gh` that names its process, which leads the group, in `<name>.pid`. */
function program(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\necho $$ > '${path}.pid'\n${body}\n`, {
    mode: 0o755,
  });
  return path;
}

const run = (
  binary: string,
  args: string[] = [],
  { timeout = 60_000, maxBuffer = 16 * 1024 * 1024 } = {},
) => runCli(binary, args, { cwd: dir, env: process.env, timeout, maxBuffer });

const isAlive = (target: number): boolean => {
  try {
    process.kill(target, 0);
    return true;
  } catch {
    return false;
  }
};

const pidIn = (path: string): number => Number(readFileSync(path, 'utf8'));

/** Neither it, nor its helper, nor anything else of its group. */
const nothingLeftOf = (path: string): Promise<void> =>
  vi.waitFor(() =>
    expect(
      [
        pidIn(`${path}.pid`),
        pidIn(`${path}.helper`),
        -pidIn(`${path}.pid`),
      ].filter(isAlive),
    ).toEqual([]),
  );

/** Keeps a run's deadline of `ms` from passing until the returned function is called. */
function holdDeadlines(ms: number): () => void {
  const held: (() => void)[] = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
    handler: () => void,
    delay?: number,
  ) => {
    if (delay !== ms) {
      return real(handler, delay);
    }
    held.push(handler);
    return real(() => undefined, 0);
  }) as typeof setTimeout);
  return () => held.splice(0).forEach((deadline) => deadline());
}

/** Until what a program had written to its pipe by now is read. */
const pipesRead = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(() => setImmediate(resolve));
  });

/** Starts one that would outlive `path` by minutes. */
const helperOf = (path: string, redirection = ' >/dev/null 2>&1'): string =>
  `sleep 300${redirection} &\necho $! > '${path}.helper'`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-cli-run-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('runCli leaves no process of gh behind', () => {
  it.each([
    ['holds its output open', ''],
    ['writes nowhere', ' >/dev/null 2>&1'],
  ])(
    'after it answered and left a helper that %s',
    async (_case, redirection) => {
      const gh = program(
        'gh',
        `${helperOf(join(dir, 'gh'), redirection)}\necho answer`,
      );

      expect(await run(gh)).toEqual({ stdout: 'answer\n', stderr: '' });
      await nothingLeftOf(gh);
    },
  );

  it('after it was cut off beside a helper, and keeps what it had said', async () => {
    const gh = program(
      'gh',
      `echo begun\n${helperOf(join(dir, 'gh'))}\nexec sleep 300`,
    );

    const cutOff = holdDeadlines(1_000);

    const answer = run(gh, [], { timeout: 1_000 });
    await vi.waitFor(() =>
      expect(readFileSync(`${gh}.helper`, 'utf8')).toMatch(/\d\n/),
    );
    await pipesRead();
    cutOff();

    expect(await answer).toEqual({
      stdout: 'begun\n',
      stderr: '',
      ended: 'cut-off',
    });
    await nothingLeftOf(gh);
  });

  it('after it said more than is kept', async () => {
    const gh = program('gh', `${helperOf(join(dir, 'gh'))}\nexec yes`);

    const { stdout, ended } = await run(gh, [], { maxBuffer: 100_000 });

    expect(ended).toBe('failed');
    expect(stdout.length).toBeLessThanOrEqual(100_000);
    await nothingLeftOf(gh);
  });

  it(
    'but lets one that renews its login finish, and ends it right after, also behind an account’s own gh',
    withHeartbeatLimit(20_000, async () => {
      const renewed = join(dir, 'renewed');
      const renewing = (name: string): string => {
        const path = join(dir, name);
        return program(
          name,
          `${helperOf(path)}
trap 'echo >> "${path}.asked"' TERM
echo > '${path}.renewing'
while [ ! -f '${renewed}' ]; do [ -d '${dir}' ] || exit 1; sleep 0.05; done
echo saved > '${path}.login'
trap - TERM
exec sleep 300`,
        );
      };
      const gh = renewing('gh');
      const chosen = renewing('chosen-gh');
      const own = program('own-gh', `exec '${chosen}' "$@"`);
      const cutOff = holdDeadlines(1_000);

      const running = [gh, own].map((binary) =>
        run(binary, [], { timeout: 1_000 }),
      );
      await vi.waitFor(() =>
        expect(
          [gh, chosen].filter((path) => !existsSync(`${path}.renewing`)),
        ).toEqual([]),
      );
      cutOff();

      expect((await Promise.all(running)).map(({ ended }) => ended)).toEqual([
        'cut-off',
        'cut-off',
      ]);
      // Asked to end once more while still renewing, and left alive.
      await vi.waitFor(() => {
        for (const path of [gh, chosen]) {
          expect(readFileSync(`${path}.asked`, 'utf8').length).toBeGreaterThan(
            1,
          );
        }
      });
      expect(existsSync(`${gh}.login`)).toBe(false);
      writeFileSync(renewed, '');

      await Promise.all([gh, chosen].map(nothingLeftOf));
      expect(existsSync(`${gh}.login`)).toBe(true);
      expect(existsSync(`${chosen}.login`)).toBe(true);
    }),
    Infinity,
  );
});

it('a long answer in Cyrillic arrives whole', async () => {
  const text = 'Запрос на слияние — готов. '.repeat(60_000);
  writeFileSync(join(dir, 'answer'), text);
  const gh = program('gh', `cat '${join(dir, 'answer')}'`);

  const { stdout, ended } = await run(gh);

  expect(ended).toBeUndefined();
  expect(stdout === text).toBe(true);
});

it('a program that cannot be started is a failed run', async () => {
  expect(await run(join(dir, 'missing'))).toEqual({
    stdout: '',
    stderr: '',
    ended: 'failed',
  });
});
