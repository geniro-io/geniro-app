import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeEntityManager } from '../__tests__/fake-entity-manager';
import { NO_CALL_INDEX } from '../__tests__/no-call-index';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type { AgentEventBus } from './agent-events.bus';
import type { AgentSessionRegistry } from './agent-session.registry';
import type { ChatService } from './chat.service';
import { ChatShellsService } from './chat-shells.service';
import type { ItemSeqAllocator } from './item-seq.allocator';
import type { RunKindRowsCache } from './run-kind-rows.cache';
import { RunProcessAttribution } from './run-process-attribution.service';
import { RunProcessReaper } from './run-process-reaper.service';

/**
 * The machine, faked at the two module seams `kill` reads it through — the
 * process table and the signals. Nothing here may signal a real process: this
 * suite runs beside whatever else the developer has open, and
 * `pidsRunningCommand` matches a command inside a longer line, so a needle that
 * escaped would not stop at the fixtures.
 *
 * `pidsRunningCommand` itself is the REAL one, because it is the whole of what
 * decides which pids a press reaches — faking it would leave every assertion
 * below describing the fake.
 */
const machine = vi.hoisted(() => ({
  processes: [] as {
    pid: number;
    ppid: number;
    args: string;
    pgid?: number;
    startedAt?: number;
    /** The run whose tag its environment carries. */
    run?: string;
  }[],
  signals: [] as { pid: number | undefined; signal: string }[],
  unreadable: false,
  isBroken: false,
  /** Only the plain listing fails: the run's reading was taken first. */
  plainUnreadable: false,
  /** Pids whose start time reads differently by the signal: reused since the reading. */
  reused: [] as number[],
}));

const OWNER = 'owner-test';
const DAEMON_PID = 9999;

function plainRows() {
  return machine.processes.map((row) => ({
    pid: row.pid,
    ppid: row.ppid,
    args: row.args,
    pgid: row.pgid ?? row.pid,
    uid: 501,
    tty: null,
    startedAt: row.startedAt ?? 0,
  }));
}

function envOf(run: string | undefined): string {
  return run === undefined
    ? 'HOME=/Users/me'
    : `HOME=/Users/me GENIRO_RUN_ID=${run} GENIRO_RUN_OWNER=${OWNER}`;
}

/** The real reaper over the real attribution, reading the faked machine. */
function machineReaper(roots: readonly number[]): RunProcessReaper {
  const attribution = new RunProcessAttribution(OWNER, {
    scan: async () =>
      machine.unreadable
        ? null
        : plainRows().map((row, i) => ({
            ...row,
            env: envOf(machine.processes[i]?.run),
          })),
    selfPid: DAEMON_PID,
    uid: 501,
  });
  return new RunProcessReaper(attribution, {
    processRoots: () => roots,
    listUsage: async () =>
      machine.unreadable
        ? null
        : plainRows().map((row) => ({
            ...row,
            cpuPercent: 0,
            rssBytes: 0,
            elapsedSeconds: null,
            comm: null,
          })),
    uid: 501,
    selfPid: DAEMON_PID,
    signal: (pid, signal) => {
      machine.signals.push({ pid, signal });
    },
    startTimes: async (pids) =>
      new Map(
        plainRows()
          .filter((row) => pids.includes(row.pid))
          .map((row) => [
            row.pid,
            machine.reused.includes(row.pid)
              ? row.startedAt + 60_000
              : row.startedAt,
          ]),
      ),
    wait: async () => undefined,
    logger: { log: () => undefined, warn: () => undefined },
  });
}

vi.mock('../utils/process-descendants', async (importActual) => ({
  ...(await importActual<object>()),
  listProcesses: async () => machine.processes,
}));

vi.mock('../utils/run-process-scan', async (importActual) => ({
  ...(await importActual<object>()),
  scanPlainTable: async () => {
    if (machine.isBroken) {
      throw new Error('ps failed');
    }
    return machine.unreadable || machine.plainUnreadable ? null : plainRows();
  },
}));

vi.mock('../utils/kill-tree', async (importActual) => ({
  ...(await importActual<object>()),
  killProcessGroup: (pid: number | undefined, signal: string) => {
    machine.signals.push({ pid, signal });
  },
}));

interface Row {
  seq: number;
  kind: string;
  payload: string;
  memberId: string | null;
  createdAt: Date;
}

function lifecycle(
  seq: number,
  kind: 'shell_open' | 'shell_info',
  id: string,
  memberId: string | null = null,
  callId: string | null = null,
): Row {
  return {
    seq,
    kind,
    payload: JSON.stringify({ id, workId: `w-${id}`, callId }),
    memberId,
    createdAt: new Date(seq * 1000),
  };
}

/** Every row `close` wrote — the `shell_info` a killed command owes. */
interface WrittenRow {
  runId: string;
  memberId: string | null;
  seq: number;
  kind: string;
  payload: unknown;
}

