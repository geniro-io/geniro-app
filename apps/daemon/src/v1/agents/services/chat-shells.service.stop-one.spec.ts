import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { liveProcesses } from '../../../__tests__/live-processes';
import { fakeEntityManager } from '../__tests__/fake-entity-manager';
import { NO_CALL_INDEX } from '../__tests__/no-call-index';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import {
  type PlainProcess,
  runTagEnv,
  type ScannedProcess,
  scanPlainTable,
} from '../utils/run-process-scan';
import { defaultSpawn, type SpawnFn } from '../utils/spawn-cli';
import { SessionfulAdapter } from './__tests__/sessionful-adapter';
import type { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry } from './agent-session.registry';
import type { ChatService } from './chat.service';
import { ChatShellsService } from './chat-shells.service';
import type { ItemSeqAllocator } from './item-seq.allocator';
import type { RunKindRowsCache } from './run-kind-rows.cache';
import { RunProcessAttribution } from './run-process-attribution.service';
import { RunProcessReaper } from './run-process-reaper.service';

vi.mock('../utils/run-ps', async (importOriginal) => {
  const { patientPs } = await import('../../../__tests__/patient-ps');
  return patientPs(await importOriginal());
});

const RUN = 'run-1';
const OWNER = `stop-one-${process.pid}`;
const LIFETIME_SECONDS = 120;
/** Fixed width, so no other run's mark is a prefix of this one. */
const MARK = String(process.pid).padStart(7, '0');

/**
 * The live table, with the agent's tag put beside its process: `ps` reads an
 * environment only on macOS, and on Linux it shows no terminal as `?`.
 */
async function scanTagged(
  agents: readonly number[],
): Promise<ScannedProcess[]> {
  const tag = Object.entries(runTagEnv(RUN, OWNER))
    .map((pair) => pair.join('='))
    .join(' ');
  return (await liveProcesses()).map((row) => ({
    ...row,
    tty: null,
    env: agents.includes(row.pid) ? tag : '',
  }));
}

interface Command {
  id: string;
  text: string;
  /** Still waited on: it runs in the agent's own process group, unanswered. */
  waited?: boolean;
}

/** The shell line claude was measured running a command through. */
const wrapped = (text: string): string =>
  `eval '${text.replace(/'/g, `'"'"'`)}' < /dev/null && pwd -P >| /dev/null`;

/** A real agent CLI double that starts each command and reports it running. */
function fakeCli(commands: readonly Command[]): string {
  return `
const { spawn } = require('node:child_process');
const say = (row) => process.stdout.write(JSON.stringify(row) + '\\n');
for (const { id, line, text, waited } of ${JSON.stringify(
    commands.map((command) => ({ ...command, line: wrapped(command.text) })),
  )}) {
  spawn('/bin/sh', ['-c', line], { detached: !waited, stdio: 'ignore' });
  if (waited) continue;
  say({ run: id, cmd: text });
  say({ work: 'w-' + id, call: id });
}
setTimeout(() => process.exit(0), ${LIFETIME_SECONDS * 1000});
`;
}

