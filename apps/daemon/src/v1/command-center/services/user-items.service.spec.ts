import { NotFoundException } from '@packages/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { commandCenterDb } from '../__tests__/command-center-db';
import { USER_DONE_HOLDS_MS } from '../command-center.types';
import { UserItemDao } from '../dao/user-item.dao';
import type { CommandCenterEventBus } from './command-center-events.bus';
import { type ManagerUserItem, UserItemsService } from './user-items.service';

const NOW = new Date('2026-12-26T12:00:00.000Z');

type Db = Awaited<ReturnType<typeof commandCenterDb>>;

function ask(over: Partial<ManagerUserItem> = {}): ManagerUserItem {
  return {
    text: 'Проверь новый вход',
    action: null,
    runId: 'thread-1',
    prUrl: null,
    ...over,
  };
}

describe('UserItemsService', () => {
  let db: Db;
  let changed: Mock;
  let service: UserItemsService;

  const texts = async (): Promise<string[]> =>
    (await service.list()).map((item) => item.text);

  const later = (ms: number): void => {
    vi.setSystemTime(new Date(Date.now() + ms));
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    db = await commandCenterDb();
    changed = vi.fn();
    service = new UserItemsService(db.em, new UserItemDao(db.em), {
      publishItemsChanged: changed,
    } as unknown as CommandCenterEventBus);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  it('lists the open items oldest first, leaving out the ticked ones', async () => {
    const first = await service.create({ text: 'First' });
    later(1000);
    await service.create({ text: 'Second' });
    later(1000);
    await service.create({ text: 'Third' });

    await service.update(first.id, { done: true });

    expect(await texts()).toEqual(['Second', 'Third']);
  });

  it('opens a ticked item again on undo, in the place it had', async () => {
    const first = await service.create({ text: 'First' });
    later(1000);
    await service.create({ text: 'Second' });

    const ticked = await service.update(first.id, { done: true });
    const undone = await service.update(first.id, { done: false });

    expect(ticked.doneAt).toBe(new Date(Date.now()).toISOString());
    expect(undone.doneAt).toBeNull();
    expect(await texts()).toEqual(['First', 'Second']);
  });

  it('keeps what an item names: its action, thread, project and pull request', async () => {
    await service.create({
      text: 'Merge it',
      action: 'merge',
      runId: 'thread-1',
      projectId: 'project-1',
      prUrl: 'https://github.com/acme/web/pull/7',
    });
    await service.update((await service.list())[0]!.id, { text: 'Merge now' });

    expect(await service.list()).toEqual([
      expect.objectContaining({
        text: 'Merge now',
        action: 'merge',
        runId: 'thread-1',
        projectId: 'project-1',
        prUrl: 'https://github.com/acme/web/pull/7',
        createdBy: 'user',
      }),
    ]);
  });

  it('answers an unknown item as not found, and deleting one twice is no error', async () => {
    const item = await service.create({ text: 'First' });
    await service.remove(item.id);

    await expect(service.remove(item.id)).resolves.toBeUndefined();
    await expect(service.update(item.id, { done: false })).rejects.toThrow(
      NotFoundException,
    );
    expect(await texts()).toEqual([]);
  });

  it('tells the windows of every change, and of nothing that changed nothing', async () => {
    const item = await service.create({ text: 'First' });
    await service.addForManager(ask());
    await service.update(item.id, { done: true });
    await service.remove(item.id);
    expect(changed).toHaveBeenCalledTimes(4);

    await service.addForManager(ask());
    await service.closeForManager('nothing');

    expect(changed).toHaveBeenCalledTimes(4);
  });

  describe('what a manager adds', () => {
    it('returns the open item for the same words about the same thread, whatever their case and spacing', async () => {
      const first = await service.addForManager(ask());

      const again = await service.addForManager(
        ask({ text: '  ПРОВЕРЬ новый ВХОД ' }),
      );

      expect(again).toEqual({ status: 'exists', item: first.item });
      expect(await service.list()).toHaveLength(1);
    });

    it('adds the same words about another thread, or about none', async () => {
      await service.addForManager(ask());

      await service.addForManager(ask({ runId: 'thread-2' }));
      await service.addForManager(ask({ runId: null }));

      expect(await service.list()).toHaveLength(3);
    });

    it('adds one item for two calls at once', async () => {
      const results = await Promise.all([
        service.addForManager(ask()),
        service.addForManager(ask()),
      ]);

      expect(results.map((result) => result.status).sort()).toEqual([
        'added',
        'exists',
      ]);
      expect(await service.list()).toHaveLength(1);
    });

    it('does not bring back what the user ticked off within a day, and does after it', async () => {
      const { item } = await service.addForManager(ask());
      const ticked = await service.update(item.id, { done: true });

      later(USER_DONE_HOLDS_MS - 1000);
      expect(await service.addForManager(ask())).toEqual({
        status: 'closed_by_user',
        item: ticked,
        doneAt: ticked.doneAt,
      });
      expect(await texts()).toEqual([]);

      later(2000);
      expect((await service.addForManager(ask())).status).toBe('added');
    });

    it('does not count the day anew for a tick sent twice', async () => {
      const { item } = await service.addForManager(ask());
      await service.update(item.id, { done: true });

      later(USER_DONE_HOLDS_MS / 2);
      await service.update(item.id, { done: true });
      later(USER_DONE_HOLDS_MS / 2 + 1000);

      expect((await service.addForManager(ask())).status).toBe('added');
    });

    it('brings back what a manager closed itself', async () => {
      const { item } = await service.addForManager(ask());
      await service.closeForManager(item.id);

      expect((await service.addForManager(ask())).status).toBe('added');
    });

    it('holds off an item the user ticked after the manager had closed it', async () => {
      const { item } = await service.addForManager(ask());
      await service.closeForManager(item.id);
      await service.update(item.id, { done: true });

      expect((await service.addForManager(ask())).status).toBe(
        'closed_by_user',
      );
    });

    it('finds the item open again after the user undid the tick', async () => {
      const { item } = await service.addForManager(ask());
      await service.update(item.id, { done: true });
      await service.update(item.id, { done: false });

      expect((await service.addForManager(ask())).status).toBe('exists');
    });
  });

  describe('what a manager closes', () => {
    it('closes its own item', async () => {
      const { item } = await service.addForManager(ask());

      expect(await service.closeForManager(item.id)).toEqual({
        status: 'closed',
        id: item.id,
        text: item.text,
      });
      expect(await texts()).toEqual([]);
    });

    it("refuses the user's own item, leaving it open", async () => {
      const own = await service.create({ text: 'Buy milk' });

      expect(await service.closeForManager(own.id)).toEqual({
        status: 'not_yours',
        id: own.id,
      });
      expect(await texts()).toEqual(['Buy milk']);
    });

    it('leaves a tick of the user as theirs', async () => {
      const { item } = await service.addForManager(ask());
      await service.update(item.id, { done: true });

      expect((await service.closeForManager(item.id)).status).toBe(
        'already_closed',
      );
      expect((await service.addForManager(ask())).status).toBe(
        'closed_by_user',
      );
    });

    it('answers an id that names nothing', async () => {
      expect(await service.closeForManager('nothing')).toEqual({
        status: 'not_found',
        id: 'nothing',
      });
    });
  });
});
