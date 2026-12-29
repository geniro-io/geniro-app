import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { withHeartbeatLimit } from '../../../../../../vitest.test-limit';
import { liveProcesses } from '../../../__tests__/live-processes';
import { readProcessStartTimes } from '../../../utils/process-identity';
import type { AgentEvent } from '../adapters/adapter.types';
import {
  type ChildJournalFile,
  configureChildJournal,
  resetChildJournal,
} from '../utils/child-journal';
import { type PlainProcess, scanPlainTable } from '../utils/run-process-scan';
import { defaultSpawn, type SpawnFn } from '../utils/spawn-cli';
import { SessionfulAdapter } from './__tests__/sessionful-adapter';
import { ActionCommandRegistry } from './action-command.registry';
import { AgentSessionRegistry } from './agent-session.registry';
import { RunProcessAttribution } from './run-process-attribution.service';
import {
  createRunProcessReaper,
  RunProcessReaper,
} from './run-process-reaper.service';
import { StrandedChildReaper } from './stranded-child-reaper.service';

vi.mock('../utils/run-ps', async (importOriginal) => {
  const { patientPs } = await import('../../../__tests__/patient-ps');
  return patientPs(await importOriginal());
});

/**
 * Fixed width, so no other run's mark is a prefix of this one and the table
 * reads below never match a stranger.
 */
const MARK = String(process.pid).padStart(7, '0');
/**
 * How long a double lives when nothing stops it: longer than any test here,
 * short enough that a run killed before its cleanup leaves nothing for long.
 */
const LIFETIME_SECONDS = 120;
const SECONDS = `${LIFETIME_SECONDS}.${MARK}`;
const COMMAND = `sleep ${SECONDS}; :`;
const MCP_MARK = `mcp-double ${SECONDS}`;

/**
 * A REAL agent CLI double, run by node through `defaultSpawn` as production
 * spawns a CLI. It does what claude, codex and cursor-agent were measured doing
 * on macOS: it starts the agent's background command in a NEW session — so no
 * signal to the CLI's own group reaches it — under `/bin/sh`, a platform binary
 * whose environment the kernel withholds (so the run tag cannot be read off it
 * once its parent is gone), and it keeps an MCP server double as an ordinary
 * child in its own group. Then it reports the command running, ends its turn
 * and waits to be killed, for `seconds` at most — as do its children.
 */
