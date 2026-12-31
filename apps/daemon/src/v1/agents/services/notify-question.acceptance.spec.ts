import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { commandCenterDb } from '../../command-center/__tests__/command-center-db';
import type { ItemWire } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { ThreadMessageDao } from '../dao/thread-message.dao';
import { readUserFlag, writeUserFlag } from '../utils/user-flag';
import { AgentEventBus } from './agent-events.bus';
import { NotifyBroker } from './notify.broker';

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

const QUESTION = [
  { question: 'Which format ships first?', options: [{ label: 'CSV' }] },
];

describe('a flag on a thread whose agents ask the user a question', () => {
  let db: Db;
  let bus: AgentEventBus;
  let broker: NotifyBroker;

  const FLAG_SEQ = 10;

  beforeEach(async () => {
    db = await commandCenterDb();
    bus = new AgentEventBus();
    await db.seedRun('thread', {
      userFlag: writeUserFlag({
        message: 'Try the build and choose a format',
        seq: FLAG_SEQ,
        at: new Date(0).toISOString(),
        memberId: null,
      }),
    });
    broker = new NotifyBroker(
      db.em,
      new RunDao(db.em),
      bus,
      new ThreadMessageDao(db.em),
      new ItemDao(db.em),
    );
    broker.onModuleInit();
  });

  afterEach(async () => {
    broker.onModuleDestroy();
    await db.orm.close(true);
  });

  const asks = (seq: number, id: string, questions: unknown = QUESTION) =>
    db.seedItem('thread', seq, new Date(), 'approval_request', {
      id,
      toolName: 'any-tool',
      questions,
    });

  const verdict = async (
    seq: number,
    payload: { id: string; allow: boolean; answer?: string },
  ) => {
    await db.seedItem('thread', seq, new Date(), 'approval_verdict', payload);
    bus.publish({
      runId: 'thread',
      item: { seq, kind: 'approval_verdict', role: null, payload } as ItemWire,
    });
    // Writes of one run are serialized, so this one ends after the row's.
    await broker.clear('thread', -1);
  };

  const standingFlag = async () =>
    readUserFlag(await new RunDao(db.em).userFlagOf('thread', db.em.fork()))
      ?.message ?? null;

  it.each([
    ['before', FLAG_SEQ - 1],
    ['after', FLAG_SEQ + 1],
  ])(
    'comes down once the user answers, the question asked %s it was raised',
    async (_when, askedAt) => {
      await asks(askedAt, 'card');
      expect(await standingFlag()).not.toBeNull();

      await verdict(20, { id: 'card', allow: true, answer: 'CSV' });

      expect(await standingFlag()).toBeNull();
    },
  );

  it('comes down on a secret answer, which its row does not carry', async () => {
    await asks(11, 'card');
    await verdict(20, { id: 'card', allow: true });

    expect(await standingFlag()).toBeNull();
  });

  it('stands when it was raised after the answer', async () => {
    await asks(7, 'card');
    await verdict(8, { id: 'card', allow: true, answer: 'CSV' });

    expect(await standingFlag()).toBe('Try the build and choose a format');
  });

  it('stands when the user skips the question', async () => {
    await asks(11, 'card');
    await verdict(20, { id: 'card', allow: false });

    expect(await standingFlag()).toBe('Try the build and choose a format');
  });

  it('stands when the user only allows a command', async () => {
    await asks(11, 'card', null);
    await verdict(20, { id: 'card', allow: true });

    expect(await standingFlag()).toBe('Try the build and choose a format');
  });
});