function service(
  rows: Row[],
  calls: {
    id: string;
    command?: string;
    name?: string;
    parentToolUseId?: string;
  }[],
  live: {
    /** Calls the CLI has already answered — a `tool_result` row exists. */
    answered?: string[];
    /** The pids of this run's live CLI processes. */
    roots?: number[];
    /**
     * The pids the session recorded running each call's command; a call
     * absent here is one no live process reports running.
     */
    recorded?: Record<string, number[]>;
    /** Whole groups, where a test needs more than one member or a dead leader. */
    recordedGroups?: Record<
      string,
      { pgid: number; members: { pid: number; startedAt: number }[] }[]
    >;
  } = {},
): {
  service: ChatShellsService;
  asked: string[][];
  written: WrittenRow[];
  published: WrittenRow[];
  uncounted: { runId: string; workId: string | null }[];
} {
  const asked: string[][] = [];
  const written: WrittenRow[] = [];
  const published: WrittenRow[] = [];
  const itemDao = {
    toolCallsByIds: async (_runId: string, ids: readonly string[]) => {
      asked.push([...ids]);
      return calls
        .filter((call) => ids.includes(call.id))
        .map((call) => ({
          payload: JSON.stringify({
            id: call.id,
            name: call.name ?? 'Bash',
            ...(call.command === undefined
              ? {}
              : { input: { command: call.command } }),
            ...(call.parentToolUseId === undefined
              ? {}
              : { parentToolUseId: call.parentToolUseId }),
          }),
          // Filed where the shell it launched was: a call and its shell are
          // the same conversation's rows.
          memberId:
            rows.find(
              (row) =>
                (JSON.parse(row.payload) as { id?: string }).id === call.id,
            )?.memberId ?? null,
          createdAt: new Date(0),
        }));
    },
    // The foreground arm's read: the call and, when answered, its reply.
    rowsByPayloadId: async (
      _runId: string,
      _kinds: readonly string[],
      ids: readonly string[],
    ) => [
      ...calls
        .filter((call) => ids.includes(call.id))
        .map((call) => ({
          kind: 'tool_call',
          payload: JSON.stringify({
            id: call.id,
            name: call.name ?? 'Bash',
            ...(call.command === undefined
              ? {}
              : { input: { command: call.command } }),
          }),
        })),
      ...(live.answered ?? [])
        .filter((id) => ids.includes(id))
        .map((id) => ({
          kind: 'tool_result',
          payload: JSON.stringify({ id, result: 'done' }),
        })),
    ],
    openToolCallsOf: async () =>
      calls
        .filter((call) => !(live.answered ?? []).includes(call.id))
        .map((call) => ({
          kind: 'tool_call',
          payload: JSON.stringify({ id: call.id }),
        })),
    // What `persistItemAndEmit` writes through — the real helper runs, so the
    // close is pinned as the row it actually stores rather than as a call to a
    // doubled `close`.
    create: async (row: WrittenRow & { payload: string }) => {
      written.push({ ...row, payload: JSON.parse(row.payload) });
      return { id: `item-${written.length}`, createdAt: new Date(0) };
    },
  } as unknown as ItemDao;
  const bus = {
    publish: ({ item }: { item: WrittenRow }) => {
      published.push(item);
    },
    announceRowWritten: () => undefined,
  } as unknown as AgentEventBus;
  const seqs = {
    reserve: async () => 99,
    settle: () => undefined,
  } as unknown as ItemSeqAllocator;
  const uncounted: {
    runId: string;
    workId: string | null;
    memberId: string | null;
  }[] = [];
  const chats = {
    noteShellClosed: (
      runId: string,
      workId: string | null,
      memberId: string | null,
    ) => {
      uncounted.push({ runId, workId, memberId });
    },
  } as unknown as ChatService;
  const shells = new ChatShellsService(
    fakeEntityManager(),
    itemDao,
    bus,
    seqs,
    chats,
    {
      processRoots: () =>
        (live.roots ?? []).map((pid) => ({
          key: 'run-1',
          agent: 'codex',
          cwd: '/work',
          pid,
        })),
      recordedGroupsOf: (_runId: string, callId: string) =>
        live.recordedGroups?.[callId] ??
        live.recorded?.[callId]?.map((pid) => ({
          pgid: pid,
          members: [{ pid, startedAt: 0 }],
        })) ??
        null,
    } as unknown as AgentSessionRegistry,
    NO_CALL_INDEX,
    {
      rowsOf: async (
        _runId: string,
        kinds: readonly string[],
        atLeast: unknown,
      ) => {
        expect([kinds, atLeast]).toEqual([
          ['shell_open', 'shell_info'],
          'fresh',
        ]);
        return rows;
      },
    } as unknown as RunKindRowsCache,
    machineReaper(live.roots ?? []),
    {
      getById: async (id: string) => ({ id, teamId: null }),
    } as unknown as RunDao,
  );
  const kill = shells.kill.bind(shells);
  // Whatever a Stop signals, the reading before it had named.
  shells.kill = async (runId, callId, listed) => {
    const named = (await shells.stopTargets({ id: runId }))?.find(
      (target) => target.callId === callId,
    );
    const before = machine.signals.length;
    const answer = await kill(runId, callId, listed);
    expect(named?.pids ?? []).toEqual(
      expect.arrayContaining(
        machine.signals.slice(before).map(({ pid }) => pid),
      ),
    );
    return answer;
  };
  return {
    service: shells,
    asked,
    written,
    published,
    uncounted,
  };
}

beforeEach(() => {
  machine.processes = [];
  machine.signals = [];
  machine.unreadable = false;
  machine.plainUnreadable = false;
  machine.isBroken = false;
  machine.reused = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ChatShellsService', () => {
  it('answers the commands still running over the WHOLE conversation', async () => {
    // The point of the route. The renderer folds the same list from the loaded
    // transcript window, so a command detached before it drops off the list
    // while the run keeps counting it — the reported `working` badge over an
    // empty shelf. Here the open row sits at seq 1 of a conversation whose
    // newest rows are thousands later, which is exactly the case a client fold
    // cannot reach.
    const { service: svc } = service(
      [
        lifecycle(1, 'shell_open', 'call-old'),
        lifecycle(2, 'shell_open', 'call-closed'),
        lifecycle(3, 'shell_info', 'call-closed'),
      ],
      [
        { id: 'call-old', command: 'pnpm dev' },
        { id: 'call-closed', command: 'pnpm build' },
      ],
    );

    const answer = await svc.read('run-1');

    expect(answer.shells).toEqual([
      {
        id: 'call-old',
        command: 'pnpm dev',
        memberId: null,
        callId: null,
        startedAt: 1000,
      },
    ]);
  });

  it('asks for the words of the OPEN commands alone', async () => {
    // The join is addressed, never scanned: the thread this was measured on
    // holds thousands of tool calls and, at the moment of the report, one open
    // command. A scan would read the whole run to answer about one row.
    const { service: svc, asked } = service(
      [
        lifecycle(1, 'shell_open', 'a'),
        lifecycle(2, 'shell_open', 'b'),
        lifecycle(3, 'shell_info', 'b'),
      ],
      [{ id: 'a', command: 'sleep 300' }],
    );

    await svc.read('run-1');

    expect(asked).toEqual([['a']]);
  });

  it('keeps a command whose call it could not read, named by its id', async () => {
    // It is still RUNNING. Dropping it would put the badge's count back over
    // the list, which is the whole defect this answers — so an unreadable call
    // costs the words and never the row.
    const { service: svc } = service([lifecycle(1, 'shell_open', 'ghost')], []);

    const answer = await svc.read('run-1');

    expect(answer.shells).toEqual([
      {
        id: 'ghost',
        command: 'ghost',
        memberId: null,
        callId: null,
        startedAt: 1000,
      },
    ]);
  });

  it('carries the team NODE that started it', async () => {
    // The shelf labels a team's rows by agent, and that is the only place
    // the question arises — a 1:1 chat writes null here.
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'c', 'qa')],
      [{ id: 'c', command: 'pnpm test' }],
    );

    const answer = await svc.read('run-1');

    expect(answer.shells[0]?.memberId).toBe('qa');
  });

  it('leaves out a command a DELEGATE started — the list is the agent’s own', async () => {
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'own'), lifecycle(2, 'shell_open', 'sub')],
      [
        { id: 'own', command: 'pnpm dev' },
        { id: 'sub', command: 'pnpm build', parentToolUseId: 'toolu_task' },
      ],
    );

    const answer = await svc.read('run-1');

    expect(answer.shells.map((shell) => shell.id)).toEqual(['own']);
  });

  it('carries the agent CALL whose turn started it', async () => {
    // A member called several times files each command under its conversation,
    // and a command started above the loaded window has no other row to say
    // which one.
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'c', 'qa', 'call-7')],
      [{ id: 'c', command: 'pnpm test' }],
    );

    const answer = await svc.read('run-1');

    expect(answer.shells[0]?.callId).toBe('call-7');
  });

  it('answers nothing for a run whose commands have all finished', async () => {
    const { service: svc, asked } = service(
      [lifecycle(1, 'shell_open', 'a'), lifecycle(2, 'shell_info', 'a')],
      [{ id: 'a', command: 'ls' }],
    );

    const answer = await svc.read('run-1');

    expect(answer.shells).toEqual([]);
    // …and it does not go looking for words it has no rows to attach them to.
    expect(asked).toEqual([]);
  });
});

