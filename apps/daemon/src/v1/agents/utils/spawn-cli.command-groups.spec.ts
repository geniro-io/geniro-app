import { describe, expect, it, vi } from 'vitest';

import { FakeChild, fakeSpawn } from '../__tests__/fake-child';
import type { AgentEvent } from '../adapters/adapter.types';
import { readCommands } from './process-descendants';
import type { PlainProcess } from './run-process-scan';
import { runCliSession } from './spawn-cli';

vi.mock('./process-descendants', async (importOriginal) => {
  const actual =
    await importOriginal<Record<'readCommands', typeof readCommands>>();
  return { ...actual, readCommands: vi.fn(actual.readCommands) };
});

const COMMANDS = 60;

const row = (
  pid: number,
  ppid: number,
  pgid: number,
  args: string,
): PlainProcess => ({
  pid,
  ppid,
  pgid,
  uid: 501,
  tty: null,
  startedAt: 1_000_000,
  args,
});

const executeMapper = (obj: unknown): AgentEvent[] => {
  const { id, cmd } = obj as { id: string; cmd?: string };
  return cmd === undefined
    ? [{ type: 'tool_result', id, name: null, result: '', isError: false }]
    : [
        {
          type: 'tool_call',
          id,
          name: cmd,
          input: { command: cmd },
          kind: 'execute',
        },
      ];
};

/** A turn of a CLI that counts no background work, every command of it in each reading. */
async function readTurn(
  commandOf: (index: number) => string,
  table: PlainProcess[],
) {
  const { spawn, child } = fakeSpawn(new FakeChild(100));
  let reads = 0;
  const session = runCliSession({
    command: 'cursor-agent',
    args: [],
    cwd: '/proj',
    stdinLifetime: 'session',
    mapper: executeMapper,
    spawn,
    detectDetachedShells: true,
    commandGroupReadDelayMs: 0,
    listProcesses: () => Promise.resolve([]),
    listProcessGroups: () => {
      reads += 1;
      return Promise.resolve([row(100, 1, 100, 'cursor-agent acp'), ...table]);
    },
  });
  session.startTurn({ onEvent: () => {} });
  vi.mocked(readCommands).mockClear();
  for (let i = 0; i < COMMANDS; i += 1) {
    const lines = [{ id: `t${i}`, cmd: commandOf(i) }, { id: `t${i}` }];
    for (const line of i === COMMANDS - 1 ? lines.slice(0, 1) : lines) {
      child.stdout.emit('data', Buffer.from(`${JSON.stringify(line)}\n`));
    }
  }
  await vi.waitFor(() => expect(reads).toBeGreaterThan(0));
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  const searches =
    vi
      .mocked(readCommands)
      .mock.calls.reduce((sum, [, commands]) => sum + commands.length, 0) /
    reads;
  child.emit('close', null, 'SIGKILL');
  return { searches, groups: session.endedRunning?.groups };
}

describe('one reading of where a long turn’s commands run', () => {
  it('searches the table once per command, however many the turn ran', async () => {
    const { searches } = await readTurn(
      (i) => `git grep -n name${i} -- src`,
      [row(200, 100, 200, `git grep -n name${COMMANDS - 1} -- src`)],
    );

    expect(searches).toBeGreaterThan(0);
    expect(searches).toBeLessThanOrEqual(COMMANDS);
  });

  it('never searches once per pair of commands when each feeds a heredoc to the program running now', async () => {
    const { searches } = await readTurn(
      (i) => `python3 - <<'PY'\nprint(${i})\nPY`,
      [row(200, 100, 200, 'python3 -')],
    );

    expect(searches).toBeLessThanOrEqual(2 * COMMANDS);
  });
});
