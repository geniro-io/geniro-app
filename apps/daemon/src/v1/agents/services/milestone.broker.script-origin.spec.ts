import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it } from 'vitest';

import type { ItemWire, MilestonePayload } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { MilestoneBroker } from './milestone.broker';

function harness() {
  const written: { memberId: string | null; payload: MilestonePayload }[] = [];
  const itemDao = {
    newestRowsOfKinds: () => Promise.resolve([]),
  } as unknown as ItemDao;
  const broker = new MilestoneBroker(
    { fork: () => ({}) } as unknown as EntityManager,
    itemDao,
  );
  broker.register('run', 'senior', {
    persistItem: (memberId, _kind, _role, payload) => {
      written.push({ memberId, payload: payload as MilestonePayload });
      return Promise.resolve({ seq: written.length } as ItemWire);
    },
    recorder: () => ({
      memberId: 'senior',
      conversationId: null,
      callId: null,
    }),
  });
  return { broker, written };
}

const STEP = { text: 'Found the cause', kind: 'problem' } as const;

describe('MilestoneBroker stamps the milestone row a script call writes', () => {
  it('writes the origin it is given on the saved milestone row as its scriptCallId', async () => {
    const { broker, written } = harness();

    await broker.record('run', 'senior', 'caller', STEP, {
      scriptCallId: 'x1#2',
    });

    expect(written[0]?.payload).toMatchObject({
      text: 'Found the cause',
      scriptCallId: 'x1#2',
    });
  });

  it('writes no scriptCallId on a milestone recorded outside any script', async () => {
    const { broker, written } = harness();

    await broker.record('run', 'senior', 'caller', STEP);

    expect(written[0]?.payload).toMatchObject({ text: 'Found the cause' });
    expect(written[0]?.payload).not.toHaveProperty('scriptCallId');
  });
});