function fakeCli(command: string, mcpMark: string, seconds: number): string {
  const expire = `setTimeout(() => process.exit(0), ${seconds * 1000});`;
  return `
const { spawn } = require('node:child_process');
spawn('/bin/sh', ['-c', ${JSON.stringify(command)}], { detached: true, stdio: 'ignore' });
spawn(process.execPath, ['-e', ${JSON.stringify(`${expire} // ${mcpMark}`)}], { stdio: 'ignore' });
const say = (row) => process.stdout.write(JSON.stringify(row) + '\\n');
say({ run: 't1', cmd: ${JSON.stringify(command)} });
say({ work: 'b1', call: 't1' });
say({ done: true });
${expire}
`;
}

const spawnFakeCli: SpawnFn = (_command, _args, options) =>
  defaultSpawn(
    process.execPath,
    ['-e', fakeCli(COMMAND, MCP_MARK, LIFETIME_SECONDS)],
    {
      cwd: options.cwd,
      // The daemon's tests run under Electron's node, which runs a script only
      // with this set; the adapter's env builder strips it from every agent.
      env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' },
    },
  );

/** The live rows whose command line contains any of `needles`. */
async function running(...needles: string[]): Promise<PlainProcess[]> {
  return (await liveProcesses()).filter(
    (row) =>
      row.pid !== process.pid &&
      needles.some((needle) => row.args.includes(needle)),
  );
}

/**
 * The command's own processes: `/bin/sh` and the `sleep` it runs. Matched on
 * the whole line, since the fake CLI's `-e` script carries the same text.
 */
const isCommand = (args: string): boolean =>
  args === `/bin/sh -c ${COMMAND}` || args === `sleep ${SECONDS}`;
const commandRows = async () =>
  (await running(`sleep ${SECONDS}`)).filter((row) => isCommand(row.args));

async function killLeftovers(
  needles: string[] = [`sleep ${SECONDS}`, MCP_MARK],
): Promise<void> {
  for (const row of await running(...needles)) {
    try {
      process.kill(row.pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

function waitFor(condition: () => boolean | Promise<boolean>): Promise<void> {
  return vi.waitFor(async () => {
    if (!(await condition())) {
      throw new Error(`still waiting for ${condition.toString()}`);
    }
  });
}

const noop = (_event: AgentEvent): void => {};

describe('a CLI that dies without stopping its background commands', () => {
  it('has the commands it reported stopped, and its MCP servers left running', async () => {
    const registry = new AgentSessionRegistry();
    // Wired as production wires it: the registry tells the reaper.
    createRunProcessReaper(new RunProcessAttribution('test-owner'), registry, [
      new ActionCommandRegistry(),
    ]);
    // The real table, read as production reads it; noted once a reading has
    // seen the command, so the CLI is killed only after a recording exists.
    let readTheCommand = false;
    const adapter = new SessionfulAdapter(spawnFakeCli, {
      listProcessGroupsFn: async () => {
        const rows = await scanPlainTable();
        readTheCommand ||= rows?.some((row) => isCommand(row.args)) ?? false;
        return rows;
      },
    });
    try {
      registry.startTurn(
        'run-1',
        adapter,
        { prompt: 'p', cwd: tmpdir() },
        noop,
      );
      // `sleep` itself is the one whose line does NOT carry the reported
      // command — only its `/bin/sh` parent's does.
      await waitFor(
        async () =>
          (await commandRows()).length === 2 &&
          (await running(MCP_MARK)).length >= 1,
      );
      expect(await commandRows()).toHaveLength(2);
      // A command is in hand once the session has recorded where it runs; a
      // CLI dying before that is outside what this guards.
      await waitFor(() => readTheCommand);
      // The session files a reading just after it returns.
      await sleep(50);
      expect(readTheCommand).toBe(true);
      const cli = registry.peek('run-1')?.pid;
      expect(cli).toEqual(expect.any(Number));

      // A crash, an OOM kill, a Force Quit: the CLI's own shutdown never runs.
      process.kill(cli as number, 'SIGKILL');
      await waitFor(async () => (await commandRows()).length === 0);

      expect((await commandRows()).map((row) => row.args)).toEqual([]);
      expect(await running(MCP_MARK)).toHaveLength(1);
    } finally {
      await killLeftovers();
    }
  }, 30_000);
});

describe('the command groups a CLI recorded, in the child journal', () => {
  let dir: string | null = null;

  afterEach(async () => {
    resetChildJournal();
    try {
      await killLeftovers();
    } finally {
      if (dir !== null) {
        rmSync(dir, { recursive: true, force: true });
        dir = null;
      }
    }
  });

  function journalAt(): string {
    dir = mkdtempSync(join(tmpdir(), 'geniro-left-'));
    const path = join(dir, 'children.json');
    configureChildJournal(path);
    return path;
  }

  const read = (path: string): ChildJournalFile =>
    JSON.parse(readFileSync(path, 'utf8')) as ChildJournalFile;

  /**
   * A CLI whose background command is running and journaled. With `wired`,
   * the registry tells a reaper when the CLI dies, as a live daemon does;
   * without it nothing does, as when the daemon itself is gone.
   */
  async function journaledCommand(path: string, wired: boolean) {
    const registry = new AgentSessionRegistry();
    if (wired) {
      createRunProcessReaper(
        new RunProcessAttribution('test-owner'),
        registry,
        [new ActionCommandRegistry()],
      );
    }
    const adapter = new SessionfulAdapter(spawnFakeCli, {
      listProcessGroupsFn: scanPlainTable,
    });
    registry.startTurn('run-1', adapter, { prompt: 'p', cwd: tmpdir() }, noop);
    await waitFor(async () => (await commandRows()).length === 2);
    await waitFor(async () => {
      const rows = await commandRows();
      return (read(path).commandGroups ?? []).some((entry) =>
        entry.groups.some((group) =>
          group.members.some((member) =>
            rows.some((row) => row.pid === member.pid),
          ),
        ),
      );
    });
    await waitFor(() => {
      const children = read(path).children;
      const started = readProcessStartTimes(children.map(({ pid }) => pid));
      return children.every(
        ({ pid, startedAt }) => started.get(pid) === startedAt,
      );
    });
    const entry = read(path).commandGroups?.[0];
    expect(entry?.runId).toBe('run-1');
    return { registry, entry };
  }

  it('drops the entry once the live daemon has stopped what the dead CLI left', async () => {
    const path = journalAt();
    const { registry } = await journaledCommand(path, true);

    process.kill(registry.peek('run-1')?.pid as number, 'SIGKILL');
    await waitFor(
      async () =>
        (await commandRows()).length === 0 &&
        read(path).commandGroups?.length === 0,
    );

    expect(await commandRows()).toEqual([]);
    expect(read(path).commandGroups).toEqual([]);
  }, 30_000);

  it('has the next boot stop the commands of a daemon that died, after killing the CLI', async () => {
    const path = journalAt();
    await journaledCommand(path, false);
    const left = read(path);
    resetChildJournal();
    // As the dead daemon left it: an owner the kernel no longer knows.
    writeFileSync(path, JSON.stringify({ ...left, ownerStartedAt: 1 }));

    new StrandedChildReaper(path, (runId, groups) =>
      new RunProcessReaper(
        new RunProcessAttribution('test-owner'),
      ).stopLeftGroups(runId, groups),
    ).reap();
    await waitFor(
      async () =>
        (await commandRows()).length === 0 &&
        (await running(MCP_MARK)).length === 0,
    );

    expect(await commandRows()).toEqual([]);
    expect(await running(MCP_MARK)).toEqual([]);
  }, 30_000);

  it('leaves a journaled group alone once its recorded members are not the processes running now', async () => {
    const path = journalAt();
    const { registry } = await journaledCommand(path, false);
    const left = read(path);
    resetChildJournal();
    writeFileSync(
      path,
      JSON.stringify({
        ...left,
        ownerStartedAt: 1,
        children: [],
        commandGroups: left.commandGroups?.map((entry) => ({
          ...entry,
          groups: entry.groups.map((group) => ({
            ...group,
            members: group.members.map((member) => ({
              ...member,
              startedAt: member.startedAt - 3_600_000,
            })),
          })),
        })),
      }),
    );
    const stopped: (number[] | null)[] = [];

    new StrandedChildReaper(path, async (runId, groups) => {
      stopped.push(
        await new RunProcessReaper(
          new RunProcessAttribution('test-owner'),
        ).stopLeftGroups(runId, groups),
      );
    }).reap();
    await waitFor(() => stopped.length === 1);

    expect(stopped).toEqual([[]]);
    expect(await commandRows()).toHaveLength(2);
    void registry.closeAll();
  }, 30_000);
});

describe('the doubles this spec starts', () => {
  it(
    'end on their own when nothing stops them, as after a run killed mid-test',
    withHeartbeatLimit(60_000, async () => {
      const lifetime = 15;
      const seconds = `${lifetime}.${MARK}`;
      const needles = [`sleep ${seconds}`, `mcp-double ${seconds}`];
      defaultSpawn(
        process.execPath,
        ['-e', fakeCli(`sleep ${seconds}; :`, needles[1]!, lifetime)],
        { cwd: tmpdir(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
      );
      try {
        // The CLI, the shell, its sleep and the MCP server.
        await waitFor(async () => (await running(...needles)).length === 4);
        expect(await running(...needles)).toHaveLength(4);
        await waitFor(async () => (await running(...needles)).length === 0);

        expect(await running(...needles)).toEqual([]);
      } finally {
        await killLeftovers(needles);
      }
    }),
    Infinity,
  );
});