describe('ChatShellsService.stopTargets', () => {
  it('finds a command the agent waits on inside the CLI’s own process group, with the group a program of it leads', async () => {
    machine.processes = [
      { pid: 100, ppid: 1, pgid: 100, args: 'claude' },
      { pid: 101, ppid: 100, pgid: 100, args: 'node /mcp/server.js' },
      { pid: 102, ppid: 100, pgid: 100, args: '/bin/zsh -c pnpm preview' },
      { pid: 103, ppid: 102, pgid: 103, args: 'pnpm preview' },
      { pid: 104, ppid: 1, pgid: 103, args: 'chrome --headless' },
    ];
    const { service: svc } = service(
      [],
      [{ id: 'call-fg', command: 'pnpm preview' }],
      { roots: [100] },
    );

    expect(await svc.stopTargets({ id: 'run-1' })).toEqual([
      { callId: 'call-fg', pids: [102, 103, 104], ownPids: [102, 103, 104] },
    ]);
    expect(machine.signals).toEqual([]);
  });

  it('names under each of two commands recorded in the same processes only its own', async () => {
    machine.processes = [
      { pid: 41, ppid: 1, args: 'node shop.js' },
      { pid: 42, ppid: 1, args: 'node admin.js' },
    ];
    const { service: svc } = service(
      [
        lifecycle(1, 'shell_open', 'shop'),
        lifecycle(2, 'shell_open', 'admin'),
        lifecycle(3, 'shell_open', 'gone'),
      ],
      [
        { id: 'shop', command: 'node shop.js' },
        { id: 'admin', command: 'node admin.js' },
        { id: 'gone', command: 'node gone.js' },
      ],
      {
        answered: ['shop', 'admin', 'gone'],
        recorded: { shop: [41, 42], admin: [41, 42] },
      },
    );

    expect(await svc.stopTargets({ id: 'run-1' })).toEqual([
      { callId: 'shop', pids: [41], ownPids: [41] },
      { callId: 'admin', pids: [42], ownPids: [42] },
    ]);
  });

  it('tells apart by their whole text commands that begin alike, and names nothing for two written the same', async () => {
    const folder = `/work/${'long-'.repeat(40)}`;
    const run = (name: string): string =>
      `cd "${folder}" && node serve.js --name ${name}`;
    machine.processes = [
      { pid: 41, ppid: 1, args: `/bin/zsh -c eval '${run('shop')}'` },
      { pid: 42, ppid: 41, args: 'node serve.js --name shop' },
      { pid: 51, ppid: 1, args: 'node serve.js --name admin' },
      { pid: 61, ppid: 1, args: 'node serve.js --name twin' },
      { pid: 62, ppid: 1, args: 'node serve.js --name twin' },
    ];
    const ids = ['shop', 'admin', 'twin-1', 'twin-2'];
    const all = [41, 42, 51, 61, 62];
    const { service: svc } = service(
      ids.map((id, index) => lifecycle(index + 1, 'shell_open', id)),
      ids.map((id) => ({ id, command: run(id.replace(/-\d$/, '')) })),
      {
        answered: ids,
        recorded: Object.fromEntries(ids.map((id) => [id, all])),
      },
    );

    expect(await svc.stopTargets({ id: 'run-1' })).toEqual([
      { callId: 'shop', pids: [41, 42], ownPids: [41, 42] },
      { callId: 'admin', pids: [51], ownPids: [51] },
    ]);
  });
});

describe('ChatShellsService.stopTargets, commands one of which begins the other', () => {
  it.each([
    ['--port 3000', '--port 30001'],
    ['--port 3000', '--port 3000 --open'],
  ])('names each by its own process: %s and %s', async (short, long) => {
    const folder = `/work/${'long-'.repeat(40)}`;
    const run = (flags: string): string =>
      `cd "${folder}" && node serve.js ${flags}`;
    machine.processes = [
      { pid: 41, ppid: 1, args: `/bin/zsh -c eval '${run(short)}'` },
      { pid: 42, ppid: 41, args: `node serve.js ${short}` },
      { pid: 51, ppid: 1, args: `/bin/zsh -c eval '${run(long)}'` },
      { pid: 52, ppid: 51, args: `node serve.js ${long}` },
    ];
    const all = [41, 42, 51, 52];
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'short'), lifecycle(2, 'shell_open', 'long')],
      [
        { id: 'short', command: run(short) },
        { id: 'long', command: run(long) },
      ],
      { answered: ['short', 'long'], recorded: { short: all, long: all } },
    );

    expect(await svc.stopTargets({ id: 'run-1' })).toEqual([
      { callId: 'short', pids: [41, 42], ownPids: [41, 42] },
      { callId: 'long', pids: [51, 52], ownPids: [51, 52] },
    ]);
  });
});

