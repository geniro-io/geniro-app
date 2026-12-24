import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { NO_CALL_INDEX } from '../__tests__/no-call-index';
import type { AgentEvent, AgentSession } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { itemToWire } from '../utils/item-wire';
import { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry, type RunNotice } from './agent-session.registry';
import { ItemSeqAllocator } from './item-seq.allocator';
import { OnceNotices } from './once-notices';
import { RunNoticeWriter } from './run-notice.writer';

const NOTICE: RunNotice = {
  type: 'notice',
  message: 'The plugin live-view can answer',
  severity: 'info',
  oncePerRun: true,
};
const ORDINARY: RunNotice = { type: 'notice', message: 'ordinary' };

describe('OnceNotices', () => {
  let orm: MikroORM;
  let itemDao: ItemDao;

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
    for (const id of ['run-1', 'run-2']) {
      fork.persist(Object.assign(new Run(), { id, status: 'running' } as Run));
    }
    await fork.flush();
    itemDao = new ItemDao(orm.em);
  });

  afterEach(async () => {
    await orm.close(true);
  });

  /** A daemon launch: its registry, whose processes say the notice as they start. */
  function launch(): (key: string) => AgentEvent[] {
    const sessions = new AgentSessionRegistry();
    new OnceNotices(
      itemDao,
      new RunNoticeWriter(
        orm.em,
        new RunDao(orm.em),
        itemDao,
        new AgentEventBus(),
        NO_CALL_INDEX,
        new ItemSeqAllocator(orm.em, itemDao),
      ),
      sessions,
    ).onModuleInit();
    const adapter = {
      getConfig: () => ({ kind: 'claude' }),
      startSession: (): Partial<AgentSession> => ({
        alive: true,
        closed: new Promise<never>(() => {}),
        close: () => undefined,
        startTurn: (_input, onEvent) => {
          onEvent(NOTICE);
          onEvent(ORDINARY);
          return {
            done: Promise.resolve(),
            cancel: () => undefined,
          } as never;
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

  const rows = async (runId: string): Promise<unknown[]> =>
    (await itemDao.rowsOfKinds(runId, ['system'])).map((row) => [
      row.memberId,
      (itemToWire(row).payload as { message: string }).message,
    ]);

  it('writes one row on the thread for a whole team, and none in a member turn', async () => {
    const start = launch();

    expect(start('run-1::node:lead')).toEqual([ORDINARY]);
    expect(start('run-1::call:call-1')).toEqual([ORDINARY]);
    start('run-2');

    await expect.poll(() => rows('run-1')).toEqual([[null, NOTICE.message]]);
    await expect.poll(() => rows('run-2')).toEqual([[null, NOTICE.message]]);
  });

  it('does not repeat it after the daemon restarts', async () => {
    launch()('run-1');
    await expect.poll(() => rows('run-1')).toHaveLength(1);

    const start = launch();
    start('run-1');
    start('run-2');

    await expect.poll(() => rows('run-2')).toHaveLength(1);
    expect(await rows('run-1')).toHaveLength(1);
  });
});
