import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type * as environments from '../../../environments';
import { ProfileIdentity } from '../../runs/entity/profile-identity.entity';
import { Run } from '../../runs/entity/run.entity';
import { ProfileIdentityService } from '../services/profile-identity.service';
import { ProfileIdentityDao } from './profile-identity.dao';

const env = vi.hoisted(() => ({ stand: false, dir: '/profiles/real' }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get standMode() {
        return env.stand;
      },
      get userDataDir() {
        return env.dir;
      },
    },
  };
});

let orm: MikroORM;
let em: EntityManager;

beforeEach(async () => {
  env.stand = false;
  env.dir = '/profiles/real';
  orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [ProfileIdentity, Run],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  em = orm.em;
});

afterEach(async () => {
  await orm.close(true);
});

async function seedRun(id: string, profileId: string | null): Promise<void> {
  const fork = em.fork();
  fork.persist(
    Object.assign(new Run(), { id, status: 'running', profileId } as Run),
  );
  await fork.flush();
}

async function stampOf(id: string): Promise<string | null> {
  const run = await em
    .fork()
    .findOneOrFail(Run, { id }, { disableIdentityMap: true });
  return run.profileId;
}

/** One daemon boot: a fresh service reads the id the way `main.ts` does. */
const boot = (): Promise<string> =>
  new ProfileIdentityService(em, new ProfileIdentityDao(em)).ownId();

describe('ProfileIdentityService on a real profile', () => {
  it('creates the id once and reads the same one back on every later boot', async () => {
    const first = await boot();

    expect(await boot()).toBe(first);
    expect(await em.fork().count(ProfileIdentity, {})).toBe(1);
  });

  it('stamps the runs already there as its own on the boot that creates the id, and only then', async () => {
    await seedRun('history', null);

    const own = await boot();
    await seedRun('inserted-later', null);
    await boot();

    expect(await stampOf('history')).toBe(own);
    expect(await stampOf('inserted-later')).toBeNull();
  });

  it('keeps the stamp a copied run arrived with', async () => {
    await seedRun('copied', 'another-profile');

    await boot();

    expect(await stampOf('copied')).toBe('another-profile');
  });

  it('keeps its id and its runs when the profile folder moves', async () => {
    await seedRun('history', null);
    const own = await boot();

    env.dir = '/profiles/moved';

    expect(await boot()).toBe(own);
    expect(await stampOf('history')).toBe(own);
  });
});

describe('ProfileIdentityService on a stand (GENIRO_STAND=1)', () => {
  beforeEach(() => {
    env.stand = true;
    env.dir = '/stands/slot0';
  });

  it('leaves the runs it finds unstamped as foreign on the boot that creates the id', async () => {
    await seedRun('copied-unstamped', null);

    const own = await boot();

    expect(own).toBeTruthy();
    expect(await stampOf('copied-unstamped')).toBeNull();
  });

  it('keeps its id across its own boots in the same folder', async () => {
    const own = await boot();

    expect(await boot()).toBe(own);
  });

  it('takes an id of its own for a database cloned from another folder, so every run in it is foreign', async () => {
    env.stand = false;
    env.dir = '/profiles/real';
    await seedRun('history', null);
    const real = await boot();
    await seedRun('real-later', real);

    env.stand = true;
    env.dir = '/stands/slot0';
    const stand = await boot();

    expect(stand).not.toBe(real);
    expect(await em.fork().count(ProfileIdentity, {})).toBe(1);
    expect(await stampOf('history')).toBe(real);
    expect(await stampOf('real-later')).toBe(real);
  });

  it('takes an id of its own for a database whose identity names no folder', async () => {
    const dao = new ProfileIdentityDao(em);
    const old = await dao.replace('/stands/slot0', em.fork());
    await em
      .fork()
      .nativeUpdate(ProfileIdentity, { id: old }, { profileDir: null });

    expect(await boot()).not.toBe(old);
  });
});

describe('ProfileIdentityDao', () => {
  it('stamps the unstamped runs but the ones it is told to leave', async () => {
    const dao = new ProfileIdentityDao(em);
    const own = await boot();
    await seedRun('copied', null);
    const copied = await dao.unstampedRunIds(em.fork());
    await seedRun('seeded', null);

    await dao.stampUnstampedRuns(own, copied, em.fork());

    expect(copied).toEqual(['copied']);
    expect(await stampOf('seeded')).toBe(own);
    expect(await stampOf('copied')).toBeNull();
  });
});

describe('ProfileIdentityService', () => {
  it('refuses to judge a turn before the boot has read the id', () => {
    const service = new ProfileIdentityService(em, new ProfileIdentityDao(em));

    expect(() => service.assertOwns({ id: 'a', profileId: 'any' })).toThrow(
      /before the boot resolved it/,
    );
  });

  it('owns only the runs stamped with this profile’s id, in their order', async () => {
    await seedRun('history', null);
    const service = new ProfileIdentityService(em, new ProfileIdentityDao(em));
    const own = await service.ownId();
    await seedRun('copied', 'another-profile');
    await seedRun('inserted', null);

    expect(await service.ownedIdsOf(['copied', 'history', 'inserted'])).toEqual(
      ['history'],
    );
    expect(
      await service.ownedOf([
        { id: 'a', profileId: own },
        { id: 'b', profileId: 'another-profile' },
        { id: 'c', profileId: null },
      ]),
    ).toEqual([{ id: 'a', profileId: own }]);
    expect(() =>
      service.assertOwns({ id: 'b', profileId: 'another-profile' }),
    ).toThrow(
      expect.objectContaining({ errorCode: 'RUN_FROM_ANOTHER_PROFILE' }),
    );
    expect(() => service.assertOwns({ id: 'a', profileId: own })).not.toThrow();
  });
});
