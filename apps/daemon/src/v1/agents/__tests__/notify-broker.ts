import type { EntityManager } from '@mikro-orm/sqlite';

import type { ItemWire, UserFlagPayload } from '../chat.types';
import type { RunDao } from '../dao/run.dao';
import type { ThreadMessageDao } from '../dao/thread-message.dao';
import { AgentEventBus } from '../services/agent-events.bus';
import { NotifyBroker, type NotifySink } from '../services/notify.broker';

/** A NotifyBroker whose run column writes go nowhere. */
export function notifyBrokerForSpecs(
  bus: AgentEventBus = new AgentEventBus(),
  runDao: Partial<RunDao> = {},
): NotifyBroker {
  return new NotifyBroker(
    { fork: () => ({}) } as unknown as EntityManager,
    {
      updateWithoutActivity: async () => undefined,
      clearUserFlag: async () => false,
      userFlagOf: async () => null,
      ...runDao,
    } as unknown as RunDao,
    bus,
    { listByIds: async () => [] } as unknown as ThreadMessageDao,
  );
}

/** A notify sink that keeps each raised flag's message in `sent`. */
export function notifySinkFor(sent: string[], memberId = 'agent'): NotifySink {
  let seq = 0;
  return {
    persistItem: async (member, kind, role, payload) => {
      sent.push((payload as UserFlagPayload).message);
      seq += 1;
      const row: ItemWire = {
        id: `item-${seq}`,
        runId: 'run-1',
        memberId: member,
        seq,
        kind,
        role,
        payload,
        createdAt: new Date(0).toISOString(),
        inCall: null,
      };
      return row;
    },
    recorder: () => ({ memberId, conversationId: null, callId: null }),
  };
}