describe('ChatShellsService.stopTargets, over a table it cannot read', () => {
  it.each(['plainUnreadable', 'unreadable'] as const)(
    'says it does not know, never that nothing runs: %s',
    async (failure) => {
      machine.processes = [
        { pid: 101, ppid: 100, args: 'node server.js', run: 'run-1' },
      ];
      const { service: svc } = service(
        [],
        [{ id: 'fg', command: 'node server.js' }],
        { roots: [100] },
      );
      machine[failure] = true;
      expect(await svc.stopTargets({ id: 'run-1' })).toBeNull();
    },
  );
});

describe('ChatShellsService.kill, held to what its question listed', () => {
  const waited = (): ReturnType<typeof service> =>
    service([], [{ id: 'fg', command: 'node server.js' }], { roots: [100] });
  const detached = (): ReturnType<typeof service> =>
    service(
      [lifecycle(1, 'shell_open', 'bg')],
      [{ id: 'bg', command: 'node server.js' }],
      { answered: ['bg'] },
    );

  beforeEach(() => {
    machine.processes = [
      { pid: 100, ppid: 1, pgid: 100, args: 'codex' },
      { pid: 101, ppid: 100, args: 'node server.js', run: 'run-1' },
      { pid: 102, ppid: 101, args: 'node worker.js', run: 'run-1' },
    ];
  });

  it.each([
    ['a command the agent waits on', waited, 'fg'],
    ['a detached command', detached, 'bg'],
  ])(
    'ends nothing of %s that the user was not shown, and what the shown started with them',
    async (_what, build, callId) => {
      const { service: svc, written } = build();
      const refused = await svc.kill('run-1', callId, [55]);
      expect(refused.killed).toBe(false);
      expect(refused.reason).toContain('not listed');
      expect([machine.signals, written]).toEqual([[], []]);

      expect((await svc.kill('run-1', callId, [101])).killed).toBe(true);
      expect(machine.signals.map(({ pid }) => pid)).toEqual(
        expect.arrayContaining([101, 102]),
      );
    },
  );
});

