import { Readable } from 'node:stream';

import type { EntityManager } from '@mikro-orm/sqlite';
import { BadRequestException, NotFoundException } from '@packages/common';
import { fastify } from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import {
  ARCHIVED_CARD_NOT_CLOSED,
  StopDetachedProcessesSchema,
} from '../chat.types';
import type { RunDao } from '../dao/run.dao';
import {
  historyQuerySchema,
  listChatsQuerySchema,
  sendMessageSchema,
} from '../dto/chat.dto';
import type { AgentSessionRegistry } from '../services/agent-session.registry';
import { ArchiveLessonsRegistry } from '../services/archive-lessons.registry';
import type { MonitorRegistry } from '../services/monitor.registry';
import { RunProcessAttribution } from '../services/run-process-attribution.service';
import { RunProcessReaper } from '../services/run-process-reaper.service';
import { RunProcessesService } from '../services/run-processes.service';
import type { ProcessUsageRow } from '../utils/process-usage';
import {
  RUN_PROCESS_CAP,
  type ScannedProcess,
} from '../utils/run-process-scan';
import { ChatController } from './chat.controller';

const OWNER = 'aaaaaaaaaaaaaaaa';
const RUN = 'run-1';

function scanned(pid: number, ppid = 1, runId = RUN): ScannedProcess {
  return {
    pid,
    ppid,
    pgid: pid,
    uid: 501,
    tty: null,
    startedAt: pid * 10,
    args: 'node stand.js',
    env: `GENIRO_RUN_ID=${runId} GENIRO_RUN_OWNER=${OWNER}`,
  };
}

function setup(
  options: {
    rows?: ScannedProcess[] | null;
    usage?: ProcessUsageRow[] | null;
    roots?: number[];
    exists?: boolean;
    startTimes?: (pids: number[]) => Promise<Map<number, number> | null>;
    scan?: () => Promise<ScannedProcess[] | null>;
  } = {},
) {
  const rows =
    options.rows === undefined
      ? [
          scanned(500),
          scanned(501, 500),
          scanned(600),
          scanned(700, 1, 'another-run'),
        ]
      : options.rows;
  const usage =
    options.usage === undefined
      ? (rows ?? []).map((row) => ({
          ...row,
          pgid: row.pid,
          comm: null,
          cpuPercent: 0,
          rssBytes: 0,
          elapsedSeconds: 10,
        }))
      : options.usage;
  const attribution = new RunProcessAttribution(OWNER, {
    scan: options.scan ?? (async () => rows),
    selfPid: 900,
    uid: 501,
  });
  const signal = vi.fn();
  const monitors = {
    stopForUser: vi.fn(async (_runId: string, id: string) => id === 'm1'),
  } as unknown as MonitorRegistry;
  const reaper = new RunProcessReaper(attribution, {
    held: () => (options.roots?.length ?? 0) > 0,
    processRoots: () => [...(options.roots ?? [])],
    listUsage: async () => usage,
    startTimes:
      options.startTimes ??
      (async (pids) => new Map(pids.map((pid) => [pid, pid * 10]))),
    signal,
    wait: async () => undefined,
    selfPid: 900,
    logger: { log: vi.fn(), warn: vi.fn() },
  });
  const em = { fork: () => em } as unknown as EntityManager;
  const service = new RunProcessesService(
    em,
    {
      getById: async () => (options.exists === false ? null : { id: RUN }),
    } as unknown as RunDao,
    {} as AgentSessionRegistry,
    attribution,
    reaper,
    monitors,
    { stopTargets: async () => [] },
  );
  const controller = Object.create(ChatController.prototype) as ChatController;
  Object.assign(controller, { processes: service });
  return { controller, signal, monitors };
}

