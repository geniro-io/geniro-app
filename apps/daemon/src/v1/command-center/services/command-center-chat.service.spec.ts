import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ChatService } from '../../agents/services/chat.service';
import type { RunAgentCopy } from '../../agents/utils/run-agent-copy';
import type { MachineLinks } from '../../machines/services/machine-links.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { TeamMember } from '../../teams/teams.types';
import { commandCenterDb } from '../__tests__/command-center-db';
import type { StartCommandCenterChatInput } from '../command-center.types';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { StandingPermissionDao } from '../dao/standing-permission.dao';
import { UserItemDao } from '../dao/user-item.dao';
import { managerFolderPath } from '../utils/manager-folder';
import type { CommandCenterService } from './command-center.service';
import { CommandCenterChatService } from './command-center-chat.service';
import type { CommandCenterEventBus } from './command-center-events.bus';
import type { CommandCenterStartGroupsService } from './command-center-start-groups.service';
import { UserItemsService } from './user-items.service';

const MANAGER = 'manager-1';
const START = { agentKind: 'claude' } as StartCommandCenterChatInput;

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

describe('CommandCenterChatService', () => {
  let db: Db;
  let created: RunWire;
  let current: RunWire | null;
  let chats: {
    findCommandCenterChat: ReturnType<typeof vi.fn>;
    createChat: ReturnType<typeof vi.fn>;
    refreshTeamInstructions: ReturnType<typeof vi.fn>;
    offeredApproval: ReturnType<typeof vi.fn>;
    initialApproval: Mock;
    followSavedAgent: Mock;
    deleteCommandCenterChats: ReturnType<typeof vi.fn>;
    moveChatFolder: Mock;
    useCommandCenter: Mock;
  };
  let board: {
    activeThreads: ReturnType<typeof vi.fn>;
    columnsOf: ReturnType<typeof vi.fn>;
  };
  let events: { publishChanged: ReturnType<typeof vi.fn> };
  let roster: CommandCenterRosterDao;
  let agentAlone: Mock;
  let service: CommandCenterChatService;

  async function handlesOf(): Promise<
    { thread: string; handle: string; left: boolean }[]
  > {
    return (await roster.listOf(MANAGER))
      .map((row) => ({
        thread: row.threadRunId,
        handle: row.handle,
        left: row.leftAt !== null,
      }))
      .sort((a, b) => a.thread.localeCompare(b.thread));
  }

  beforeEach(async () => {
    db = await commandCenterDb();
    await db.seedRun(MANAGER, { commandCenter: true, title: 'Manager' });
    await db.seedRun('thread-1', { title: 'Billing cache' });
    await db.seedRun('thread-2', { title: 'Docs' });
    await db.seedRun('thread-3', { title: 'Invoices' });

    created = { id: MANAGER } as unknown as RunWire;
    current = null;
    chats = {
      findCommandCenterChat: vi.fn(() => Promise.resolve(current)),
      createChat: vi.fn(() => {
        current = created;
        return Promise.resolve(created);
      }),
      refreshTeamInstructions: vi.fn(() => Promise.resolve()),
      offeredApproval: vi.fn(
        (_: string, approval: string | undefined) => approval,
      ),
      initialApproval: vi.fn(
        (_: string, approval: string | undefined) => approval ?? 'ask',
      ),
      followSavedAgent: vi.fn(() => Promise.resolve(null)),
      deleteCommandCenterChats: vi.fn(() => Promise.resolve({ deleted: 2 })),
      moveChatFolder: vi.fn(() => Promise.resolve(false)),
      useCommandCenter: vi.fn(),
    };
    board = {
      activeThreads: vi.fn(() =>
        Promise.resolve({ managerRunId: MANAGER, runs: [] }),
      ),
      columnsOf: vi.fn(() => Promise.resolve(new Map())),
    };
    events = { publishChanged: vi.fn() };
    roster = new CommandCenterRosterDao(db.em);
    agentAlone = vi.fn();

    service = new CommandCenterChatService(
      db.em,
      chats as unknown as ChatService,
      {
        listRuns: vi.fn(() => Promise.resolve([])),
      } as unknown as TeamExecutorService,
      new AgentEventBus(),
      roster,
      board as unknown as CommandCenterService,
      events as unknown as CommandCenterEventBus,
      { agentAlone } as unknown as TeamOverlayService,
      {
        all: () => [
          {
            id: 'dev',
            state: 'no-answer',
            silentSince: '2026-12-31T10:00:00.000Z',
          },
        ],
      } as unknown as MachineLinks,
      {
        turnNote: async () => null,
      } as unknown as CommandCenterStartGroupsService,
      new StandingPermissionDao(db.em),
    );
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('tells the manager a silent server has not answered, not that its thread works', async () => {
    let suffix: ((runId: string) => Promise<string | null>) | undefined;
    Object.assign(chats, {
      useCommandCenter: (source: {
        statusSuffix: (runId: string) => Promise<string | null>;
      }) => {
        suffix = source.statusSuffix;
      },
    });
    const run = {
      id: 'thread-1',
      title: 'Billing cache',
      status: 'running',
    } as unknown as RunWire;
    board.activeThreads.mockResolvedValue({
      managerRunId: MANAGER,
      runs: [run],
    });
    Object.assign(board, {
      managerRunId: async () => MANAGER,
      cardsOf: async () => [
        {
          run: {
            id: 'thread-1',
            machine: {
              id: 'dev',
              gone: false,
              heardAt: '2026-12-31T09:00:00.000Z',
            },
            pullRequests: [],
            lastActivityAt: null,
          },
          column: 'working',
          contact: { awaitingReply: false },
        },
      ],
    });
    await roster.join(MANAGER, ['thread-1'], 'auto', new Date());
    service.onModuleInit();

    expect(await suffix!(MANAGER)).toContain('· no answer since ');
    expect(await suffix!(MANAGER)).not.toContain('working');
  });

  describe('open', () => {
    it('opens one manager chat for racing opens, and reopens that same chat afterwards', async () => {
      const [first, second] = await Promise.all([
        service.open(START),
        service.open(START),
      ]);

      expect(second).toBe(first);
      expect(chats.createChat).toHaveBeenCalledTimes(1);
      expect(chats.createChat).toHaveBeenCalledWith(
        expect.objectContaining({
          commandCenter: true,
          projectId: null,
          title: 'Manager',
          cwd: managerFolderPath(),
        }),
      );
      expect(existsSync(managerFolderPath())).toBe(true);
      expect(managerFolderPath()).not.toBe(homedir());

      const again = await service.open(START);

      expect(again).toBe(created);
      expect(chats.createChat).toHaveBeenCalledTimes(1);
      expect(chats.refreshTeamInstructions).toHaveBeenCalledWith(
        MANAGER,
        expect.any(String),
      );
    });

    it("re-briefs an existing manager with the user's standing instructions, and drops them once cleared", async () => {
      current = { id: MANAGER, cwd: managerFolderPath() } as unknown as RunWire;

      service.setInstructions('Answer in Russian.');
      await service.open(START);
      service.setInstructions('');
      await service.open(START);

      const [withText, without] = chats.refreshTeamInstructions.mock.calls.map(
        (call) => call[1] as string,
      );
      expect(withText).toContain(
        "## The user's standing instructions for you\n\nAnswer in Russian.",
      );
      expect(without).not.toContain("The user's standing instructions");
    });

    it('re-briefs byte for byte the same when a roster thread finishes, so a finish never rewrites the brief', async () => {
      current = { id: MANAGER, cwd: managerFolderPath() } as unknown as RunWire;
      board.activeThreads.mockResolvedValue({
        managerRunId: MANAGER,
        runs: [
          { id: 'thread-1', title: 'Billing cache', status: 'completed' },
        ] as unknown as RunWire[],
      });
      board.columnsOf.mockResolvedValue(new Map([['thread-1', 'working']]));
      await service.open(START);
      board.columnsOf.mockResolvedValue(new Map([['thread-1', 'done']]));
      await service.open(START);

      const [working, finished] = chats.refreshTeamInstructions.mock.calls.map(
        (call) => call[1] as string,
      );
      expect(working).toContain('- t1 · Billing cache');
      expect(finished).toBe(working);
    });

    it("creates the manager chat with the user's standing instructions in its brief", async () => {
      service.setInstructions('Keep reports to one line.');

      await service.open(START);

      expect(chats.createChat).toHaveBeenCalledWith(
        expect.objectContaining({
          teamInstructions: expect.stringContaining(
            'Keep reports to one line.',
          ) as unknown,
        }),
      );
    });

    it('moves an existing manager chat into its own folder and answers it as moved', async () => {
      current = { id: MANAGER, cwd: homedir() } as unknown as RunWire;
      const moved = {
        id: MANAGER,
        cwd: managerFolderPath(),
      } as unknown as RunWire;
      chats.moveChatFolder.mockImplementation(() => {
        current = moved;
        return Promise.resolve(true);
      });

      const opened = await service.open(START);

      expect(chats.moveChatFolder).toHaveBeenCalledWith(
        MANAGER,
        managerFolderPath(),
      );
      expect(opened).toBe(moved);
      expect(chats.createChat).not.toHaveBeenCalled();
    });
  });

  describe('with a saved agent', () => {
    const TONY: TeamMember = {
      id: 'tony',
      name: 'Tony Stark',
      agent: 'codex',
      approval: 'auto',
      instructions: 'Keep a decision log.',
      character: 'Dry humour.',
      model: 'gpt-5.4',
      configDir: '/profiles/tony',
      mcpDisabled: ['figma'],
      mcpAllowed: ['linear'],
      mcpRegistryDisabled: ['global/sentry'],
      mcpByAccount: [
        {
          agent: 'codex',
          configDir: '/profiles/tony',
          mcpDisabled: ['notion'],
        },
        { agent: 'codex', mcpDisabled: ['slack'] },
      ],
    };
    const WITH_TONY = {
      ...START,
      agentId: 'tony',
      model: 'opus',
      configDir: '/profiles/mine',
    } as StartCommandCenterChatInput;
    const agentIs = (member: TeamMember): void => {
      agentAlone.mockResolvedValue({
        agentId: member.id,
        team: { name: member.name, members: [member] },
      });
    };

    it("runs on the agent's own CLI, model and account, keeps its switches and briefs it under the manager's rules", async () => {
      agentIs(TONY);

      await service.open(WITH_TONY);

      const [made] = chats.createChat.mock.calls[0]!;
      expect(made).toMatchObject({
        commandCenter: true,
        agentKind: 'codex',
        model: 'gpt-5.4',
        configDir: '/profiles/tony',
        agent: {
          id: 'tony',
          copy: {
            name: 'Tony Stark',
            mcpDisabled: ['figma', 'notion'],
            mcpAllowed: ['linear'],
            mcpRegistryDisabled: ['global/sentry'],
          },
        },
      });
      const brief = (made as { teamInstructions: string }).teamInstructions;
      expect(brief.indexOf('Keep a decision log.')).toBeGreaterThan(-1);
      expect(brief.indexOf('Keep a decision log.')).toBeLessThan(
        brief.indexOf('# You are the command center manager'),
      );
    });

    it.each([
      ['auto', undefined, 'ask'],
      ['auto', 'auto', 'auto'],
      ['ask', 'auto', 'ask'],
      ['acceptEdits', 'auto', 'acceptEdits'],
    ] as const)(
      'an agent on %s under a manager set to %s runs on %s',
      async (own, picked, runs) => {
        agentIs({ ...TONY, approval: own });

        await service.open({ ...WITH_TONY, approval: picked });

        expect(chats.createChat).toHaveBeenCalledWith(
          expect.objectContaining({ approval: runs }),
        );
      },
    );

    it.each([
      ['with a saved agent', WITH_TONY],
      ['with none', START],
    ] as const)(
      'asks for a manager that only reads as it was sent, %s, so a CLI without that mode refuses it',
      async (_who, input) => {
        agentIs({ ...TONY, approval: 'auto' });
        chats.offeredApproval.mockReturnValue('ask');

        await service.open({ ...input, approval: 'plan' });

        expect(chats.createChat).toHaveBeenCalledWith(
          expect.objectContaining({ approval: 'plan' }),
        );
      },
    );

    it('starts nothing when the agent cannot work outside its project', async () => {
      agentAlone.mockRejectedValue(new Error('AGENT_NOT_HERE'));

      await expect(service.open(WITH_TONY)).rejects.toThrow('AGENT_NOT_HERE');

      expect(agentAlone).toHaveBeenCalledWith('tony', null);
      expect(chats.createChat).not.toHaveBeenCalled();
    });

    it("re-briefs a running manager from the agent's file as it reads now", async () => {
      current = { id: MANAGER, cwd: managerFolderPath() } as unknown as RunWire;
      agentIs({ ...TONY, instructions: 'Report twice a day.' });
      chats.followSavedAgent.mockImplementation(
        (_: string, read: (id: string) => Promise<RunAgentCopy>) =>
          read('tony'),
      );

      await service.open(START);

      expect(chats.refreshTeamInstructions).toHaveBeenCalledWith(
        MANAGER,
        expect.stringContaining('Report twice a day.'),
      );
    });
  });

  describe('addToRoster', () => {
    it('puts a thread on the roster under a fresh handle and announces the change once', async () => {
      await service.addToRoster(MANAGER, ['thread-1'], 'manager');

      expect(events.publishChanged).toHaveBeenCalledTimes(1);
      expect(events.publishChanged).toHaveBeenCalledWith(
        ['thread-1'],
        'roster',
      );
      expect(await handlesOf()).toEqual([
        { thread: 'thread-1', handle: 't1', left: false },
      ]);
    });

    it('writes the manager’s note on the thread it adds, and announces it', async () => {
      await service.addToRoster(
        MANAGER,
        ['thread-1'],
        'manager',
        'watch billing',
      );

      expect(
        (await roster.listOf(MANAGER)).map((row) => [
          row.threadRunId,
          row.note,
        ]),
      ).toEqual([['thread-1', 'watch billing']]);
      expect(events.publishChanged).toHaveBeenCalledTimes(1);
    });

    it('watches the thread it adds only when the manager asked to', async () => {
      await service.addToRoster(MANAGER, ['thread-1'], 'manager', null, true);
      await service.addToRoster(MANAGER, ['thread-2'], 'manager');

      expect(
        Object.fromEntries(
          (await roster.listOf(MANAGER)).map((row) => [
            row.threadRunId,
            row.watch,
          ]),
        ),
      ).toEqual({ 'thread-1': true, 'thread-2': false });
    });

    it('announces nothing for a thread already on the roster', async () => {
      await service.addToRoster(MANAGER, ['thread-1'], 'manager');
      await service.addToRoster(MANAGER, ['thread-1'], 'manager');

      expect(events.publishChanged).toHaveBeenCalledTimes(1);
      expect(await handlesOf()).toEqual([
        { thread: 'thread-1', handle: 't1', left: false },
      ]);
    });

    it('never reuses a handle once its thread has left, and gives a returning thread its own back', async () => {
      await service.addToRoster(MANAGER, ['thread-1', 'thread-2'], 'auto');
      board.activeThreads.mockResolvedValue({
        managerRunId: MANAGER,
        runs: [{ id: 'thread-2' }] as unknown as RunWire[],
      });
      await service.rosterThreads(MANAGER);

      await service.addToRoster(MANAGER, ['thread-3'], 'manager');

      expect(await handlesOf()).toEqual([
        { thread: 'thread-1', handle: 't1', left: true },
        { thread: 'thread-2', handle: 't2', left: false },
        { thread: 'thread-3', handle: 't3', left: false },
      ]);

      await service.addToRoster(MANAGER, ['thread-1'], 'manager');

      expect((await handlesOf())[0]).toEqual({
        thread: 'thread-1',
        handle: 't1',
        left: false,
      });
    });
  });

  it('tells the manager with every turn until when a thread may go on without the user, and since when it may not', async () => {
    const runs = [1, 2, 3, 4, 5].map(
      (nth) =>
        ({
          id: `thread-${nth}`,
          pullRequests: [],
          lastActivityAt: null,
        }) as unknown as RunWire,
    );
    const permissions = new StandingPermissionDao(db.em);
    const give = (threadRunId: string, expiresAt: Date) =>
      permissions.give({
        groupId: 'group',
        managerRunId: MANAGER,
        threadRunId,
        handle: 't1',
        words: 'go on without me',
        wordsRowId: 'row',
        expiresAt,
        machineId: null,
        machineName: null,
      });
    const later = new Date(Date.now() + 3_600_000);
    const takenBack = new Date(Date.now() - 60_000);
    await permissions.confirm(await give('thread-1', later));
    await give('thread-1', new Date(later.getTime() + 60_000));
    await give('thread-4', later);
    await permissions.askEnd(await give('thread-5', takenBack), 'user');
    await permissions.end(
      (await give('thread-2', later)).id,
      'user',
      takenBack,
    );
    await permissions.end(
      (await give('thread-3', later)).id,
      'withdrawn',
      takenBack,
    );
    Object.assign(board, {
      activeThreads: async () => ({ managerRunId: MANAGER, runs }),
      managerRunId: async () => MANAGER,
      cardsOf: async () =>
        runs.map((run) => ({
          run,
          column: 'working',
          contact: { awaitingReply: false },
        })),
    });
    Object.assign(service, { groups: { turnNote: async () => null } });
    service.onModuleInit();
    const [{ statusSuffix }] = chats.useCommandCenter.mock.calls[0] as [
      { statusSuffix: (chatRunId: string) => Promise<string> },
    ];

    const lines = (await statusSuffix(MANAGER)).split('\n');
    const [allowed, ended, never, unconfirmed, unheard] = (
      await handlesOf()
    ).map(({ handle }) =>
      lines.find((line) => line.startsWith(`- ${handle} `)),
    );

    expect(allowed).toContain(
      `may go on without the user until ${later.toISOString()}`,
    );
    expect(unconfirmed).not.toContain('may go on without the user');
    expect(unconfirmed).toContain('has not said that this arrived');
    expect(unheard).toContain('has not heard yet');
    expect(ended).toContain(takenBack.toISOString());
    expect(never).not.toContain('permission');
    service.onModuleDestroy();
  });

  describe('rosterThreads', () => {
    it('takes every thread that left the board off the roster at once, each time, and announces it', async () => {
      await service.addToRoster(MANAGER, ['thread-1', 'thread-2'], 'auto');
      events.publishChanged.mockClear();
      board.activeThreads.mockResolvedValue({
        managerRunId: MANAGER,
        runs: [{ id: 'thread-2' }] as unknown as RunWire[],
      });

      await service.rosterThreads(MANAGER);

      expect(events.publishChanged).toHaveBeenLastCalledWith(
        ['thread-1'],
        'roster',
      );

      board.activeThreads.mockResolvedValue({
        managerRunId: MANAGER,
        runs: [],
      });

      const threads = await service.rosterThreads(MANAGER);

      expect(threads).toEqual([]);
      expect(events.publishChanged).toHaveBeenLastCalledWith(
        ['thread-2'],
        'roster',
      );
      expect(await handlesOf()).toEqual([
        { thread: 'thread-1', handle: 't1', left: true },
        { thread: 'thread-2', handle: 't2', left: true },
      ]);
    });

    it("holds a project's threads alone on the roster of its own chat, numbered apart from the manager's", async () => {
      board.activeThreads.mockResolvedValue({
        managerRunId: MANAGER,
        runs: [
          { id: 'thread-1', project: { id: 'api', name: 'API' } },
          { id: 'thread-2', project: { id: 'web', name: 'Web' } },
          { id: 'thread-3', project: null },
        ] as unknown as RunWire[],
      });
      await service.rosterThreads(MANAGER);

      const own = await service.rosterThreads('project-chat', 'web');

      expect(own.map(({ entry }) => [entry.threadRunId, entry.handle])).toEqual(
        [['thread-2', 't1']],
      );
    });

    it('marks the roster threads whose board column is done, a failed one excepted', async () => {
      const runs = [
        { id: 'thread-1', title: 'Billing cache', status: 'completed' },
        { id: 'thread-2', title: 'Docs', status: 'completed' },
        { id: 'thread-3', title: 'Invoices', status: 'failed' },
      ] as unknown as RunWire[];
      board.activeThreads.mockResolvedValue({ managerRunId: MANAGER, runs });
      board.columnsOf.mockResolvedValue(
        new Map([
          ['thread-1', 'done'],
          ['thread-2', 'working'],
          ['thread-3', 'done'],
        ]),
      );

      const threads = await service.rosterThreads(MANAGER);

      expect(
        Object.fromEntries(
          threads.map(({ entry, done }) => [entry.threadRunId, done]),
        ),
      ).toEqual({ 'thread-1': true, 'thread-2': false, 'thread-3': false });
    });
  });

  describe('reset', () => {
    it("leaves the user's list as it was, the manager's own items included", async () => {
      const items = new UserItemsService(db.em, new UserItemDao(db.em), {
        publishItemsChanged: vi.fn(),
      } as unknown as CommandCenterEventBus);
      await items.addForManager({
        text: 'Merge it',
        action: 'merge',
        runId: 'thread-1',
        prUrl: null,
      });

      await service.reset();

      expect(await items.list()).toEqual([
        expect.objectContaining({ text: 'Merge it', runId: 'thread-1' }),
      ]);
    });

    it('discards the manager chat through the chat service and answers what it deleted', async () => {
      await expect(service.reset()).resolves.toEqual({ deleted: 2 });
      expect(chats.deleteCommandCenterChats).toHaveBeenCalledTimes(1);
    });
  });
});
