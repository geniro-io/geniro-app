import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import type { TaskDao } from '../../tasks/dao/task.dao';
import { TaskEventBus } from '../../tasks/services/task-events.bus';
import { commandCenterDb } from '../__tests__/command-center-db';
import type { CommandCenterService } from './command-center.service';
import type { CommandCenterEventBus } from './command-center-events.bus';
import { CommandCenterEventsService } from './command-center-events.service';

const MANAGER = 'manager-1';
const SENT_AT = new Date('2026-11-17T10:00:00.000Z');

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

describe('CommandCenterEventsService', () => {
  let db: Db;
  let agents: AgentEventBus;
  let events: { publishChanged: ReturnType<typeof vi.fn> };
  let board: { managerRunId: ReturnType<typeof vi.fn> };
  let service: CommandCenterEventsService;

  beforeEach(async () => {
    db = await commandCenterDb();
    const machines = new MachineRuns();
    machines.add('there', 'dev-server');
    agents = new AgentEventBus(undefined, machines);
    events = { publishChanged: vi.fn() };
    board = { managerRunId: vi.fn(() => Promise.resolve(MANAGER)) };
    service = new CommandCenterEventsService(
      db.em,
      agents,
      new TaskEventBus(),
      { getById: vi.fn() } as unknown as TaskDao,
      board as unknown as CommandCenterService,
      events as unknown as CommandCenterEventBus,
    );
    service.onModuleInit();
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await db.orm.close(true);
  });

  it.each([
    [MANAGER, 'thread-1'],
    ['thread-1', MANAGER],
  ])(
    "re-reads the thread's card after a message from %s to %s",
    async (fromRunId, toRunId) => {
      agents.publishThreadMessageSent({
        messageId: 'm-1',
        fromRunId,
        toRunId,
        at: SENT_AT,
        expectsReply: false,
      });

      await vi.waitFor(() =>
        expect(events.publishChanged).toHaveBeenCalledWith(
          ['thread-1'],
          'items',
        ),
      );
    },
  );

  it("re-reads a thread's card once the manager's reply credit on it is spent", () => {
    agents.publishReplyCreditSpent({ fromRunId: MANAGER, toRunId: 'thread-1' });

    expect(events.publishChanged).toHaveBeenCalledWith(['thread-1'], 'items');
  });

  it("re-reads a thread's card as its hold, sub-agents, commands and monitors start and end, so its column follows", () => {
    for (const count of [
      { holdingFor: 1 },
      { subagentsOut: 1 },
      { shellsOpen: 1 },
      { monitorsOpen: 1 },
      { holdingFor: 0, subagentsOut: 0, shellsOpen: 0, monitorsOpen: 0 },
    ]) {
      agents.publishRunStatus({ runId: 'thread-1', status: null, ...count });
    }

    expect(events.publishChanged).toHaveBeenCalledTimes(5);
    expect(events.publishChanged).toHaveBeenCalledWith(['thread-1'], 'status');
  });

  it('re-reads the card of a chat on another machine, so what it asks shows under Needs you and goes once answered', () => {
    agents.publishRunStatus({ runId: 'there', status: 'running' });
    expect(events.publishChanged).toHaveBeenLastCalledWith(['there'], 'status');

    agents.publishRunsChanged([{ id: 'there' }] as unknown as RunWire[]);
    expect(events.publishChanged).toHaveBeenLastCalledWith(
      ['there'],
      'refiled',
    );
  });

  it('re-reads the cards of every thread archived or unarchived anywhere', () => {
    agents.publishRunsChanged([
      { id: 'thread-1' },
      { id: 'thread-2' },
    ] as unknown as RunWire[]);

    expect(events.publishChanged).toHaveBeenCalledWith(
      ['thread-1', 'thread-2'],
      'refiled',
    );
  });

  it('re-reads the card of a thread deleted anywhere, so every board drops it', () => {
    agents.publishRunDeleted('thread-1');

    expect(events.publishChanged).toHaveBeenCalledWith(['thread-1'], 'deleted');
  });

  it('relays nothing for a message between two threads', async () => {
    agents.publishThreadMessageSent({
      messageId: 'm-3',
      fromRunId: 'thread-1',
      toRunId: 'thread-2',
      at: SENT_AT,
      expectsReply: false,
    });

    await vi.waitFor(() => expect(board.managerRunId).toHaveBeenCalledTimes(1));
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    expect(events.publishChanged).not.toHaveBeenCalled();
  });
});
