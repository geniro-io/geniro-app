import { basename } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { NotFoundException } from '@packages/common';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import type { KeptProcessRoot, KeptSessionState } from '../chat.types';
import type { MonitorSnapshot } from '../chat.types';
import type { RunDao } from '../dao/run.dao';
import { commandShellLine } from '../utils/command-shell';
import type { ProcessUsageRow } from '../utils/process-usage';
import {
  RUN_ID_ENV,
  RUN_OWNER_ENV,
  RUN_PROCESS_CAP,
  type ScannedProcess,
} from '../utils/run-process-scan';
import { callSessionKey, nodeSessionKey } from '../utils/session-keys';
import type { AgentSessionRegistry } from './agent-session.registry';
import type { MonitorRegistry } from './monitor.registry';
import { RunProcessAttribution } from './run-process-attribution.service';
import type { RunProcessReaper } from './run-process-reaper.service';
import { RunProcessesService } from './run-processes.service';

function row(
  pid: number,
  ppid: number,
  pgid: number,
  extra: Partial<ProcessUsageRow> = {},
): ProcessUsageRow {
  return {
    pid,
    ppid,
    pgid,
    args: `proc-${pid}`,
    comm: null,
    cpuPercent: 1.2,
    rssBytes: 1_000,
    elapsedSeconds: 60,
    ...extra,
  };
}

/** The daemon's own pid in these fixtures; its parent (10) is the app. */
const DAEMON = 20;
const OWNER = 'aaaaaaaaaaaaaaaa';
const UID = 501;

/**
 * The same table as `ps -E` would describe it: each pid in `tags` carries that
 * run's tag, the rest none.
 */
function scanned(
  rows: readonly ProcessUsageRow[],
  tags: Record<number, string>,
): ScannedProcess[] {
  return rows.map((r) => ({
    pid: r.pid,
    ppid: r.ppid,
    pgid: r.pgid,
    uid: UID,
    tty: null,
    startedAt: 1_000,
    args: r.args,
    env:
      tags[r.pid] === undefined
        ? ''
        : `${RUN_ID_ENV}=${tags[r.pid]} ${RUN_OWNER_ENV}=${OWNER}`,
  }));
}

function build(
  roots: KeptProcessRoot[],
  rows: ProcessUsageRow[] | null,
  runExists = true,
  options: {
    tags?: Record<number, string>;
    /** The `ps -E` listing fails while the usage listing does not. */
    scanFails?: boolean;
    runs?: {
      id: string;
      title: string | null;
      archivedAt: Date | null;
      teamId?: string | null;
    }[];
    /** What the registry reports kept, and the user's limit (null: automatic). */
    kept?: KeptSessionState[];
    keptLimit?: number | null;
    /** Monitors the registry reports running. */
    monitors?: MonitorSnapshot[];
    /** What a Stop of each running command would end, by the call that started it. */
    stops?: Record<string, number[]>;
  } = {},
): {
  service: RunProcessesService;
  listUsage: ReturnType<typeof vi.fn>;
  stopTargets: ReturnType<typeof vi.fn>;
} {
  const em = { fork: () => em } as unknown as EntityManager;
  const runs = options.runs ?? [
    { id: 'run-1', title: 'Fix the parser', archivedAt: null },
    { id: 'run-2', title: null, archivedAt: null },
  ];
  const runDao = {
    getById: () => Promise.resolve(runExists ? { id: 'run-1' } : null),
    getAll: () => Promise.resolve(runs),
  } as unknown as RunDao;
  const sessions = {
    processRoots: (runId?: string) =>
      runId === undefined
        ? roots
        : roots.filter((root) => root.key.startsWith(runId)),
    keptSessions: () => options.kept ?? [],
    config: { limit: options.keptLimit ?? null, automaticLimit: 8 },
  } as unknown as AgentSessionRegistry;
  const listUsage = vi.fn(() => Promise.resolve(rows));
  const stopTargets = vi.fn(() =>
    Promise.resolve(
      Object.entries(options.stops ?? {}).map(([callId, pids]) => ({
        callId,
        pids,
        ownPids: pids,
      })),
    ),
  );
  return {
    service: new RunProcessesService(
      em,
      runDao,
      sessions,
      new RunProcessAttribution(OWNER, {
        scan: () =>
          Promise.resolve(
            rows === null || options.scanFails === true
              ? null
              : scanned(rows, options.tags ?? {}),
          ),
        selfPid: DAEMON,
        uid: UID,
      }),
      {} as RunProcessReaper,
      {
        list: (runId: string) =>
          (options.monitors ?? []).filter((m) => m.owner.runId === runId),
        listAll: () => options.monitors ?? [],
      } as unknown as MonitorRegistry,
      { stopTargets },
      {
        listUsage,
        readPlaces: (pids) =>
          Promise.resolve(
            new Map(
              pids.map((pid) => {
                const args = rows?.find((r) => r.pid === pid)?.args ?? '';
                return [
                  pid,
                  {
                    folder: `/p/${pid}`,
                    ports: [5180],
                    executable: `/usr/bin/${basename(args.split(' ')[0] ?? '')}`,
                  },
                ];
              }),
            ),
          ),
        selfPid: DAEMON,
      },
    ),
    listUsage,
    stopTargets,
  };
}