describe('POST /v1/chats/:runId/processes/stop', () => {
  it("stops a monitor by its id as the user's stop, and reports only the ones it stopped", async () => {
    const { controller, signal, monitors } = setup();
    expect(
      await controller.stopDetachedProcesses(RUN, { monitorIds: ['m1', 'm9'] }),
    ).toEqual({ stoppedPids: [], stoppedMonitorIds: ['m1'] });
    expect(monitors.stopForUser).toHaveBeenCalledWith(RUN, 'm1');
    expect(signal).not.toHaveBeenCalled();
  });

  it('checks the registry after the scans finish', async () => {
    const roots: number[] = [];
    const rows = [scanned(500)];
    const { controller, signal } = setup({
      roots,
      rows,
      scan: async () => {
        await Promise.resolve();
        roots.push(500);
        return rows;
      },
    });
    await expect(
      controller.stopDetachedProcesses(RUN, { pids: [500] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(signal).not.toHaveBeenCalled();
  });

  it.each([undefined, 123])(
    'refuses a selected pid missing or reparented in the usage scan (ppid=%s)',
    async (ppid) => {
      const usage =
        ppid === undefined
          ? []
          : [
              {
                ...scanned(500, ppid),
                pgid: 500,
                comm: null,
                cpuPercent: 0,
                rssBytes: 0,
                elapsedSeconds: 10,
              },
            ];
      const { controller, signal } = setup({ usage });
      await expect(
        controller.stopDetachedProcesses(RUN, { pids: [500] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(signal).not.toHaveBeenCalled();
    },
  );

  it.each([1, 2])(
    'reports an unreadable identity probe before signal %i',
    async (failedProbe) => {
      let probe = 0;
      const { controller, signal } = setup({
        startTimes: async (pids) =>
          ++probe === failedProbe
            ? null
            : new Map(pids.map((pid) => [pid, pid * 10])),
      });
      await expect(
        controller.stopDetachedProcesses(RUN, { pids: [500] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(signal.mock.calls).toEqual(
        failedProbe === 1 ? [] : [[500, 'SIGTERM']],
      );
    },
  );

  it('reports a refused signal instead of succeeding silently', async () => {
    const { controller, signal } = setup();
    signal.mockImplementation(() => {
      throw Object.assign(new Error('denied'), { code: 'EPERM' });
    });
    await expect(
      controller.stopDetachedProcesses(RUN, { pids: [500] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(signal).toHaveBeenCalledExactlyOnceWith(500, 'SIGTERM');
  });
  it.each([
    [500, 501],
    [500, 501, 600],
  ])(
    'stops exactly the selected group or all detached pids: %j',
    async (...pids) => {
      const { controller, signal } = setup();
      expect(await controller.stopDetachedProcesses(RUN, { pids })).toEqual({
        stoppedPids: pids,
        stoppedMonitorIds: [],
      });
      expect(signal.mock.calls).toEqual([
        ...pids.map((pid) => [pid, 'SIGTERM']),
        ...pids.map((pid) => [pid, 'SIGKILL']),
      ]);
    },
  );

  it.each([700, 999])(
    'refuses a foreign or unknown pid %i without stopping the valid selection',
    async (pid) => {
      const { controller, signal } = setup();
      await expect(
        controller.stopDetachedProcesses(RUN, { pids: [500, pid] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(signal).not.toHaveBeenCalled();
    },
  );

  it('allows a detached stand beside a live CLI but refuses its children and orphaned group members', async () => {
    const rows = [scanned(100), scanned(101, 100), scanned(102), scanned(500)];
    const usage = rows.map((row) => ({
      ...row,
      pgid: row.pid === 500 ? 500 : 100,
      comm: null,
      cpuPercent: 0,
      rssBytes: 0,
      elapsedSeconds: 10,
    }));
    const { controller, signal } = setup({ rows, usage, roots: [100] });
    expect(
      await controller.stopDetachedProcesses(RUN, { pids: [500] }),
    ).toEqual({ stoppedPids: [500], stoppedMonitorIds: [] });
    expect(signal.mock.calls).toEqual([
      [500, 'SIGTERM'],
      [500, 'SIGKILL'],
    ]);
    signal.mockClear();
    for (const pid of [100, 101, 102]) {
      await expect(
        controller.stopDetachedProcesses(RUN, { pids: [pid] }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(signal).not.toHaveBeenCalled();
  });

  it('reconfirms identity before TERM and again before KILL', async () => {
    let probe = 0;
    const { controller, signal } = setup({
      startTimes: async () =>
        ++probe === 1
          ? new Map([
              [500, 5000],
              [501, 99999],
            ])
          : new Map([[500, 99999]]),
    });
    expect(
      await controller.stopDetachedProcesses(RUN, { pids: [500, 501] }),
    ).toEqual({ stoppedPids: [500], stoppedMonitorIds: [] });
    expect(signal.mock.calls).toEqual([[500, 'SIGTERM']]);
  });

  it('refuses an over-cap run even when selecting only one process', async () => {
    const { controller, signal } = setup({
      rows: Array.from({ length: RUN_PROCESS_CAP + 1 }, (_, i) =>
        scanned(1000 + i),
      ),
    });
    await expect(
      controller.stopDetachedProcesses(RUN, { pids: [1000] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(signal).not.toHaveBeenCalled();
  });

  it.each([{ rows: null }, { usage: null }, { roots: [123] }])(
    'refuses an unreadable or changed process table: %j',
    async (options) => {
      const { controller, signal } = setup(options);
      await expect(
        controller.stopDetachedProcesses(RUN, { pids: [500] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(signal).not.toHaveBeenCalled();
    },
  );

  it('refuses a missing run', async () => {
    const { controller, signal } = setup({ exists: false });
    await expect(
      controller.stopDetachedProcesses('missing', { pids: [500] }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(signal).not.toHaveBeenCalled();
  });

  it.each([
    [],
    [1],
    [-500],
    [1.5],
    Array.from({ length: RUN_PROCESS_CAP + 1 }, (_, i) => i + 2),
  ])('rejects unsafe request pids %j', (...pids) => {
    expect(StopDetachedProcessesSchema.safeParse({ pids }).success).toBe(false);
  });
});

describe('GET /v1/chats', () => {
  it('hands the service the page the query names', async () => {
    const listChats = vi.fn(async () => []);
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { chatService: { listChats } });

    await controller.listChats(
      listChatsQuerySchema.parse({
        scope: 'archived',
        limit: '50',
        beforeCreatedAt: '2026-10-01T10:00:00.000Z',
        beforeId: 'run-9',
      }),
    );

    expect(listChats).toHaveBeenCalledWith(
      'archived',
      {
        limit: 50,
        before: {
          createdAt: new Date('2026-10-01T10:00:00.000Z'),
          id: 'run-9',
        },
      },
      { includeSystem: false },
    );
  });

  it('asks for the system chats only when the query says includeSystem=true', async () => {
    const listChats = vi.fn(async () => []);
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { chatService: { listChats } });

    await controller.listChats(
      listChatsQuerySchema.parse({ includeSystem: 'true' }),
    );
    await controller.listChats(
      listChatsQuerySchema.parse({ includeSystem: 'false' }),
    );

    expect(listChats).toHaveBeenNthCalledWith(
      1,
      'active',
      {},
      {
        includeSystem: true,
      },
    );
    expect(listChats).toHaveBeenNthCalledWith(
      2,
      'active',
      {},
      {
        includeSystem: false,
      },
    );
  });
});

describe('GET /v1/chats/:runId/items', () => {
  it('hands the history service the one delegate the query names, and no other conversation', async () => {
    const read = vi.fn(async () => ({ items: [], anchors: [] }));
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { history: { read } });

    await controller.getHistory(
      'run-1',
      historyQuerySchema.parse({ delegate: 'toolu_a', limit: '200' }),
    );

    expect(read).toHaveBeenCalledWith(
      'run-1',
      -1,
      {
        limit: 200,
        beforeSeq: undefined,
        take: undefined,
        probe: false,
        overflow: undefined,
      },
      { delegate: 'toolu_a' },
    );
  });
});

describe('POST /v1/chats/:runId/actions/:seq/press|dismiss', () => {
  function actionController() {
    const actionPresses = {
      pressChat: vi.fn(async () => ({ outcome: {} })),
      dismissChat: vi.fn(async () => ({ outcome: {} })),
    };
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { actionPresses });
    return { controller, actionPresses };
  }

  it('records a press through the gateway as remote, and one without the stamp as desktop', async () => {
    const { controller, actionPresses } = actionController();

    await controller.pressAction(
      RUN,
      4,
      { clientMessageId: 'c1' },
      {
        'x-geniro-via': 'remote',
      },
    );
    await controller.pressAction(RUN, 4, { clientMessageId: 'c2' }, {});

    expect(actionPresses.pressChat.mock.calls).toEqual([
      [RUN, 4, 'c1', 'remote'],
      [RUN, 4, 'c2', 'desktop'],
    ]);
  });

  it('records a dismissal through the gateway as remote', async () => {
    const { controller, actionPresses } = actionController();

    await controller.dismissAction(RUN, 4, { 'x-geniro-via': 'remote' });

    expect(actionPresses.dismissChat).toHaveBeenCalledWith(RUN, 4, 'remote');
  });
});

describe('POST /v1/chats/:runId/archive', () => {
  function archiveController(
    archive: (runId: string, closeTaskId?: string) => Promise<unknown>,
  ) {
    const archiveLessons = new ArchiveLessonsRegistry();
    const chatService = { archive: vi.fn(archive) };
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { archiveLessons, chatService });
    return { controller, archiveLessons, chatService };
  }

  it.each(['reflect', 'skip'] as const)(
    "hands the dialog's %s to the lessons before the archive lands",
    async (lessons) => {
      let heldAtArchive: string | undefined;
      const { controller, archiveLessons } = archiveController(async (id) => {
        heldAtArchive = archiveLessons.take(id);
        return { id };
      });

      await controller.archive(RUN, { lessons });

      expect(heldAtArchive).toBe(lessons);
    },
  );

  it('holds nothing when the archive names no choice', async () => {
    const { controller, archiveLessons } = archiveController(async (id) => ({
      id,
    }));

    await controller.archive(RUN, {});

    expect(archiveLessons.take(RUN)).toBeUndefined();
  });

  it('drops the choice when the archive fails', async () => {
    const { controller, archiveLessons } = archiveController(async () => {
      throw new Error('no such run');
    });

    await expect(
      controller.archive(RUN, { lessons: 'reflect' }),
    ).rejects.toThrow('no such run');

    expect(archiveLessons.take(RUN)).toBeUndefined();
  });

  it('keeps the choice when the thread was filed and only its card was not closed', async () => {
    const { controller, archiveLessons, chatService } = archiveController(
      async () => {
        throw new BadRequestException(ARCHIVED_CARD_NOT_CLOSED, 'not closed');
      },
    );

    await expect(
      controller.archive(RUN, { lessons: 'reflect', closeTaskId: 'task-1' }),
    ).rejects.toThrow('not closed');

    expect(chatService.archive).toHaveBeenCalledWith(RUN, 'task-1');
    expect(archiveLessons.take(RUN)).toBe('reflect');
  });
});

describe('POST /v1/chats/:runId/messages', () => {
  const pressTrace = {
    pressedAt: '2026-12-12T10:00:00.000+00:00',
    decision: 'queue' as const,
    rule: 'run-busy' as const,
    drainKicked: true,
  };

  it('hands the press trace to the chat service with the message', async () => {
    const chatService = { sendMessage: vi.fn(async () => ({ id: 'item-1' })) };
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { chatService });

    await controller.sendMessage(RUN, {
      text: 'hello',
      clientMessageId: 'cm-1',
      pressTrace,
      resends: ['d-1'],
    });

    expect(chatService.sendMessage).toHaveBeenCalledWith(
      RUN,
      'hello',
      undefined,
      expect.objectContaining({
        clientMessageId: 'cm-1',
        pressTrace,
        resends: ['d-1'],
        typedAt: '2026-12-12T10:00:00.000Z',
      }),
    );
  });

  it('takes a well-formed press trace and refuses one with an unknown rule or a time without its zone', () => {
    expect(
      sendMessageSchema.safeParse({ text: 'hi', pressTrace }).success,
    ).toBe(true);
    expect(
      sendMessageSchema.safeParse({
        text: 'hi',
        pressTrace: { ...pressTrace, pressedAt: new Date().toISOString() },
      }).success,
    ).toBe(true);
    expect(
      sendMessageSchema.safeParse({
        text: 'hi',
        pressTrace: { ...pressTrace, rule: 'later' },
      }).success,
    ).toBe(false);
    expect(
      sendMessageSchema.safeParse({
        text: 'hi',
        pressTrace: { ...pressTrace, pressedAt: 'yesterday' },
      }).success,
    ).toBe(false);
  });
});

describe('GET /v1/chats/:runId/export', () => {
  function appOver(chatExport: { export: () => Promise<Readable> }) {
    const controller = Object.create(
      ChatController.prototype,
    ) as ChatController;
    Object.assign(controller, { chatExport });
    const app = fastify();
    app.get('/export', async (_request, reply) => {
      await controller.exportChat(RUN, reply);
      return reply;
    });
    return app;
  }

  it('sends the document as JSON', async () => {
    const answer = await appOver({
      export: async () => Readable.from(['{"items":[', ']}']),
    }).inject('/export');

    expect(answer.headers['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    expect(answer.json()).toEqual({ items: [] });
  });

  it('refuses a chat that is gone before it sends anything', async () => {
    const answer = await appOver({
      export: async () => {
        throw new NotFoundException('RUN_NOT_FOUND', 'gone');
      },
    }).inject('/export');

    expect(answer.statusCode).not.toBe(200);
    expect(answer.body).toContain('gone');
  });
});
