import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { NO_CALL_INDEX } from '../__tests__/no-call-index';
import { tempDir } from '../__tests__/temp-dir';
import type { AgentEvent } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import { answeringPluginNotices } from '../adapters/claude/utils/claude-answering-plugins.utils';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { mapEventToItem } from '../utils/event-to-item';
import { itemToWire } from '../utils/item-wire';
import { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry } from './agent-session.registry';
import { ItemSeqAllocator } from './item-seq.allocator';
import { RunNoticeWriter } from './run-notice.writer';

describe('RunNoticeWriter', () => {
  let orm: MikroORM;
  let itemDao: ItemDao;
  let bus: AgentEventBus;
  let writer: RunNoticeWriter;

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
        schemaGenerator: mikroOrmConfig.schemaGenerator,
      }),
    );
    await orm.schema.update({ safe: true });
    const fork = orm.em.fork();
    fork.persist(
      Object.assign(new Run(), { id: 'run-1', status: 'completed' } as Run),
    );
    await fork.flush();
    itemDao = new ItemDao(orm.em);
    bus = new AgentEventBus();
    writer = new RunNoticeWriter(
      orm.em,
      new RunDao(orm.em),
      itemDao,
      bus,
      NO_CALL_INDEX,
      new ItemSeqAllocator(orm.em, itemDao),
    );
  });

  afterEach(async () => {
    await orm.close(true);
  });

  it('writes an info host row that opens no turn, and announces it', async () => {
    const announced: string[] = [];
    bus.all().subscribe(({ item }) => announced.push(item.kind));

    const written = await writer.info('run-1', 'Started "Billing cache"');

    expect(written).toBe(true);
    const rows = await itemDao.rowsOfKinds('run-1', ['system']);
    expect(rows.map((row) => itemToWire(row).payload)).toEqual([
      { severity: 'info', message: 'Started "Billing cache"', woke: false },
    ]);
    expect(announced).toEqual(['system']);
  });

  it('writes a warning notice with its caption', async () => {
    await writer.warn('run-1', 'Could not deliver', 'Monitor');

    const rows = await itemDao.rowsOfKinds('run-1', ['system']);
    expect(rows.map((row) => itemToWire(row).payload)).toEqual([
      expect.objectContaining({
        message: 'Could not deliver',
        severity: 'warning',
        caption: 'Monitor',
      }),
    ]);
  });

  it('writes pictures that were not sent as the user message a "not sent" row names', async () => {
    const pictures = [{ id: 'a.png', mediaType: 'image/png' as const }];

    await writer.notSent('run-1', pictures, undefined);

    const rows = await itemDao.rowsOfKinds('run-1', ['message', 'system']);
    const [message, mark] = rows.map((row) => itemToWire(row));
    expect(message).toMatchObject({
      kind: 'message',
      role: 'user',
      payload: { text: '', images: pictures },
    });
    expect(mark).toMatchObject({
      kind: 'system',
      payload: {
        caption: 'Not sent',
        unsentMessages: [
          (message!.payload as { deliveryId: string }).deliveryId,
        ],
      },
    });
    expect(mark!.seq).toBe(message!.seq + 1);
  });

  it('names the member an answer that was not sent is for', async () => {
    await writer.notSent('run-1', [], undefined, 'Amber', 'card-1', 'worker');

    const [message] = await itemDao.rowsOfKinds('run-1', ['message']);
    expect(itemToWire(message!).payload).toMatchObject({
      cardIds: ['card-1'],
      answerFor: 'worker',
    });
  });

  it('writes an answer that was not sent with its words and no pictures', async () => {
    await writer.notSent('run-1', [], 'the folder is gone', 'Amber', 'card-1');

    const [message, mark] = (
      await itemDao.rowsOfKinds('run-1', ['message', 'system'])
    ).map((row) => itemToWire(row).payload as Record<string, unknown>);
    expect(message).toEqual({
      text: 'Amber',
      cardIds: ['card-1'],
      deliveryId: expect.any(String) as unknown,
    });
    expect(mark).toMatchObject({
      unsentMessages: [message!['deliveryId']],
      unsentReason: 'the folder is gone',
    });
  });

  describe('a notice true of the whole run', () => {
    const NOTICE = {
      type: 'notice',
      message: 'GitKraken plugin off',
      severity: 'info',
      oncePerRun: 'answering-plugin-off:gk',
    } as const;

    /** One daemon launch, whose every process says the notice as it starts. */
    function launch(): (key: string) => AgentEvent[] {
      const sessions = new AgentSessionRegistry();
      new RunNoticeWriter(
        orm.em,
        new RunDao(orm.em),
        itemDao,
        bus,
        NO_CALL_INDEX,
        new ItemSeqAllocator(orm.em, itemDao),
        sessions,
      );
      const adapter = {
        getConfig: () => ({ kind: 'claude' }),
        readConfigDirPin: () => null,
        startSession: () => ({
          alive: true,
          closed: new Promise<never>(() => {}),
          close: () => undefined,
          startTurn: (
            _input: unknown,
            onEvent: (event: AgentEvent) => void,
          ) => {
            onEvent(NOTICE);
            onEvent({ type: 'notice', message: 'ordinary' });
            return { done: Promise.resolve(), cancel: () => undefined };
          },
        }),
      } as unknown as AgentAdapter;
      return (key) => {
        const own: AgentEvent[] = [];
        sessions.startTurn(key, adapter, { prompt: 'p', cwd: '/p' }, (event) =>
          own.push(event),
        );
        return own;
      };
    }

    const messages = async (): Promise<unknown[]> =>
      (await itemDao.rowsOfKinds('run-1', ['system'])).map((row) => [
        row.memberId,
        (itemToWire(row).payload as { message: string }).message,
      ]);

    it('is one row of the thread for a whole team, and none after a restart', async () => {
      const start = launch();
      const ordinary = [{ type: 'notice', message: 'ordinary' }];
      expect(start('run-1::node:lead')).toEqual(ordinary);
      expect(start('run-1::call:call-1')).toEqual(ordinary);
      await expect.poll(messages).toEqual([[null, NOTICE.message]]);

      const asked = vi.spyOn(itemDao, 'rowsByPayloadId');
      launch()('run-1');
      await expect.poll(() => asked.mock.results.length).toBe(1);
      await asked.mock.results[0]!.value;
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(await messages()).toHaveLength(1);
    });

    it('is neither repeated nor lost when the thread could not be asked', async () => {
      launch()('run-1');
      await expect.poll(messages).toHaveLength(1);
      const asked = vi
        .spyOn(itemDao, 'rowsByPayloadId')
        .mockRejectedValueOnce(new Error('database is locked'));
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const start = launch();
      start('run-1');
      await expect
        .poll(() => logged.mock.calls)
        .toEqual([[expect.stringContaining('database is locked')]]);
      logged.mockRestore();
      expect(await messages()).toHaveLength(1);

      start('run-1');
      await expect.poll(() => asked.mock.calls.length).toBe(2);
    });

    it('is said by the next process when its row could not be written', async () => {
      const start = launch();
      const create = vi
        .spyOn(itemDao, 'create')
        .mockRejectedValueOnce(new Error('disk full'));
      start('run-1');
      await expect.poll(() => create.mock.calls.length).toBe(1);
      await expect
        .poll(async () => {
          start('run-1');
          return messages();
        })
        .toEqual([[null, NOTICE.message]]);
    });
  });

  describe('the "plugin off" notice', () => {
    const PLUGIN = 'gitkraken-hooks@gitkraken';
    let profile: string;

    beforeEach(() => {
      profile = tempDir('notice-profile-');
      mkdirSync(join(profile, 'plugins'), { recursive: true });
      writeFileSync(
        join(profile, 'plugins', 'known_marketplaces.json'),
        JSON.stringify({ gitkraken: { source: { source: 'directory' } } }),
      );
    });

    const off = (): AgentEvent =>
      answeringPluginNotices([PLUGIN], profile, {
        type: 'system',
        subtype: 'init',
        plugins: [],
      })[0]!;

    const rowsOf = async (runId: string): Promise<number> =>
      (await itemDao.rowsOfKinds(runId, ['system'])).length;

    async function addRun(id: string): Promise<void> {
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Run(), { id, status: 'completed' } as Run),
      );
      await fork.flush();
    }

    async function seedEarlierRow(runId: string): Promise<void> {
      const row = mapEventToItem(off())!;
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Item(), {
          runId,
          seq: 1,
          kind: row.kind,
          role: row.role,
          payload: JSON.stringify(row.payload),
        }),
      );
      await fork.flush();
    }

    function launch(): (runId: string) => Promise<void> {
      const sessions = new AgentSessionRegistry();
      const writer = new RunNoticeWriter(
        orm.em,
        new RunDao(orm.em),
        itemDao,
        bus,
        NO_CALL_INDEX,
        new ItemSeqAllocator(orm.em, itemDao),
        sessions,
        join(profile, 'shown-notices'),
      );
      const telling = vi.spyOn(
        writer as unknown as { once: () => Promise<void> },
        'once',
      );
      const adapter = {
        getConfig: () => ({ kind: 'claude' }),
        readConfigDirPin: () => null,
        startSession: () => ({
          alive: true,
          closed: new Promise<never>(() => {}),
          close: () => undefined,
          startTurn: (
            _input: unknown,
            onEvent: (event: AgentEvent) => void,
          ) => {
            onEvent(off());
            return { done: Promise.resolve(), cancel: () => undefined };
          },
        }),
      } as unknown as AgentAdapter;
      return async (runId) => {
        sessions.startTurn(
          runId,
          adapter,
          { prompt: 'p', cwd: '/p' },
          () => undefined,
        );
        await telling.mock.results.at(-1)!.value;
      };
    }

    it('is one row on this Mac: not for the next thread, after a restart, or once that thread is deleted', async () => {
      await addRun('run-2');
      await addRun('run-3');
      const start = launch();
      await start('run-1');
      await start('run-2');
      expect([await rowsOf('run-1'), await rowsOf('run-2')]).toEqual([1, 0]);

      await launch()('run-2');
      expect(await rowsOf('run-2')).toBe(0);

      await orm.em.fork().nativeDelete(Item, { runId: 'run-1' });
      await orm.em.fork().nativeDelete(Run, { id: 'run-1' });
      await launch()('run-3');
      expect(await rowsOf('run-3')).toBe(0);
    });

    it('is not said again to someone a thread told before the update', async () => {
      await addRun('run-2');
      await seedEarlierRow('run-1');

      await launch()('run-2');

      expect(await rowsOf('run-2')).toBe(0);
    });

    const ID = `answering-plugin-off:${PLUGIN}`;

    const atLaunch = (): RunNoticeWriter =>
      new RunNoticeWriter(
        orm.em,
        new RunDao(orm.em),
        itemDao,
        bus,
        NO_CALL_INDEX,
        new ItemSeqAllocator(orm.em, itemDao),
        undefined,
        join(profile, 'shown-notices'),
      );

    it('is not said again once the thread that told it before the update is deleted ahead of any new session', async () => {
      await addRun('run-2');
      await seedEarlierRow('run-1');

      await atLaunch().rememberShown([ID]);
      await orm.em.fork().nativeDelete(Item, { runId: 'run-1' });
      await orm.em.fork().nativeDelete(Run, { id: 'run-1' });
      await launch()('run-2');

      expect(await rowsOf('run-2')).toBe(0);
    });

    it('lets a launch go on when the history cannot be read, and tells the next thread', async () => {
      vi.spyOn(itemDao, 'openableRunHoldsPayloadId').mockRejectedValueOnce(
        new Error('database is locked'),
      );
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await expect(atLaunch().rememberShown([ID])).resolves.toBeUndefined();

      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('database is locked'),
      );
      logged.mockRestore();
      await launch()('run-1');
      expect(await rowsOf('run-1')).toBe(1);
    });

    it('is still said when the only earlier row sits in a hidden lessons chat', async () => {
      await addRun('run-2');
      await orm.em
        .fork()
        .nativeUpdate(Run, { id: 'run-1' }, { analysisPurpose: 'lessons' });
      await seedEarlierRow('run-1');

      await launch()('run-2');

      expect(await rowsOf('run-2')).toBe(1);
    });

    it('is said by another thread when the first try to write it fails', async () => {
      await addRun('run-2');
      await addRun('run-3');
      vi.spyOn(itemDao, 'create').mockRejectedValueOnce(new Error('disk full'));
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const start = launch();

      await Promise.all(['run-1', 'run-2'].map((id) => start(id)));
      expect([await rowsOf('run-1'), await rowsOf('run-2')]).toEqual([0, 1]);

      await launch()('run-3');
      expect(await rowsOf('run-3')).toBe(0);
      logged.mockRestore();
    });

    it('goes to the next thread when the first one was deleted before its row', async () => {
      await addRun('run-2');
      const start = launch();

      await Promise.all(['gone', 'run-2'].map((id) => start(id)));

      expect([await rowsOf('gone'), await rowsOf('run-2')]).toEqual([0, 1]);
    });

    it('is not said twice when its row was written and the saved mark was not', async () => {
      await addRun('run-2');
      vi.spyOn(itemDao, 'openableRunHoldsPayloadId').mockResolvedValue(false);
      const unsaved = vi
        .spyOn(
          RunNoticeWriter.prototype as unknown as {
            markShown: () => Promise<void>;
          },
          'markShown',
        )
        .mockRejectedValueOnce(new Error('disk full'));
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const start = launch();

      await Promise.all(['run-1', 'run-2'].map((id) => start(id)));

      expect([await rowsOf('run-1'), await rowsOf('run-2')]).toEqual([1, 0]);
      unsaved.mockRestore();
      logged.mockRestore();
    });

    it('is one row when several threads start at once, each looking before any row exists', async () => {
      await addRun('run-2');
      await addRun('run-3');
      const looked = vi
        .spyOn(
          RunNoticeWriter.prototype as unknown as {
            shownOnThisMac: () => Promise<boolean>;
          },
          'shownOnThisMac',
        )
        .mockResolvedValue(false);
      const start = launch();

      await Promise.all(['run-1', 'run-2', 'run-3'].map((id) => start(id)));

      expect(
        (await rowsOf('run-1')) +
          (await rowsOf('run-2')) +
          (await rowsOf('run-3')),
      ).toBe(1);
      looked.mockRestore();
    });
  });

  it('writes nothing for a run that is gone', async () => {
    const written = await writer.info('gone', 'Started "Billing cache"');

    expect(written).toBe(false);
    expect(await itemDao.rowsOfKinds('gone', ['system'])).toEqual([]);
  });
});
