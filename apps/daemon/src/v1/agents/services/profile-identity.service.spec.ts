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
import { ProfileIdentityDao } from '../dao/profile-identity.dao';
import { RunDao } from '../dao/run.dao';
import { ProfileIdentityService } from './profile-identity.service';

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

const service = (): ProfileIdentityService =>
  new ProfileIdentityService(em, new ProfileIdentityDao(em), new RunDao(em));

/** One daemon boot: a fresh service reads the id the way `main.ts` does. */
const boot = (): Promise<string> => service().ownId();

describe('ProfileIdentityService on a real profile', () => {
  it('creates the id once and reads the same one back on every later boot', async () => {
    const first = await boot();

    expect(await boot()).toBe(first);
    expect(await em.fork().count(ProfileIdentity, {})).toBe(1);
  });

  it('stamps the runs already there as its own on the boot that creates the id', async () => {
    await seedRun('history', null);

    const own = await boot();

    expect(await stampOf('history')).toBe(own);
  });

  it('takes as its own, on a later boot, an unstamped run an older build wrote after the id existed', async () => {
    const own = await boot();
    await seedRun('older-build', null);

    expect(await boot()).toBe(own);
    expect(await stampOf('older-build')).toBe(own);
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

  it('keeps its id across its own boots in the same folder, and never takes a run found unstamped later', async () => {
    const own = await boot();
    await seedRun('inserted-later', null);

    expect(await boot()).toBe(own);
    expect(await stampOf('inserted-later')).toBeNull();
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

describe('ProfileIdentityService', () => {
  it('refuses to judge a turn before the boot has read the id', () => {
    expect(() => service().assertOwns({ id: 'a', profileId: 'any' })).toThrow(
      /before the boot resolved it/,
    );
  });

  it('reads the id again after a read that failed, rather than keeping the failure', async () => {
    const identities = new ProfileIdentityDao(em);
    const read = vi
      .spyOn(identities, 'current')
      .mockRejectedValueOnce(new Error('SQLITE_BUSY'));
    const profile = new ProfileIdentityService(em, identities, new RunDao(em));

    await expect(profile.ownId()).rejects.toThrow('SQLITE_BUSY');
    const own = await profile.ownId();

    expect(own).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    expect(() => profile.assertOwns({ id: 'a', profileId: own })).not.toThrow();
  });

  it('owns only the runs stamped with this profile’s id, in their order', async () => {
    await seedRun('history', null);
    const profile = service();
    const own = await profile.ownId();
    await seedRun('copied', 'another-profile');
    await seedRun('inserted', null);

    expect(await profile.ownedIdsOf(['copied', 'history', 'inserted'])).toEqual(
      ['history'],
    );
    expect(
      await profile.ownedOf([
        { id: 'a', profileId: own },
        { id: 'b', profileId: 'another-profile' },
        { id: 'c', profileId: null },
      ]),
    ).toEqual([{ id: 'a', profileId: own }]);
    expect(() =>
      profile.assertOwns({ id: 'b', profileId: 'another-profile' }),
    ).toThrow(
      expect.objectContaining({ errorCode: 'RUN_FROM_ANOTHER_PROFILE' }),
    );
    expect(() => profile.assertOwns({ id: 'a', profileId: own })).not.toThrow();
  });
});
