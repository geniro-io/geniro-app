import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { RunDao } from '../dao/run.dao';
import { UnmeasuredContextStore } from './unmeasured-context.store';

describe('UnmeasuredContextStore (in-memory sqlite)', () => {
  let orm: MikroORM;
  let store: UnmeasuredContextStore;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
    await new RunDao(orm.em.fork()).create({ id: 'r1' });
    await new RunDao(orm.em.fork()).create({ id: 'r2' });
    store = new UnmeasuredContextStore(orm.em, new RunDao(orm.em));
  });

  it('keeps each run’s newest marks, in the order they were made', async () => {
    store.set('r1', '{"agent":[]}');
    store.set('r1', '{"agent":["agent"]}');
    await store.flushed();

    expect(await store.loadAll()).toEqual([
      { id: 'r1', unmeasuredContext: '{"agent":["agent"]}' },
    ]);
  });

  it('forgets a run whose marks are cleared', async () => {
    store.set('r1', '{"agent":[]}');
    store.set('r1', null);
    await store.flushed();

    expect(await store.loadAll()).toEqual([]);
  });
});