/** A monitor of run-1's whose shell is `pid`. */
function monitorOf(pid: number): MonitorSnapshot {
  return {
    id: 'm1',
    description: 'CI run 4812',
    command: 'gh run watch 4812',
    startedAt: '2026-10-21T00:00:00.000Z',
    endsAt: '2026-10-21T00:10:00.000Z',
    timeoutMs: 600_000,
    events: 0,
    pid,
    owner: {
      runId: 'run-1',
      memberId: 'agent',
      caller: 'agent',
      conversationId: null,
      callId: null,
      target: 'chat',
    },
  };
}

describe('RunProcessesService', () => {
  it('lists a monitor with its whole process group as one row, never again under detached', async () => {
    // The shell's own tag is invisible to `ps -E`; its child carries it.
    const { service } = build(
      [],
      [
        row(700, DAEMON, 700, { args: '/bin/sh -c gh run watch 4812' }),
        row(701, 700, 700, { args: 'gh run watch 4812', rssBytes: 5_000 }),
        row(500, 1, 500),
      ],
      true,
      { tags: { 701: 'run-1', 500: 'run-1' }, monitors: [monitorOf(700)] },
    );
    const reading = await service.read('run-1');
    expect(reading.monitors).toMatchObject([
      { id: 'm1', description: 'CI run 4812', pid: 700, rssBytes: 6_000 },
    ]);
    expect(reading.monitors[0]?.processes.map((p) => p.pid)).toEqual([
      700, 701,
    ]);
    expect(reading.detached.map((p) => p.pid)).toEqual([500]);
    expect(reading.processes).toBe(3);
  });

  it('counts a monitor under its thread in the app-wide reading, never as leftover', async () => {
    const { service } = build(
      [],
      [row(700, DAEMON, 700), row(701, 700, 700)],
      true,
      { tags: { 701: 'run-1' }, monitors: [monitorOf(700)] },
    );
    const reading = await service.readAll();
    expect(
      reading.threads.find((t) => t.runId === 'run-1')?.figures.processes,
    ).toBe(2);
    expect(reading.leftover?.processes).toBe(0);
  });

  it('refuses a run that does not exist', async () => {
    const { service } = build([], [], false);
    await expect(service.read('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('reports nothing running for a run that holds no process', async () => {
    const { service } = build([], [row(999, 1, 999)]);
    const reading = await service.read('run-1');
    expect(reading).toMatchObject({
      trees: [],
      detached: [],
      processes: 0,
      unavailableReason: null,
    });
  });

  it("lists what the run's agents left running detached, with no CLI of theirs above it", async () => {
    // `nohup pnpm dev` from a turn long over: launchd adopted it, and turbo's
    // dev server under it carries no tag of its own.
    const { service } = build(
      [],
      [
        row(500, 1, 500, { args: 'node pnpm dev', rssBytes: 2_000 }),
        row(501, 500, 500, { args: 'next-server (v16)', rssBytes: 8_000 }),
        row(600, 1, 600, { args: 'node someone-else.js' }),
      ],
      true,
      { tags: { 500: 'run-1', 600: 'run-2' } },
    );
    const reading = await service.read('run-1');
    expect(reading.trees).toEqual([]);
    expect(reading.detached.map((p) => [p.pid, p.depth, p.link])).toEqual([
      [500, 0, 'root'],
      [501, 1, 'child'],
    ]);
    expect(reading.processes).toBe(2);
    expect(reading.rssBytes).toBe(10_000);
  });

  it('says what archiving does to them: ends them, or leaves all when more matched than a run can own', async () => {
    const left = (count: number): Promise<{ onArchive: string }> => {
      const rows = Array.from({ length: count }, (_, i) =>
        row(1_000 + i, 1, 1_000 + i),
      );
      return build([], rows, true, {
        tags: Object.fromEntries(rows.map(({ pid }) => [pid, 'run-1'])),
      }).service.read('run-1');
    };
    expect((await left(RUN_PROCESS_CAP)).onArchive).toBe('ended');
    expect((await left(RUN_PROCESS_CAP + 1)).onArchive).toBe('kept');
  });

  it('says what was left running is unread when only the environment scan failed', async () => {
    const { service } = build([], [row(500, 1, 500)], true, {
      scanFails: true,
      tags: { 500: 'run-1' },
    });
    expect(await service.read('run-1')).toMatchObject({
      detached: [],
      onArchive: 'unread',
    });
  });

  it('reads the table anew when asked, so a server detached a moment ago is there', async () => {
    const rows = [row(100, DAEMON, 100)];
    const { service } = build([], rows, true, { tags: { 500: 'run-1' } });
    await service.read('run-1');
    rows.push(row(500, 1, 500));

    expect((await service.read('run-1')).detached).toEqual([]);
    expect(
      (await service.read('run-1', true)).detached.map((p) => p.pid),
    ).toEqual([500]);
  });

  it('never lists a process twice: what a CLI tree holds is not detached', async () => {
    const { service } = build(
      [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
      [row(100, DAEMON, 100), row(101, 100, 100), row(500, 1, 500)],
      true,
      { tags: { 100: 'run-1', 101: 'run-1', 500: 'run-1' } },
    );
    const reading = await service.read('run-1');
    expect(reading.trees[0]?.processes.map((p) => p.pid)).toEqual([100, 101]);
    expect(reading.detached.map((p) => p.pid)).toEqual([500]);
    expect(reading.processes).toBe(3);
  });

  it('says so when `ps` could not be read, rather than reporting nothing running', async () => {
    const { service } = build(
      [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
      null,
    );
    const reading = await service.read('run-1');
    expect(reading.trees).toEqual([]);
    expect(reading.unavailableReason).toMatch(/process table/);
  });

  it('builds one tree per kept CLI, labelled by whose it is, and totals them', async () => {
    const { service } = build(
      [
        {
          key: nodeSessionKey('run-1', 'qa'),
          agent: 'cursor-agent',
          cwd: '/p',
          pid: 100,
        },
        {
          key: callSessionKey('run-1', 'call-3'),
          agent: 'claude',
          cwd: '/q',
          pid: 200,
        },
      ],
      [
        row(100, 1, 100, { comm: 'cursor-agent', args: 'cursor-agent acp' }),
        row(101, 100, 100, { rssBytes: 4_000 }),
        row(200, 1, 200, { cpuPercent: 50 }),
        row(999, 1, 999),
      ],
    );
    const reading = await service.read('run-1');

    expect(reading.trees).toMatchObject([
      {
        memberId: 'qa',
        conversationId: null,
        agentKind: 'cursor-agent',
        rootPid: 100,
        cpuPercent: 2.4,
        rssBytes: 5_000,
      },
      {
        memberId: null,
        conversationId: 'call-3',
        agentKind: 'claude',
        rootPid: 200,
      },
    ]);
    expect(
      reading.trees[0]?.processes.map((p) => [p.pid, p.name, p.link]),
    ).toEqual([
      [100, 'cursor-agent', 'root'],
      [101, 'proc-101', 'child'],
    ]);
    expect(reading.processes).toBe(3);
    expect(reading.cpuPercent).toBe(52.4);
    expect(reading.rssBytes).toBe(6_000);
  });

  it('drops a CLI that ended between the registry read and the `ps` read', async () => {
    const { service } = build(
      [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
      [row(999, 1, 999)],
    );
    expect((await service.read('run-1')).trees).toEqual([]);
  });

  it.each([
    '--conditions s3cr3t sync.js',
    '-W s3cr3t.py sync.js',
    'sync.js --token=s3cr3t',
    'sync.js --api-key s3cr3t',
    'sync.js s3cr3t',
    '- s3cr3t',
    '/opt/s3cr3t/sync.js',
  ])(
    'lets no argument of any process out of the daemon: %s',
    async (argument) => {
      const { service } = build(
        [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
        [
          row(100, DAEMON, 100, { args: `claude ${argument}` }),
          row(101, 100, 101, { args: `python3 ${argument}` }),
          row(500, 1, 500, { args: `node ${argument}` }),
          row(700, DAEMON, 700, { args: `/bin/sh -c gh ${argument}` }),
        ],
        true,
        {
          tags: { 500: 'run-1' },
          monitors: [{ ...monitorOf(700), command: `gh ${argument}` }],
        },
      );
      const reading = await service.read('run-1');
      expect(reading.processes).toBe(4);
      expect(JSON.stringify(reading)).not.toContain('s3cr3t');
    },
  );

  it('says where each process runs in every reading', async () => {
    const { service } = build([], [row(500, 1, 500)], true, {
      tags: { 500: 'run-1' },
    });
    expect((await service.read('run-1')).places).toEqual([
      { pid: 500, folder: '/p/500', ports: [5180] },
    ]);
  });

  it('lists under each command what its Stop would end, one matched to two commands under both', async () => {
    const { service } = build(
      [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
      [
        row(100, DAEMON, 100),
        row(101, 100, 101, { args: '/bin/zsh -c node dev.js' }),
        row(102, 101, 101, { args: 'node dev.js --token=s3cr3t' }),
        row(700, 1, 700),
      ],
      true,
      { stops: { shop: [102, 101], admin: [102, 700], ended: [999] } },
    );
    const { commands, places } = await service.read('run-1');
    expect(
      commands?.map(({ callId, processes }) => [
        callId,
        processes.map(({ pid, name, depth }) => [pid, name, depth]),
      ]),
    ).toEqual([
      [
        'shop',
        [
          [101, 'zsh', 0],
          [102, 'node', 1],
        ],
      ],
      [
        'admin',
        [
          [102, 'node', 0],
          [700, expect.any(String), 0],
        ],
      ],
    ]);
    expect(places.map(({ pid }) => pid)).toContain(700);
  });

  it('answers null for the commands it could not find processes for, beside what it could read', async () => {
    const { service, stopTargets } = build([], [row(700, 1, 700)], true, {
      tags: { 700: 'run-1' },
    });
    stopTargets.mockResolvedValue(null);
    const reading = await service.read('run-1');
    expect(reading.commands).toBeNull();
    expect(reading.detached.map(({ pid }) => pid)).toEqual([700]);
  });

  it('finds what a Stop would end from a fresh reading when asked for one', async () => {
    const { service, stopTargets } = build([], [row(700, 1, 700)]);
    await service.read('run-1');
    expect(stopTargets).toHaveBeenLastCalledWith({ id: 'run-1' }, 'readout');
    await service.read('run-1', true);
    expect(stopTargets).toHaveBeenLastCalledWith({ id: 'run-1' }, 'fresh');
  });

  it('answers the fields an older page reads with the name and the description', async () => {
    const { service } = build(
      [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
      [
        row(100, DAEMON, 100, { args: 'node dev.js --token=s3cr3t' }),
        row(700, DAEMON, 700),
      ],
      true,
      { monitors: [monitorOf(700)] },
    );
    const { trees, monitors } = await service.read('run-1');
    expect(trees[0]?.processes[0]?.args).toBe('node');
    expect(monitors[0]?.command).toBe(monitors[0]?.description);
  });

  it("shows a script's shell with the command the agent wrote, without the options geniro sets before it", async () => {
    const args = `/bin/zsh -c ${commandShellLine('make; make test', '/bin/zsh')}`;
    const { service } = build(
      [{ key: 'run-1', agent: 'claude', cwd: '/p', pid: 100 }],
      [row(100, 1, 100, { args, rssBytes: 9_000 })],
    );
    const [sample] = (await service.sampleThreads()) ?? [];
    expect(sample?.heaviest?.label).toBe('/bin/zsh -c make; make test');
  });
});

describe('RunProcessesService — the whole app, by thread', () => {
  // 10 is the app (Electron main), 20 the daemon under it, 30 the window's
  // renderer; 100 and 200 are two of run-1's agents, 300 is run-2's.
  const ROWS = [
    row(10, 1, 10, { rssBytes: 5_000, cpuPercent: 2 }),
    row(20, 10, 10, { rssBytes: 3_000 }),
    row(30, 10, 10, { rssBytes: 7_000 }),
    row(100, 20, 100, { rssBytes: 1_000 }),
    row(101, 100, 100, { rssBytes: 1_000 }),
    row(200, 20, 200, { rssBytes: 2_000 }),
    row(300, 20, 300, { rssBytes: 9_000, cpuPercent: 40 }),
    row(999, 1, 999, { rssBytes: 50_000 }),
  ];
  const ROOTS: KeptProcessRoot[] = [
    {
      key: nodeSessionKey('run-1', 'manager'),
      agent: 'claude',
      cwd: '/p',
      pid: 100,
    },
    {
      key: callSessionKey('run-1', 'call-2'),
      agent: 'cursor-agent',
      cwd: '/p',
      pid: 200,
    },
    { key: 'run-2', agent: 'claude', cwd: '/q', pid: 300 },
  ];

  it('folds every agent of a run into ONE thread, heaviest first, with its title', async () => {
    const { service } = build(ROOTS, ROWS);
    const reading = await service.readAll();
    expect(
      reading.threads.map((t) => [
        t.runId,
        t.title,
        t.agents,
        t.agentKinds,
        t.detachedProcesses,
        t.figures,
      ]),
    ).toEqual([
      [
        'run-2',
        null,
        1,
        ['claude'],
        0,
        { processes: 1, cpuPercent: 40, rssBytes: 9_000 },
      ],
      [
        'run-1',
        'Fix the parser',
        2,
        ['claude', 'cursor-agent'],
        0,
        { processes: 3, cpuPercent: 3.6, rssBytes: 4_000 },
      ],
    ]);
  });

  it('counts geniro as the app’s tree minus every thread, so nothing is counted twice', async () => {
    const { service } = build(ROOTS, ROWS);
    const reading = await service.readAll();
    // 10, 20, 30 — the stranger at 999 is nobody's.
    expect(reading.geniro).toEqual({
      processes: 3,
      cpuPercent: 4.4,
      rssBytes: 15_000,
    });
    expect(reading.total).toEqual({
      processes: 7,
      cpuPercent: 48,
      rssBytes: 28_000,
    });
  });

  it('falls back to the daemon’s own tree when launchd started it', async () => {
    const { service } = build(
      [],
      [row(20, 1, 20, { rssBytes: 3_000 }), row(21, 20, 20), row(10, 1, 10)],
    );
    expect((await service.readAll()).geniro?.processes).toBe(2);
  });

  it('counts what a thread left running detached into that thread', async () => {
    const { service } = build(
      ROOTS,
      [...ROWS, row(500, 1, 500, { rssBytes: 20_000 }), row(501, 500, 500)],
      true,
      { tags: { 300: 'run-2', 500: 'run-1' } },
    );
    const reading = await service.readAll();
    const run1 = reading.threads.find((t) => t.runId === 'run-1');
    expect(run1?.detachedProcesses).toBe(2);
    expect(run1?.agents).toBe(2);
    expect(run1?.figures.processes).toBe(5);
    // run-2's CLI carries its tag too: counted ONCE, as its agent.
    const run2 = reading.threads.find((t) => t.runId === 'run-2');
    expect(run2?.detachedProcesses).toBe(0);
    expect(run2?.figures).toEqual({
      processes: 1,
      cpuPercent: 40,
      rssBytes: 9_000,
    });
    expect(reading.total.processes).toBe(9);
    // Heaviest first now that its dev server is counted.
    expect(reading.threads[0]?.runId).toBe('run-1');
    expect(reading.leftover?.processes).toBe(0);
  });

  it('shows a thread whose only processes are detached', async () => {
    const { service } = build([], [...ROWS, row(500, 1, 500)], true, {
      tags: { 500: 'run-1' },
    });
    const reading = await service.readAll();
    expect(
      reading.threads.map((t) => [t.runId, t.agents, t.detachedProcesses]),
    ).toEqual([['run-1', 0, 1]]);
  });

  it('still divides by the CLI trees when only the environment scan failed', async () => {
    const { service } = build(ROOTS, ROWS, true, { scanFails: true });
    const reading = await service.readAll();
    expect(reading.threads.map((t) => [t.runId, t.detachedProcesses])).toEqual([
      ['run-2', 0],
      ['run-1', 0],
    ]);
    expect(reading.unavailableReason).toBeNull();
  });

  it('keeps a thread with a live agent off the leftover, archived row or not', async () => {
    // Unarchived and messaged since its row was read: the agent is the truth.
    const { service } = build(
      [{ key: 'run-held', agent: 'claude', cwd: '/q', pid: 300 }],
      [row(300, DAEMON, 300), row(500, 1, 500)],
      true,
      {
        tags: { 300: 'run-held', 500: 'run-held' },
        runs: [{ id: 'run-held', title: 'Back', archivedAt: new Date(0) }],
      },
    );
    const reading = await service.readAll();
    expect(
      reading.threads.map((t) => [t.runId, t.agents, t.detachedProcesses]),
    ).toEqual([['run-held', 1, 1]]);
    expect(reading.leftover?.processes).toBe(0);
  });

  it('reports what deleted and archived threads still run as leftover, counted in the total', async () => {
    const { service } = build(
      [],
      [
        row(10, 1, 10, { rssBytes: 5_000 }),
        row(20, 10, 10, { rssBytes: 3_000 }),
        row(500, 1, 500, { rssBytes: 4_000 }),
        row(600, 1, 600, { rssBytes: 6_000 }),
      ],
      true,
      {
        tags: { 500: 'run-gone', 600: 'run-archived' },
        runs: [{ id: 'run-archived', title: 'Old', archivedAt: new Date(0) }],
      },
    );
    const reading = await service.readAll();
    expect(reading.threads).toEqual([]);
    expect(reading.leftover).toEqual({
      processes: 2,
      cpuPercent: 2.4,
      rssBytes: 10_000,
    });
    expect(reading.geniro?.processes).toBe(2);
    expect(reading.total.processes).toBe(4);
    expect(reading.total.rssBytes).toBe(18_000);
  });
});

describe('RunProcessesService — the resource watch’s sample', () => {
  const ROOTS: KeptProcessRoot[] = [
    {
      key: nodeSessionKey('run-1', 'middle'),
      agent: 'claude',
      cwd: '/p',
      pid: 100,
    },
    { key: 'run-2', agent: 'codex', cwd: '/q', pid: 300 },
  ];

  it('names each thread’s heaviest process with the member whose agent holds it', async () => {
    registerSecret('sk-live-1234567890', 'test key');
    onTestFinished(() => clearSecrets());
    const { service, listUsage } = build(ROOTS, [
      row(20, 10, 10),
      row(100, 20, 100, { rssBytes: 2_000 }),
      row(101, 100, 100, {
        rssBytes: 90_000,
        args: 'python3   read_log.py --token sk-live-1234567890\napi.log',
      }),
      row(300, 20, 300, { rssBytes: 4_000 }),
    ]);

    const samples = await service.sampleThreads();

    expect(listUsage).toHaveBeenCalledTimes(1);
    expect(samples).toEqual([
      {
        runId: 'run-1',
        title: 'Fix the parser',
        agentKinds: ['claude'],
        rssBytes: 92_000,
        heaviest: {
          pid: 101,
          name: 'python3',
          label: 'python3 read_log.py --token ‹test key redacted› api.log',
          rssBytes: 90_000,
          memberId: 'middle',
          agentKind: 'claude',
        },
      },
      expect.objectContaining({
        runId: 'run-2',
        rssBytes: 4_000,
        heaviest: expect.objectContaining({
          pid: 300,
          memberId: null,
          agentKind: 'codex',
        }),
      }),
    ]);
  });

  it('counts a detached process into its thread, with no member to name', async () => {
    const { service } = build(
      [],
      [row(20, 10, 10), row(500, 1, 500, { rssBytes: 7_000 })],
      true,
      { tags: { 500: 'run-1' } },
    );

    const samples = await service.sampleThreads();

    expect(samples).toEqual([
      expect.objectContaining({
        runId: 'run-1',
        rssBytes: 7_000,
        heaviest: expect.objectContaining({
          pid: 500,
          memberId: null,
          agentKind: null,
        }),
      }),
    ]);
  });

  it('is null when `ps` could not be read', async () => {
    const { service } = build(ROOTS, null);
    expect(await service.sampleThreads()).toBeNull();
  });

  describe('the kept agents', () => {
    const kept = (
      key: string,
      working: boolean,
      closesAt: number | null = null,
      agent = 'claude',
    ): KeptSessionState => ({
      key,
      runId: key.split('::')[0] as string,
      agent,
      working,
      closesAt,
    });

    it('groups them by thread, titled, working threads first', async () => {
      const { service } = build([], [row(1, 0, 1)], true, {
        runs: [
          { id: 'run-1', title: 'Fix the parser', archivedAt: null },
          {
            id: 'run-2',
            title: 'Dev team run',
            archivedAt: null,
            teamId: 'dev-team',
          },
        ],
        kept: [
          kept('run-1', false, Date.parse('2026-12-03T15:00:00.000Z')),
          kept('run-2::node:lead', true),
          kept(
            'run-2::call:call-3',
            false,
            Date.parse('2026-12-03T15:20:00.000Z'),
            'codex',
          ),
          kept(
            'run-2::call:call-4',
            false,
            Date.parse('2026-12-03T15:10:00.000Z'),
          ),
        ],
      });

      const { kept: agents } = await service.readAll();

      expect(agents.sessions).toBe(4);
      expect(agents.threads).toEqual([
        {
          runId: 'run-2',
          title: 'Dev team run',
          team: true,
          agentKinds: ['claude', 'codex'],
          sessions: 3,
          working: 1,
          closesAt: '2026-12-03T15:10:00.000Z',
        },
        {
          runId: 'run-1',
          title: 'Fix the parser',
          team: false,
          agentKinds: ['claude'],
          sessions: 1,
          working: 0,
          closesAt: '2026-12-03T15:00:00.000Z',
        },
      ]);
    });

    it('counts a kept agent whose process the table did not show', async () => {
      const { service } = build([], [row(1, 0, 1)], true, {
        kept: [kept('run-1', true)],
      });

      const reading = await service.readAll();

      expect(reading.threads).toEqual([]);
      expect(reading.kept.sessions).toBe(1);
      expect(reading.kept.threads.map((t) => t.runId)).toEqual(['run-1']);
    });

    it('is read when the process table is not', async () => {
      const { service } = build([], null, true, {
        kept: [kept('run-1', false, 1_000)],
      });

      const reading = await service.readAll();

      expect(reading.unavailableReason).not.toBeNull();
      expect(reading.kept.threads).toHaveLength(1);
    });

    it('measures against the user’s limit, else the automatic one', async () => {
      const auto = await build([], [], true, { kept: [] }).service.readAll();
      const own = await build([], [], true, {
        keptLimit: 3,
        kept: [
          kept('run-1', true),
          kept('run-2', false, 1),
          kept('run-3', false, 2),
          kept('run-4', false, 3),
        ],
        runs: [],
      }).service.readAll();

      expect(auto.kept).toMatchObject({
        limit: 8,
        automatic: true,
        sessions: 0,
      });
      expect(own.kept).toMatchObject({
        limit: 3,
        automatic: false,
        sessions: 4,
      });
      expect(own.kept.threads.map((t) => t.title)).toEqual([
        null,
        null,
        null,
        null,
      ]);
    });
  });
});
