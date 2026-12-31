import { spawn } from 'node:child_process';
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

import { runUntilQuit, UNTIL_CLOSED } from './run-until-quit';

let dir = '';
let pids: string;

/** A program with a child of its own, each to run for minutes. */
const longProgram = (): string[] => [
  'sh',
  '-c',
  `sleep 300 & echo "$$ $!" > '${pids}.part'; mv '${pids}.part' '${pids}'; wait`,
];

const alive = (): number[] =>
  readFileSync(pids, 'utf8')
    .trim()
    .split(' ')
    .map(Number)
    .filter((pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    });

const nothingLeft = (): Promise<void> =>
  vi.waitFor(() => expect(alive()).toEqual([]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-until-quit-'));
  pids = join(dir, 'pids');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('runUntilQuit', () => {
  it('hands the program its input, and a failure what the program said', async () => {
    const options = { cwd: dir, timeout: 60_000, doing: 'The copy' };
    await runUntilQuit('sh', ['-c', 'cat > got'], { ...options, input: 'in' });
    expect(readFileSync(join(dir, 'got'), 'utf8')).toBe('in');

    await expect(
      runUntilQuit('sh', ['-c', 'echo "fatal: no" >&2; exit 3'], options),
    ).rejects.toMatchObject({ stderr: 'fatal: no\n' });
  });

  it('says that time ran out, and leaves nothing running', async () => {
    const [file, ...args] = longProgram();

    await expect(
      runUntilQuit(file!, args, { timeout: 600, doing: 'The copy' }),
    ).rejects.toThrow('The copy did not finish in 0.01 minutes');
    if (existsSync(pids)) {
      await nothingLeft();
    }
  });

  it('ends the program and its children when this app is killed', async () => {
    const parent = join(dir, 'parent.cjs');
    writeFileSync(
      parent,
      `require('node:child_process').spawn('/bin/sh', ${JSON.stringify(['-c', UNTIL_CLOSED, 'sh', ...longProgram()])}, { stdio: ['pipe', 'ignore', 'pipe', 'pipe'], detached: true });`,
    );
    const app = spawn(process.execPath, [parent], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'ignore',
    });
    await vi.waitFor(() => expect(existsSync(pids)).toBe(true));
    expect(alive()).toHaveLength(2);

    app.kill('SIGKILL');

    await nothingLeft();
  });
});
