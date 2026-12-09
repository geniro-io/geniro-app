import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RunDao } from '../../v1/agents/dao/run.dao';
import { Run } from '../../v1/runs/entity/run.entity';
import { GENIRO_ORM_RUNTIME } from '../sqlite.driver';
import { seedAsOwnRuns } from './seed-ownership';
import { RICH_THREAD_RUN_ID } from './stand-scenarios.seeder';
import { FIXTURE_ID_PREFIX } from './ui-fixtures.seeder';

let orm: MikroORM;
let em: EntityManager;

beforeEach(async () => {
  orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [Run],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
    }),
  );
  await orm.schema.create();
  em = orm.em;
});

afterEach(async () => {
  await orm.close(true);
});

async function put(id: string, profileId: string | null): Promise<void> {
  const fork = em.fork();
  fork.persist(
    Object.assign(new Run(), { id, status: 'completed', profileId }),
  );
  await fork.flush();
}

async function stampOf(id: string): Promise<string | null> {
  return (
    await em.fork().findOneOrFail(Run, { id }, { disableIdentityMap: true })
  ).profileId;
}

describe('seedAsOwnRuns', () => {
  it('stamps what the seed wrote — fixtures written again under their old ids included — and leaves a copied run unstamped', async () => {
    const oldFixture = `${FIXTURE_ID_PREFIX}chat`;
    await put('copied', null);
    await put(oldFixture, null);
    await put(RICH_THREAD_RUN_ID, null);

    await seedAsOwnRuns(new RunDao(em.fork()), 'own', async () => {
      await em
        .fork()
        .nativeDelete(Run, { id: [oldFixture, RICH_THREAD_RUN_ID] });
      await put(oldFixture, null);
      await put(RICH_THREAD_RUN_ID, null);
      await put('readme-thread', null);
    });

    expect(await stampOf(oldFixture)).toBe('own');
    expect(await stampOf(RICH_THREAD_RUN_ID)).toBe('own');
    expect(await stampOf('readme-thread')).toBe('own');
    expect(await stampOf('copied')).toBeNull();
  });
});