describe('ChatShellsService.kill', () => {
  /** A detached command's launch, answered at once — claude's and cursor's. */
  const LAUNCH_ANSWERED = { answered: ['call-1'] };

  it('SIGTERMs the run’s processes running that command and what they started, then SIGKILLs', async () => {
    // Every pid of the wrapper and its command, each re-confirmed by its start
    // time: a CLI wraps what it runs, so one command is routinely two rows —
    // here the zsh preamble cursor puts in front of it and the command itself.
    machine.processes = [
      { pid: 41, ppid: 1, args: '/bin/zsh -lc -- pnpm dev', run: 'run-1' },
      { pid: 42, ppid: 41, args: 'pnpm dev' },
      { pid: 43, ppid: 1, args: 'pnpm build', run: 'run-1' },
    ];
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    const answer = await svc.kill('run-1', 'call-1');

    expect(answer).toEqual({ killed: true, reason: null });
    // Asked to stop before being made to — the courtesy every other kill path
    // here extends, since a `pnpm dev` holds children and writes files.
    expect(machine.signals).toEqual([
      { pid: 41, signal: 'SIGTERM' },
      { pid: 42, signal: 'SIGTERM' },
      { pid: 41, signal: 'SIGKILL' },
      { pid: 42, signal: 'SIGKILL' },
    ]);
  });

  it('never signals a process written alike that is not the run’s own, and keeps the row', async () => {
    // The twin a Stop once killed: with no recorded group it matched the
    // command's text across the whole machine — the user's own `pnpm dev` in
    // a terminal, another thread's.
    machine.processes = [
      { pid: 42, ppid: 1, args: 'pnpm dev' },
      { pid: 52, ppid: 1, args: 'pnpm dev', run: 'run-2' },
      { pid: 60, ppid: 1, args: 'node server.js', run: 'run-1' },
    ];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    const answer = await svc.kill('run-1', 'call-1');

    expect(machine.signals).toEqual([]);
    expect(answer).toEqual({
      killed: false,
      reason:
        'geniro could not confirm that the process running this command is this chat’s own, so it stopped nothing — ask the agent to stop it',
    });
    expect(written).toEqual([]);
  });

  it('never signals a confirmed process whose pid names another process by the signal', async () => {
    machine.processes = [{ pid: 42, ppid: 1, args: 'pnpm dev', run: 'run-1' }];
    machine.reused = [42];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    const answer = await svc.kill('run-1', 'call-1');

    expect(machine.signals).toEqual([]);
    expect(answer.killed).toBe(false);
    expect(written).toEqual([]);
  });

  it('never stops a sibling background command through one line of a script', async () => {
    machine.processes = [
      { pid: 41, ppid: 1, args: 'pnpm dev', run: 'run-1' },
      { pid: 51, ppid: 1, args: 'pnpm dev', run: 'run-1' },
    ];
    const { service: svc } = service(
      [
        lifecycle(1, 'shell_open', 'call-1'),
        lifecycle(2, 'shell_open', 'call-2'),
      ],
      [
        { id: 'call-1', command: 'cd web && pnpm dev' },
        { id: 'call-2', command: 'cd api && pnpm dev' },
      ],
      { answered: ['call-1', 'call-2'] },
    );

    const answer = await svc.kill('run-1', 'call-1');

    expect(machine.signals).toEqual([]);
    expect(answer.reason).toContain('cannot tell which processes are whose');
  });

  it('leaves a command that begins like the one pressed, which is already over, and takes that one off the list', async () => {
    const run = (name: string): string =>
      `cd "/work/${'long-'.repeat(30)}" && node ${name}.js`;
    machine.processes = [
      { pid: 51, ppid: 1, args: `/bin/sh -c ${run('admin')}`, run: 'run-1' },
      { pid: 52, ppid: 51, args: 'node admin.js' },
    ];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'shop'), lifecycle(2, 'shell_open', 'admin')],
      [
        { id: 'shop', command: run('shop') },
        { id: 'admin', command: run('admin') },
      ],
      { answered: ['shop', 'admin'] },
    );

    const answer = await svc.kill('run-1', 'shop');

    expect(answer.reason).toContain('already stopped');
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ id: 'shop' }),
      }),
    ]);
  });

  const twoServers = (command: string, other: string, recorded = {}) =>
    service(
      [
        lifecycle(1, 'shell_open', 'logged'),
        lifecycle(2, 'shell_open', 'bare'),
      ],
      [
        { id: 'logged', command },
        { id: 'bare', command: other },
      ],
      { answered: ['logged', 'bare'], recorded },
    );

  it.each([
    ['nothing recorded', {}, ['bare', 'logged']],
    ['both groups recorded for the one pressed', { bare: [41, 51] }, ['bare']],
    [
      'both recorded for both',
      { logged: [41, 51], bare: [41, 51] },
      ['bare', 'logged'],
    ],
  ])(
    'ends neither of two commands that leave the same line once their shells are gone, and keeps both rows: %s',
    async (_how, recorded, pressed) => {
      machine.processes = [
        { pid: 41, ppid: 1, args: 'node serve.js', run: 'run-1' },
        { pid: 51, ppid: 1, args: 'node serve.js', run: 'run-1' },
      ];
      const { service: svc, written } = twoServers(
        'node serve.js > first.log',
        'node serve.js',
        recorded,
      );

      expect(await svc.stopTargets({ id: 'run-1' })).toEqual([]);
      for (const id of pressed) {
        expect(await svc.kill('run-1', id)).toEqual({
          killed: false,
          reason: expect.stringContaining('cannot tell which'),
        });
      }
      expect([machine.signals, written]).toEqual([[], []]);
    },
  );

  it('ends the command its session recorded, though another open one is written as what is left of it', async () => {
    machine.processes = [
      { pid: 41, ppid: 1, args: 'node serve.js', run: 'run-1' },
    ];
    const { service: svc } = twoServers(
      'cd web && node serve.js > first.log',
      'node serve.js',
      { logged: [41] },
    );

    expect(await svc.kill('run-1', 'logged')).toEqual({
      killed: true,
      reason: null,
    });
    expect(machine.signals.map(({ pid }) => pid)).toEqual([41, 41]);
  });

  it('ends both processes one command left in the one group its session recorded', async () => {
    machine.processes = [
      { pid: 41, ppid: 1, pgid: 40, args: 'node worker.js' },
      { pid: 42, ppid: 1, pgid: 40, args: 'node worker.js' },
    ];
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'node worker.js & node worker.js &' }],
      {
        answered: ['call-1'],
        recordedGroups: {
          'call-1': [
            {
              pgid: 40,
              members: [41, 42].map((pid) => ({ pid, startedAt: 0 })),
            },
          ],
        },
      },
    );

    expect((await svc.kill('run-1', 'call-1')).killed).toBe(true);
    expect(new Set(machine.signals.map(({ pid }) => pid))).toEqual(
      new Set([41, 42]),
    );
  });

  it('keeps a command listed while a process recorded for it lives, though it reads as another’s alone', async () => {
    machine.processes = [
      { pid: 41, ppid: 1, args: 'node serve.js --open', run: 'run-1' },
    ];
    const { service: svc, written } = twoServers(
      'bash start.sh',
      'node serve.js --open',
      { logged: [41] },
    );

    const answer = await svc.kill('run-1', 'logged');

    expect(answer.killed).toBe(false);
    expect(answer.reason).toContain('cannot tell which');
    expect([machine.signals, written]).toEqual([[], []]);
  });

  it.each([
    [
      'it started another worker meanwhile',
      () => [{ pid: 43, ppid: 1, pgid: 41, args: 'node worker.js' }],
      true,
    ],
    [
      'a worker of a group of its own is left without its parent',
      () => [{ pid: 43, ppid: 1, args: 'node worker.js', run: 'run-1' }],
      true,
    ],
    ['the stop says it did not happen', () => [], false],
    [
      'the processes cannot be read afterwards',
      () => {
        machine.unreadable = true;
        return [];
      },
      true,
    ],
  ])(
    'keeps a command listed after a stop by pid when %s',
    async (_when, left, hasStopped) => {
      machine.processes = [
        { pid: 41, ppid: 1, args: '/bin/sh -c pnpm shop', run: 'run-1' },
        { pid: 42, ppid: 41, pgid: 41, args: 'node shop.js' },
      ];
      const { service: svc, written } = service(
        [lifecycle(1, 'shell_open', 'call-1')],
        [{ id: 'call-1', command: 'pnpm shop' }],
        LAUNCH_ANSWERED,
      );

      await svc.closingEnded(
        'run-1',
        [41],
        async () => {
          machine.processes = left();
        },
        () => hasStopped,
      );

      expect(written).toEqual([]);
    },
  );

  it('answers a stop that was done, though what it left cannot be checked', async () => {
    machine.processes = [
      { pid: 41, ppid: 1, args: '/bin/sh -c pnpm shop', run: 'run-1' },
    ];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm shop' }],
      LAUNCH_ANSWERED,
    );

    const answer = await svc.closingEnded(
      'run-1',
      [41],
      async () => {
        machine.processes = [];
        machine.isBroken = true;
        return 'stopped';
      },
      () => true,
    );

    expect([answer, written]).toEqual(['stopped', []]);
  });

  it.each([
    ['all of it is gone', [51, 52], ['call-1']],
    ['part of it still runs', [42, 51, 52], []],
    ['another command ended by itself meanwhile', [], ['call-1']],
  ])(
    'after a stop by pid, when %s, closes exactly the command it ended',
    async (_when, left, closed) => {
      machine.processes = [
        { pid: 41, ppid: 1, args: '/bin/sh -c pnpm shop', run: 'run-1' },
        { pid: 42, ppid: 41, args: 'node shop.js' },
        { pid: 51, ppid: 1, args: '/bin/sh -c pnpm admin', run: 'run-1' },
        { pid: 52, ppid: 51, args: 'node admin.js' },
      ];
      const { service: svc, written } = service(
        [
          lifecycle(1, 'shell_open', 'call-1'),
          lifecycle(2, 'shell_open', 'call-2'),
        ],
        [
          { id: 'call-1', command: 'pnpm shop' },
          { id: 'call-2', command: 'pnpm admin' },
        ],
        { answered: ['call-1', 'call-2'] },
      );

      await svc.closingEnded(
        'run-1',
        [41],
        async () => {
          machine.processes = machine.processes.filter(({ pid }) =>
            left.includes(pid),
          );
        },
        () => true,
      );

      expect(
        written.map(({ payload }) => (payload as { id: string }).id),
      ).toEqual(closed);
    },
  );

  it('stops nothing and keeps the row when the process table cannot be read', async () => {
    machine.processes = [{ pid: 42, ppid: 1, args: 'pnpm dev', run: 'run-1' }];
    machine.unreadable = true;
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    expect(await svc.kill('run-1', 'call-1')).toEqual({
      killed: false,
      reason: 'could not safely read the process table; try again',
    });
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([]);
  });

  it('keeps the row when the table cannot be read to tell a stopped command from an unconfirmed one', async () => {
    machine.processes = [{ pid: 42, ppid: 1, args: 'pnpm dev' }];
    machine.plainUnreadable = true;
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    expect(await svc.kill('run-1', 'call-1')).toEqual({
      killed: false,
      reason: 'could not safely read the process table; try again',
    });
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([]);
  });

  it('stops only the background command pressed, not one written alike that its session did not record', async () => {
    // Two `pnpm dev` the agent detached in different folders read the same in
    // the table; the live session recorded which processes each one runs in.
    machine.processes = [
      { pid: 41, ppid: 1, args: '/bin/zsh -c pnpm dev', run: 'run-1' },
      { pid: 42, ppid: 41, args: 'pnpm dev' },
      { pid: 51, ppid: 1, args: '/bin/zsh -c pnpm dev', run: 'run-1' },
      { pid: 52, ppid: 51, args: 'pnpm dev' },
    ];
    const { service: svc } = service(
      [
        lifecycle(1, 'shell_open', 'call-1'),
        lifecycle(2, 'shell_open', 'call-2'),
      ],
      [
        { id: 'call-1', command: 'pnpm dev' },
        { id: 'call-2', command: 'pnpm dev' },
      ],
      { answered: ['call-1', 'call-2'], recorded: { 'call-2': [51] } },
    );

    expect(await svc.kill('run-1', 'call-2')).toEqual({
      killed: true,
      reason: null,
    });
    expect(machine.signals.filter((s) => s.signal === 'SIGTERM')).toEqual([
      { pid: 51, signal: 'SIGTERM' },
      { pid: 52, signal: 'SIGTERM' },
    ]);
  });

  it('stops the recorded group of a command whose text is not in the table', async () => {
    // A heredoc: the wrapper takes the line over a descriptor, so nothing in
    // the table reads as what the agent wrote, and `Python` shows no tag. The
    // wrapper has gone too; the recorded member still anchors the group.
    machine.processes = [{ pid: 42, ppid: 1, pgid: 41, args: 'Python' }];
    const { service: svc } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: "python3 << 'PY'\nprint(1)\nPY" }],
      {
        answered: ['call-1'],
        recordedGroups: {
          'call-1': [{ pgid: 41, members: [{ pid: 42, startedAt: 0 }] }],
        },
      },
    );

    expect(await svc.kill('run-1', 'call-1')).toEqual({
      killed: true,
      reason: null,
    });
    expect(machine.signals).toEqual([
      { pid: 42, signal: 'SIGTERM' },
      { pid: 42, signal: 'SIGKILL' },
    ]);
  });

  it('stops none of a recorded group larger than a run can own', async () => {
    machine.processes = Array.from({ length: 251 }, (_, i) => ({
      pid: 1000 + i,
      ppid: 1,
      pgid: 1000,
      args: 'Python',
    }));
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: "python3 << 'PY'\nprint(1)\nPY" }],
      {
        answered: ['call-1'],
        recordedGroups: {
          'call-1': [{ pgid: 1000, members: [{ pid: 1000, startedAt: 0 }] }],
        },
      },
    );

    expect(await svc.kill('run-1', 'call-1')).toEqual({
      killed: false,
      reason: 'too many processes belong to this chat; stopped none',
    });
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([]);
  });

  it('never signals a recorded group whose member is another process by now', async () => {
    machine.processes = [
      { pid: 42, ppid: 1, pgid: 41, args: 'stranger', startedAt: 999_000 },
    ];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: "python3 << 'PY'\nprint(1)\nPY" }],
      {
        answered: ['call-1'],
        recordedGroups: {
          'call-1': [{ pgid: 41, members: [{ pid: 42, startedAt: 5_000 }] }],
        },
      },
    );

    expect(await svc.kill('run-1', 'call-1')).toEqual({
      killed: false,
      reason: expect.stringContaining('already stopped'),
    });
    expect(machine.signals).toEqual([]);
    expect(written).toHaveLength(1);
  });

  it('writes the close itself, since nothing else will', async () => {
    // The row that would have announced the ending is the CLI's own bracket,
    // and the CLI is gone. Without this the command would go on being listed
    // as running by the very fold that just killed it.
    machine.processes = [{ pid: 42, ppid: 1, args: 'pnpm dev', run: 'run-1' }];
    const {
      service: svc,
      written,
      published,
      uncounted,
    } = service(
      [lifecycle(1, 'shell_open', 'call-1', 'qa')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    await svc.kill('run-1', 'call-1');

    expect(written).toEqual([
      {
        runId: 'run-1',
        // The member that STARTED it, carried over from the open — a close filed
        // at the wrong member is the defect item 5 fixed one level up.
        memberId: 'qa',
        seq: 99,
        kind: 'shell_info',
        role: null,
        payload: {
          id: 'call-1',
          // The CLI's own handle, carried from the open so this close is the
          // same shape every other one has — `shell-activity.ts` matches by
          // call, ELSE by this.
          workId: 'w-call-1',
          killedByUser: true,
        },
        searchText: expect.anything(),
        inCall: '',
      },
    ]);
    // Persist THEN emit, so a reconnecting client replays a durable row.
    expect(published).toHaveLength(1);
    // And the run's LIVE count comes down with it. Nothing else will bring it
    // down: the count is kept off the CLI's own brackets and the CLI already
    // answered this command's launch, so without this the badge reads
    // `working · waiting on background work` for the rest of the session.
    // Under the member that opened it: the count is keyed by member and work id.
    expect(uncounted).toEqual([
      { runId: 'run-1', workId: 'w-call-1', memberId: 'qa' },
    ]);
  });

  it('takes a row off the list when the machine says it already stopped', async () => {
    // The transcript says open and `ps` says otherwise — a command that died
    // with no one to write its close. Recording it is the useful answer, and it
    // is what takes the row off the list.
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
      LAUNCH_ANSWERED,
    );

    const answer = await svc.kill('run-1', 'call-1');

    expect(answer.killed).toBe(false);
    expect(answer.reason).toContain('already stopped');
    expect(machine.signals).toEqual([]);
    expect(written).toHaveLength(1);
  });

  it('signals NOTHING for a command this run never had open', async () => {
    // The list a user pressed from is a snapshot, so a command that finished on
    // its own between the render and the press is the ordinary race — and a
    // command from ANOTHER conversation must never be reachable by id alone,
    // which is what makes this the load-bearing half.
    machine.processes = [{ pid: 42, ppid: 1, args: 'pnpm dev' }];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'call-1')],
      [{ id: 'call-1', command: 'pnpm dev' }],
    );

    const answer = await svc.kill('run-1', 'someone-elses-call');

    expect(answer).toEqual({
      killed: false,
      reason: 'that command is no longer running',
    });
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([]);
  });

  it('REFUSES a command whose call could not be read, rather than guessing', async () => {
    // Such a row is DRAWN under its id, because it is still running and the
    // count would otherwise outrun the list. An id is not a command, so
    // signalling on one can only hit by accident, and
    // what it hits is somebody else's process. Here `ghost --serve` is exactly
    // that accident: a process the row has nothing to do with, which a fold
    // that let the display fallback through to the kill would have killed.
    machine.processes = [{ pid: 42, ppid: 1, args: 'ghost --serve' }];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'ghost')],
      [],
    );

    const answer = await svc.kill('run-1', 'ghost');

    expect(machine.signals).toEqual([]);
    expect(answer.killed).toBe(false);
    expect(answer.reason).toContain('cannot tell which process');
    // And the row STAYS: it is still running, so writing its close would take
    // it off a list it belongs on.
    expect(written).toEqual([]);
  });

  it('stops a shell whose call is still unanswered inside the run, as a foreground one', async () => {
    // codex keeps a background terminal's call open until the command exits,
    // and its written `/bin/zsh -lc '…'` is exec'd away: matched as a detached
    // command across the table it found nothing and said "already stopped"
    // over a server that ran on.
    vi.useFakeTimers();
    machine.processes = [
      { pid: 100, ppid: 1, args: 'codex app-server' },
      { pid: 102, ppid: 100, args: 'node /opt/homebrew/bin/pnpm dev' },
      { pid: 200, ppid: 1, args: 'node /opt/homebrew/bin/pnpm dev' },
    ];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'exec-1')],
      [{ id: 'exec-1', command: "/bin/zsh -lc 'pnpm dev'" }],
      { roots: [100] },
    );

    const answer = await svc.kill('run-1', 'exec-1');

    expect(answer).toEqual({ killed: true, reason: null });
    expect(machine.signals).toEqual([{ pid: 102, signal: 'SIGTERM' }]);
    // codex completes the item once its command exits, which closes the row.
    expect(written).toEqual([]);
  });

  it('stops only the codex shell pressed, not a sibling started alike in another folder', async () => {
    // Both read `/bin/zsh -lc 'pnpm dev'` — codex passes the folder apart —
    // and zsh exec'd both into `node …/pnpm dev`.
    machine.processes = [
      { pid: 100, ppid: 1, args: 'codex app-server' },
      { pid: 102, ppid: 100, args: 'node /opt/homebrew/bin/pnpm dev' },
      { pid: 103, ppid: 102, args: 'node vite' },
      { pid: 202, ppid: 100, args: 'node /opt/homebrew/bin/pnpm dev' },
    ];
    const { service: svc } = service(
      [
        lifecycle(1, 'shell_open', 'exec-1'),
        lifecycle(2, 'shell_open', 'exec-2'),
      ],
      [
        { id: 'exec-1', command: "/bin/zsh -lc 'pnpm dev'" },
        { id: 'exec-2', command: "/bin/zsh -lc 'pnpm dev'" },
      ],
      { roots: [100], recorded: { 'exec-1': [102], 'exec-2': [202] } },
    );

    expect(await svc.kill('run-1', 'exec-2')).toEqual({
      killed: true,
      reason: null,
    });
    expect(machine.signals).toEqual([{ pid: 202, signal: 'SIGTERM' }]);
  });

  it('never stops a sibling written alike while the pressed shell’s recorded process runs outside the agent’s tree', async () => {
    // exec-2's own process left codex's tree; the `pnpm dev` still under codex
    // is exec-1's, whatever its text.
    machine.processes = [
      { pid: 100, ppid: 1, args: 'codex app-server' },
      { pid: 102, ppid: 100, args: 'node /opt/homebrew/bin/pnpm dev' },
      { pid: 300, ppid: 1, args: 'node /opt/homebrew/bin/pnpm dev' },
    ];
    const { service: svc } = service(
      [
        lifecycle(1, 'shell_open', 'exec-1'),
        lifecycle(2, 'shell_open', 'exec-2'),
      ],
      [
        { id: 'exec-1', command: "/bin/zsh -lc 'pnpm dev'" },
        { id: 'exec-2', command: "/bin/zsh -lc 'pnpm dev'" },
      ],
      { roots: [100], recorded: { 'exec-2': [300] } },
    );

    await svc.kill('run-1', 'exec-2');

    expect(machine.signals).toEqual([]);
  });

  it('keeps a codex shell listed while codex reports it running, though no process reads as it', async () => {
    // zsh and python3's framework launcher both exec: what runs reads
    // `…/Python.app/Contents/MacOS/Python -m http.server 8000`, matching no
    // needle of what the agent wrote.
    machine.processes = [
      { pid: 100, ppid: 1, args: 'codex app-server' },
      {
        pid: 102,
        ppid: 100,
        args: '/opt/homebrew/Cellar/python@3.14/Frameworks/Python.framework/Versions/3.14/Resources/Python.app/Contents/MacOS/Python -m http.server 8000',
      },
    ];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'exec-1')],
      [{ id: 'exec-1', command: "/bin/zsh -lc 'python3 -m http.server 8000'" }],
      { roots: [100], recorded: { 'exec-1': [] } },
    );

    const answer = await svc.kill('run-1', 'exec-1');

    expect(answer).toEqual({
      killed: false,
      reason:
        'geniro could not tell which of the agent’s processes runs this command — ask the agent to stop it',
    });
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([]);
  });

  it('takes a codex shell off the list when nothing of it runs any more', async () => {
    machine.processes = [{ pid: 100, ppid: 1, args: 'codex app-server' }];
    const { service: svc, written } = service(
      [lifecycle(1, 'shell_open', 'exec-1')],
      [{ id: 'exec-1', command: "/bin/zsh -lc 'pnpm dev'" }],
      { roots: [100] },
    );

    const answer = await svc.kill('run-1', 'exec-1');

    expect(answer).toEqual({
      killed: false,
      reason: 'that command had already stopped — the list is now up to date',
    });
    expect(machine.signals).toEqual([]);
    expect(written).toEqual([
      expect.objectContaining({
        kind: 'shell_info',
        payload: expect.objectContaining({ id: 'exec-1', killedByUser: true }),
      }),
    ]);
  });

  describe('a FOREGROUND command — one the agent is still waiting on', () => {
    // The reported case: a codex `pnpm dev` the agent never got an answer from,
    // listed as running, and a Stop that answered "no longer running" because
    // only detached commands (`shell_open` rows) were ever looked for.
    const COMMAND =
      "/bin/zsh -lc 'env -u ELECTRON_RUN_AS_NODE GENIRO_UI_USER_DATA=/tmp/review pnpm dev -- --remoteDebuggingPort 9341 > /tmp/dev.log 2>&1'";
    const DEV = 'node /opt/homebrew/bin/pnpm dev -- --remoteDebuggingPort 9341';
    // 100 is this run's CLI. zsh and env exec'd, so 102 reads as `pnpm dev`;
    // 103/104 are what the dev server started. 200 is the user's OWN
    // `pnpm dev` in another terminal, byte-for-byte the same command line.
    const TABLE = [
      { pid: 100, ppid: 1, args: 'codex app-server' },
      { pid: 101, ppid: 100, args: 'node /mcp/server.js' },
      { pid: 102, ppid: 100, args: DEV },
      { pid: 103, ppid: 102, args: 'node electron-vite dev' },
      { pid: 104, ppid: 103, args: '/Applications/Electron.app/Electron .' },
      { pid: 200, ppid: 1, args: DEV },
    ];

    it('stops the command and everything it started, inside the run alone', async () => {
      vi.useFakeTimers();
      machine.processes = TABLE;
      const { service: svc, written } = service(
        [],
        [{ id: 'call-fg', command: COMMAND }],
        { roots: [100] },
      );

      const answer = await svc.kill('run-1', 'call-fg');

      expect(answer).toEqual({ killed: true, reason: null });
      expect(machine.signals).toEqual([
        { pid: 102, signal: 'SIGTERM' },
        { pid: 103, signal: 'SIGTERM' },
        { pid: 104, signal: 'SIGTERM' },
      ]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(
        machine.signals.filter((sent) => sent.signal === 'SIGKILL'),
      ).toEqual([
        { pid: 102, signal: 'SIGKILL' },
        { pid: 103, signal: 'SIGKILL' },
        { pid: 104, signal: 'SIGKILL' },
      ]);
      // The CLI answers the call itself once its command exits; a close
      // written here would be a second, invented ending.
      expect(written).toEqual([]);
    });

    it('signals nothing once the CLI has answered the call', async () => {
      machine.processes = TABLE;
      const { service: svc } = service(
        [],
        [{ id: 'call-fg', command: COMMAND }],
        { roots: [100], answered: ['call-fg'] },
      );

      const answer = await svc.kill('run-1', 'call-fg');

      expect(answer).toEqual({
        killed: false,
        reason: 'that command is no longer running',
      });
      expect(machine.signals).toEqual([]);
    });

    it('signals nothing when the run holds no live CLI to search under', async () => {
      // Without a root the only match left is the user's own `pnpm dev` (200),
      // which is exactly what attribution exists to keep out of reach.
      machine.processes = TABLE;
      const { service: svc } = service(
        [],
        [{ id: 'call-fg', command: COMMAND }],
      );

      const answer = await svc.kill('run-1', 'call-fg');

      expect(answer.killed).toBe(false);
      expect(answer.reason).toContain(
        'agent process that started this command is gone',
      );
      expect(machine.signals).toEqual([]);
    });

    it('never stops an open background command through one line of a script whose own process is gone', async () => {
      machine.processes = [
        { pid: 100, ppid: 1, args: 'codex app-server' },
        { pid: 300, ppid: 100, args: '/bin/sh -c pnpm dev' },
        { pid: 301, ppid: 300, args: 'node /opt/pnpm dev' },
      ];
      const { service: svc } = service(
        [lifecycle(1, 'shell_open', 'call-bg')],
        [
          { id: 'call-fg', command: 'cd web\npnpm dev' },
          { id: 'call-bg', command: 'pnpm dev' },
        ],
        { roots: [100], answered: ['call-bg'] },
      );

      const answer = await svc.kill('run-1', 'call-fg');

      expect(answer.killed).toBe(false);
      expect(machine.signals).toEqual([]);
    });

    it("says so when the command is not among the run's processes", async () => {
      machine.processes = TABLE.filter((row) => row.pid !== 102);
      const { service: svc } = service(
        [],
        [{ id: 'call-fg', command: COMMAND }],
        { roots: [100] },
      );

      const answer = await svc.kill('run-1', 'call-fg');

      expect(answer.killed).toBe(false);
      expect(answer.reason).toContain('stop the turn');
      expect(machine.signals).toEqual([]);
    });
  });
});
