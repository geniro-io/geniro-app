import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import { ChatAskSchema } from '../../machines/machines.types';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import {
  notifyBrokerForSpecs,
  notifySinkFor,
} from '../__tests__/notify-broker';
import type { ItemWire, RunStatusEvent } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type { ThreadMessageDao } from '../dao/thread-message.dao';
import { writeUserFlag } from '../utils/user-flag';
import { AgentEventBus } from './agent-events.bus';
import type { ItemCallIndexService } from './item-call-index.service';
import type { ItemSeqAllocator } from './item-seq.allocator';
import { NotifyBroker } from './notify.broker';

function userMessage(extra: Partial<ItemWire> = {}): ItemWire {
  return {
    id: 'item-u',
    runId: 'run-1',
    memberId: null,
    seq: 12,
    kind: 'message',
    role: 'user',
    payload: { text: 'Looks good' },
    createdAt: new Date(0).toISOString(),
    inCall: null,
    ...extra,
  };
}

describe('NotifyBroker', () => {
  it('offers a sink only in the conversations its predicate names', () => {
    const notices = notifyBrokerForSpecs();
    notices.register('run-1', 'lead', notifySinkFor([], 'lead'), {
      offeredTo: (conversationId) => conversationId === null,
    });

    expect(notices.canNotify('run-1', 'lead', null)).toBe(true);
    expect(notices.canNotify('run-1', 'lead', 'call-1')).toBe(false);
    expect(notices.canNotify('run-1', 'other', null)).toBe(false);
    expect(notices.holdsSink('run-1', 'lead')).toBe(true);
    expect(notices.holdsSink('run-1', 'other')).toBe(false);
  });

  it('writes the flag row, raises the flag on the run and announces both', async () => {
    const bus = new AgentEventBus();
    const statuses: RunStatusEvent[] = [];
    bus.allStatuses().subscribe((event) => statuses.push(event));
    const updateWithoutActivity = vi.fn(async () => undefined);
    const notices = notifyBrokerForSpecs(bus, { updateWithoutActivity });
    const sent: string[] = [];
    notices.register('run-1', 'agent', notifySinkFor(sent));

    await expect(
      notices.notify('run-1', 'agent', 'caller', 'The dev server is ready.'),
    ).resolves.toEqual({ status: 'sent', seq: 1 });

    expect(sent).toEqual(['The dev server is ready.']);
    const flag = {
      message: 'The dev server is ready.',
      seq: 1,
      at: new Date(0).toISOString(),
      memberId: 'agent',
      action: null,
    };
    expect(updateWithoutActivity).toHaveBeenCalledWith(
      'run-1',
      { userFlag: JSON.stringify(flag) },
      expect.anything(),
    );
    expect(statuses).toEqual([
      expect.objectContaining({
        runId: 'run-1',
        status: null,
        notify: 'The dev server is ready.',
        flag,
      }),
    ]);
  });

  it('answers unavailable with no sink, writing nothing', async () => {
    const updateWithoutActivity = vi.fn(async () => undefined);
    const notices = notifyBrokerForSpecs(new AgentEventBus(), {
      updateWithoutActivity,
    });

    await expect(
      notices.notify('run-1', 'agent', 'caller', 'Ready.'),
    ).resolves.toMatchObject({ status: 'unavailable' });
    expect(updateWithoutActivity).not.toHaveBeenCalled();
  });

  it("lowers the flag on the user's own message to the thread and announces it", async () => {
    const bus = new AgentEventBus();
    const statuses: RunStatusEvent[] = [];
    bus.allStatuses().subscribe((event) => statuses.push(event));
    const clearUserFlag = vi.fn(async () => true);
    const notices = notifyBrokerForSpecs(bus, { clearUserFlag });
    notices.onModuleInit();

    bus.publish({ runId: 'run-1', item: userMessage() });
    await vi.waitFor(() => expect(statuses).toHaveLength(1));

    expect(clearUserFlag).toHaveBeenCalledWith('run-1', expect.anything());
    expect(statuses[0]).toEqual({ runId: 'run-1', status: null, flag: null });
    notices.onModuleDestroy();
  });

  it('announces nothing when no flag stood', async () => {
    const bus = new AgentEventBus();
    const statuses: RunStatusEvent[] = [];
    bus.allStatuses().subscribe((event) => statuses.push(event));
    const clearUserFlag = vi.fn(async () => false);
    const notices = notifyBrokerForSpecs(bus, { clearUserFlag });

    await notices.clear('run-1');

    expect(clearUserFlag).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([]);
  });

  it.each([
    ['an agent message', userMessage({ role: 'assistant' })],
    ['a row filed in a call', userMessage({ inCall: 'call-1' })],
    [
      'a message to a call',
      userMessage({ payload: { text: 'go', callId: 'call-1' } }),
    ],
    [
      "a delegate's message",
      userMessage({ payload: { text: 'go', parentToolUseId: 'tool-1' } }),
    ],
    ['another kind of row', userMessage({ kind: 'user_flag' })],
  ])('leaves the flag standing on %s', async (_label, item) => {
    const bus = new AgentEventBus();
    const clearUserFlag = vi.fn(async () => true);
    const notices = notifyBrokerForSpecs(bus, { clearUserFlag });
    notices.onModuleInit();

    bus.publish({ runId: 'run-1', item });
    await Promise.resolve();

    expect(clearUserFlag).not.toHaveBeenCalled();
    notices.onModuleDestroy();
  });

  it('lowers only the flag raised at the seq it is given', async () => {
    const clearUserFlag = vi.fn(async () => true);
    const notices = notifyBrokerForSpecs(new AgentEventBus(), {
      userFlagOf: async () =>
        writeUserFlag({
          message: 'Look',
          seq: 9,
          at: new Date(0).toISOString(),
          memberId: null,
        }),
      clearUserFlag,
    });

    await notices.clear('run-1', 7);
    expect(clearUserFlag).not.toHaveBeenCalled();
    await notices.clear('run-1', 9);
    expect(clearUserFlag).toHaveBeenCalledTimes(1);
  });

  it('never puts a flag of geniro’s own over one that stands', async () => {
    const insert = vi.fn();
    const notices = new NotifyBroker(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        userFlagOf: async () =>
          writeUserFlag({
            message: 'Pick a plan',
            seq: 9,
            at: new Date(0).toISOString(),
            memberId: 'agent',
          }),
      } as unknown as RunDao,
      new AgentEventBus(),
      {} as ThreadMessageDao,
      { insert } as unknown as ItemDao,
      {} as ItemCallIndexService,
      { reserve: async () => 10 } as unknown as ItemSeqAllocator,
    );

    await expect(
      notices.raiseByGeniro('run-1', 'The checks still fail.'),
    ).resolves.toBeNull();
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    'asked by the Mac of the chat, puts its flag over one that stands only when told to: %s',
    async (replaces, written) => {
      const reserve = vi.fn(async () => {
        throw new Error('no row is written here');
      });
      const acts = new MachineActs(new MachineRuns());
      const notices = new NotifyBroker(
        { fork: () => ({}) } as unknown as EntityManager,
        {
          userFlagOf: async () =>
            writeUserFlag({
              message: 'Pick a plan',
              seq: 9,
              at: new Date(0).toISOString(),
              memberId: 'agent',
            }),
        } as unknown as RunDao,
        new AgentEventBus(),
        {} as ThreadMessageDao,
        {} as ItemDao,
        {} as ItemCallIndexService,
        { reserve } as unknown as ItemSeqAllocator,
        acts,
      );
      notices.onModuleInit();

      await acts.perform(
        'run-1',
        ChatAskSchema.parse({
          kind: 'raiseFlag',
          message: 'The next plan is ready.',
          action: 'approve',
          replaces,
        }),
      );

      expect(reserve).toHaveBeenCalledTimes(written);
      notices.onModuleDestroy();
    },
  );

  it('says which flag an agent’s new one replaced', async () => {
    const notices = notifyBrokerForSpecs(new AgentEventBus(), {
      userFlagOf: async () =>
        writeUserFlag({
          message: 'The checks still fail.',
          seq: 9,
          at: new Date(0).toISOString(),
          memberId: null,
        }),
    });
    const lowered: unknown[] = [];
    notices.onLowered((event) => lowered.push(event));
    notices.register('run-1', 'agent', notifySinkFor([]));

    await notices.notify('run-1', 'agent', 'caller', 'Pick a plan');

    expect(lowered).toEqual([{ runId: 'run-1', seq: 9, by: 'replaced' }]);
  });

  it('logs a failed lowering and never throws', async () => {
    const notices = notifyBrokerForSpecs(new AgentEventBus(), {
      clearUserFlag: async () => {
        throw new Error('disk full');
      },
    });

    await expect(notices.clear('run-1')).resolves.toBeUndefined();
  });
});
