import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { threadInboxDb } from '../__tests__/thread-inbox-db';
import type { ItemWire, ThreadMessageRowEntry } from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { ThreadMessageDao } from '../dao/thread-message.dao';
import { threadMessagesRow } from '../utils/thread-message-text';
import { readUserFlag, writeUserFlag } from '../utils/user-flag';
import { NotifyBroker } from './notify.broker';
import { rowEntryOf } from './thread-inbox.service';

type Db = Awaited<ReturnType<typeof threadInboxDb>>;

describe('a flag answered through the command center’s manager', () => {
  let db: Db;
  let broker: NotifyBroker;

  const FLAGGED_AT = new Date('2026-01-01T10:00:00.000Z');
  const BEFORE = new Date('2026-01-01T09:00:00.000Z');
  const AFTER = new Date('2026-01-01T11:00:00.000Z');

  beforeEach(async () => {
    db = await threadInboxDb();
    await db.seedRun('manager', { commandCenter: true });
    await db.seedRun('project-chat', { editsProjectId: 'web' });
    await db.seedRun('peer');
    await db.seedRun('target', {
      userFlag: writeUserFlag({
        message: 'Turn the VPN on',
        seq: 3,
        at: FLAGGED_AT.toISOString(),
        memberId: null,
      }),
    });
    broker = new NotifyBroker(
      db.em,
      new RunDao(db.em),
      db.bus,
      new ThreadMessageDao(db.em),
    );
    broker.onModuleInit();
  });

  afterEach(async () => {
    broker.onModuleDestroy();
    await db.orm.close(true);
  });

  /** The row a turn writes once its agent holds the message, whichever way it came. */
  const agentReceives = async (
    fromRunId: string,
    createdAt: Date,
    forUser = false,
  ) =>
    agentTakes(
      rowEntryOf(await db.seedMessage({ fromRunId, createdAt, forUser })),
    );

  const agentTakes = async (message: ThreadMessageRowEntry) => {
    const item: ItemWire = {
      id: 'row',
      runId: 'target',
      memberId: null,
      seq: 9,
      kind: 'system',
      role: null,
      payload: threadMessagesRow([message]),
      createdAt: AFTER.toISOString(),
      inCall: null,
    };
    db.bus.publish({ runId: 'target', item });
    // Writes of one run are serialized, so this one ends after the row's.
    await broker.clear('target', -1);
  };

  const standingFlag = async () =>
    readUserFlag(await new RunDao(db.em).userFlagOf('target', db.em.fork()))
      ?.message ?? null;

  it.each(['manager', 'project-chat'])(
    'is lowered once the agent has the message of the %s',
    async (sender) => {
      await agentReceives(sender, AFTER);

      expect(await standingFlag()).toBeNull();
    },
  );

  it('stands when it was raised after the message was sent, which does not answer it', async () => {
    await agentReceives('manager', BEFORE);

    expect(await standingFlag()).toBe('Turn the VPN on');
  });

  it.each([
    ['is lowered by what the manager of another Geniro passed on', true, null],
    ['stands when a thread of another Geniro wrote', false, 'Turn the VPN on'],
  ])('%s', async (_what, forUser, left) => {
    await agentReceives('manager-elsewhere', AFTER, forUser);

    expect(await standingFlag()).toBe(left);
  });

  it('stands when the manager’s thread only heard that a permission ended', async () => {
    const message = await db.seedMessage({
      fromRunId: 'manager',
      createdAt: AFTER,
    });
    await agentTakes({
      ...rowEntryOf(message),
      permission: {
        words: 'вливайте сами',
        handle: 't1',
        givenAt: BEFORE.toISOString(),
        until: AFTER.toISOString(),
        ended: 'user',
      },
    });

    expect(await standingFlag()).toBe('Turn the VPN on');
  });

  it('stands when the message came from another thread', async () => {
    await agentReceives('peer', AFTER);

    expect(await standingFlag()).toBe('Turn the VPN on');
  });
});
