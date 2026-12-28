import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { commandCenterDb } from '../__tests__/command-center-db';
import { CommandCenterRosterDao } from './command-center-roster.dao';

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

describe('CommandCenterRosterDao.activeEntry', () => {
  let db: Db;
  let roster: CommandCenterRosterDao;

  beforeEach(async () => {
    db = await commandCenterDb();
    roster = new CommandCenterRosterDao(db.em);
    await roster.join(
      'manager-1',
      ['thread-1', 'thread-2'],
      'auto',
      new Date(),
    );
    await roster.join('manager-2', ['thread-3'], 'auto', new Date());
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('answers the one row of that manager and thread', async () => {
    await expect(
      roster.activeEntry('manager-1', 'thread-2'),
    ).resolves.toMatchObject({ threadRunId: 'thread-2', handle: 't2' });
  });

  it('answers none for a thread that left or belongs to another manager', async () => {
    await roster.leave('manager-1', ['thread-1'], new Date());

    await expect(
      roster.activeEntry('manager-1', 'thread-1'),
    ).resolves.toBeNull();
    await expect(
      roster.activeEntry('manager-1', 'thread-3'),
    ).resolves.toBeNull();
  });
});