describe('a Stop of one command, over real processes', () => {
  let dir = '';
  let folder = '';
  let registry = new AgentSessionRegistry();

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-stop-one-'));
    folder = join(dir, `a-folder-${'long-'.repeat(24)}`);
    mkdirSync(folder);
    registry = new AgentSessionRegistry();
  });

  afterEach(async () => {
    registry.closeRun(RUN);
    for (const row of (await liveProcesses()).filter(({ args }) =>
      args.startsWith(`sleep ${LIFETIME_SECONDS}.${MARK}`),
    )) {
      try {
        process.kill(row.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
    rmSync(dir, { recursive: true, force: true });
  });

  const seconds = (name: string): string =>
    `${LIFETIME_SECONDS}.${MARK}${name}`;
  const inFolder = (name: string): string =>
    `cd "${folder}" && sleep ${seconds(name)}; :`;

  /** The `sleep` a command runs: its one process no other command starts. */
  async function sleepsOf(name: string): Promise<number[]> {
    return (await liveProcesses())
      .filter(({ args }) => args === `sleep ${seconds(name)}`)
      .map(({ pid }) => pid);
  }

  async function start(
    commands: readonly Command[],
    recorded: 'recorded' | 'unrecorded',
  ) {
    const spawn: SpawnFn = (_command, _args, options) =>
      defaultSpawn(process.execPath, ['-e', fakeCli(commands)], {
        cwd: options.cwd,
        env: {
          ...options.env,
          ELECTRON_RUN_AS_NODE: '1',
        },
      });
    registry.startTurn(
      RUN,
      new SessionfulAdapter(spawn, { listProcessGroupsFn: scanPlainTable }),
      { prompt: 'p', cwd: dir },
      () => undefined,
    );
    const detached = commands.filter(({ waited }) => waited !== true);
    await vi.waitFor(async () => {
      const sleeps = (await liveProcesses()).filter(({ args }) =>
        args.startsWith(`sleep ${LIFETIME_SECONDS}.${MARK}`),
      );
      expect(sleeps).toHaveLength(commands.length);
      if (recorded === 'recorded') {
        const members = detached.flatMap(({ id }) =>
          (registry.recordedGroupsOf(RUN, id) ?? []).flatMap((group) =>
            group.members.map(({ pid }) => pid),
          ),
        );
        for (const { pid, ppid } of sleeps) {
          const isWaited = !detached.some(({ text }) =>
            text.includes(sleeps.find((row) => row.pid === pid)!.args),
          );
          expect(
            isWaited || members.includes(pid) || members.includes(ppid),
          ).toBe(true);
        }
      }
    });
    return service(commands, recorded);
  }

  function service(
    commands: readonly Command[],
    recorded: 'recorded' | 'unrecorded',
  ) {
    const closed: string[] = [];
    const callRow = ({ id, text }: Command) => ({
      kind: 'tool_call',
      memberId: null,
      createdAt: new Date(0),
      payload: JSON.stringify({ id, name: 'Bash', input: { command: text } }),
    });
    const named = (ids: readonly string[]) =>
      commands.filter(({ id }) => ids.includes(id));
    const itemDao = {
      toolCallsByIds: async (_run: string, ids: readonly string[]) =>
        named(ids).map(callRow),
      rowsByPayloadId: async (
        _run: string,
        _kinds: readonly string[],
        ids: readonly string[],
      ) =>
        named(ids).flatMap((command) => [
          callRow(command),
          ...(command.waited === true
            ? []
            : [
                {
                  kind: 'tool_result',
                  payload: JSON.stringify({ id: command.id }),
                },
              ]),
        ]),
      openToolCallsOf: async () =>
        commands.filter(({ waited }) => waited === true).map(callRow),
      create: async ({ payload }: { payload: string }) => {
        closed.push((JSON.parse(payload) as { id: string }).id);
        return { id: 'item', createdAt: new Date(0) };
      },
    } as unknown as ItemDao;
    const agents = () => registry.processRoots(RUN).map(({ pid }) => pid);
    const reaper = new RunProcessReaper(
      new RunProcessAttribution(OWNER, { scan: () => scanTagged(agents()) }),
      {
        processRoots: agents,
        logger: { log: () => undefined, warn: () => undefined },
      },
    );
    const shells = new ChatShellsService(
      fakeEntityManager(),
      itemDao,
      {
        publish: () => undefined,
        announceRowWritten: () => undefined,
      } as unknown as AgentEventBus,
      {
        reserve: async () => 1,
        settle: () => undefined,
      } as unknown as ItemSeqAllocator,
      { noteShellClosed: () => undefined } as unknown as ChatService,
      recorded === 'recorded'
        ? registry
        : ({
            processRoots: (run: string) => registry.processRoots(run),
            recordedGroupsOf: () => [],
          } as unknown as AgentSessionRegistry),
      NO_CALL_INDEX,
      {
        rowsOf: async () =>
          commands
            .filter(({ id, waited }) => waited !== true && !closed.includes(id))
            .map(({ id }, index) => ({
              seq: index,
              kind: 'shell_open',
              memberId: null,
              createdAt: new Date(0),
              payload: JSON.stringify({ id, workId: `w-${id}`, callId: null }),
            })),
      } as unknown as RunKindRowsCache,
      reaper,
      { getById: async () => ({ id: RUN, teamId: null }) } as unknown as RunDao,
    );
    return {
      shells,
      reaper,
      listed: async () => (await shells.read(RUN)).shells.map(({ id }) => id),
      targets: async (id: string): Promise<number[]> =>
        (await shells.stopTargets({ id: RUN }, 'fresh'))?.find(
          ({ callId }) => callId === id,
        )?.pids ?? [],
    };
  }

  const commandOf = async (pid: number): Promise<PlainProcess | undefined> =>
    (await liveProcesses()).find((row) => row.pid === pid);

  it.each(['recorded', 'unrecorded'] as const)(
    'ends that command alone, though another begins with the same 120 characters (%s)',
    async (recorded) => {
      const a = { id: 'a', text: inFolder('1') };
      const b = { id: 'b', text: inFolder('2') };
      expect(a.text.slice(0, 120)).toBe(b.text.slice(0, 120));
      const { shells, listed, targets } = await start([a, b], recorded);
      const [ofA] = await sleepsOf('1');
      const [ofB] = await sleepsOf('2');

      const named = await targets('a');
      expect(named).toContain(ofA);
      expect(named).not.toContain(ofB);
      expect(await shells.kill(RUN, 'a', named)).toEqual({
        killed: true,
        reason: null,
      });

      expect(await commandOf(ofA!)).toBeUndefined();
      expect(await commandOf(ofB!)).toBeDefined();
      expect(await listed()).toEqual(['b']);
      expect(await targets('b')).toContain(ofB);
    },
    30_000,
  );

  it.each(['recorded', 'unrecorded'] as const)(
    'takes a command off the list once a button that names its process has ended it, and leaves the other (%s)',
    async (recorded) => {
      const { shells, reaper, listed, targets } = await start(
        [
          { id: 'a', text: inFolder('1') },
          { id: 'b', text: inFolder('2') },
        ],
        recorded,
      );
      const [ofA] = await sleepsOf('1');
      const { ppid: top } = (await commandOf(ofA!))!;
      const startedAt = (await commandOf(top))!.startedAt!;
      expect(await targets('a')).toContain(top);

      await shells.closingEnded(
        RUN,
        [top],
        () => reaper.stopRecorded(RUN, [{ pid: top, startedAt }]),
        ({ stopped }) => stopped.length > 0,
      );

      expect(await sleepsOf('1')).toHaveLength(0);
      expect(await sleepsOf('2')).toHaveLength(1);
      expect(await listed()).toEqual(['b']);
    },
    30_000,
  );

  it('ends that command alone, though the whole of it begins another', async () => {
    const text = `cd "${folder}" && sleep ${seconds('1')}`;
    const { shells } = await start(
      [
        { id: 'a', text },
        { id: 'b', text: `${text} && sleep 1` },
      ],
      'unrecorded',
    );
    expect(await sleepsOf('1')).toHaveLength(2);

    expect((await shells.kill(RUN, 'a')).killed).toBe(true);

    expect(await sleepsOf('1')).toHaveLength(1);
    expect((await shells.kill(RUN, 'b')).killed).toBe(true);
    expect(await sleepsOf('1')).toHaveLength(0);
  }, 30_000);

  it.each(['recorded', 'unrecorded'] as const)(
    'ends neither of two commands written the same that it cannot tell apart, and says so (%s)',
    async (recorded) => {
      const text = inFolder('1');
      const { shells, listed, targets } = await start(
        [
          { id: 'a', text },
          { id: 'b', text },
        ],
        recorded,
      );

      expect(await targets('a')).toEqual([]);
      expect(await shells.kill(RUN, 'a')).toEqual({
        killed: false,
        reason: expect.stringContaining('reads the same'),
      });

      expect(await sleepsOf('1')).toHaveLength(2);
      expect(await listed()).toEqual(['a', 'b']);
    },
    30_000,
  );

  it('keeps a background command and the one the agent waits on in its own process group apart, both ways', async () => {
    const { shells, listed } = await start(
      [
        { id: 'bg', text: inFolder('1') },
        { id: 'bg-2', text: inFolder('2') },
        { id: 'waited', text: inFolder('3'), waited: true },
      ],
      'recorded',
    );

    expect((await shells.kill(RUN, 'bg')).killed).toBe(true);
    expect(await sleepsOf('1')).toHaveLength(0);
    expect(await sleepsOf('2')).toHaveLength(1);
    expect(await sleepsOf('3')).toHaveLength(1);

    expect((await shells.kill(RUN, 'waited')).killed).toBe(true);
    await vi.waitFor(async () => expect(await sleepsOf('3')).toHaveLength(0));
    expect(await sleepsOf('2')).toHaveLength(1);
    expect(registry.processRoots(RUN)).toHaveLength(1);
    expect(await listed()).toEqual(['bg-2']);
  }, 30_000);
});
