import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import type { Kysely } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Run } from '../../runs/entity/run.entity';
import { TriggerThread } from '../../triggers/entity/trigger-thread.entity';
import { MigrationRunnerService } from '../services/migration-runner.service';
import { appMigrationsJournal } from './m0001-app-migrations-journal';
import { runStartedFrom } from './m0011-run-started-from';

type Row = Record<string, string | number | null>;

describe('0011-run-started-from', () => {
  let orm: MikroORM;
  let userDataDir: string;

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, TriggerThread],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
      }),
    );
    userDataDir = mkdtempSync(join(tmpdir(), 'geniro-m0011-'));
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const conversation = (rootId: string, runId: string | null): TriggerThread =>
    Object.assign(new TriggerThread(), {
      source: 'slack',
      triggerId: 't',
      place: 'direct',
      placeId: 'D1',
      rootId,
      runId,
    } as const);

  const db = (): Kysely<Record<string, Row>> =>
    orm.em.fork().getKysely<Record<string, Row>>();

  const runner = (): MigrationRunnerService =>
    new MigrationRunnerService(orm.em, {
      migrations: [appMigrationsJournal, runStartedFrom],
      userDataDir,
      appVersion: '9.9.9',
      writeLine: () => undefined,
    });

  it('marks the chats that have a conversation with where it is held, and leaves the schema sync nothing to change', async () => {
    await orm.schema.create();
    const em = orm.em.fork();
    em.persist([
      Object.assign(new Run(), { id: 'slack' }),
      Object.assign(new Run(), { id: 'own' }),
      conversation('1', 'slack'),
      conversation('2', null),
    ]);
    await em.flush();
    await db().schema.alterTable('runs').dropColumn('started_from').execute();

    await runner().run();

    expect(
      await db()
        .selectFrom('runs')
        .select(['id', 'started_from'])
        .orderBy('id')
        .execute(),
    ).toEqual([
      { id: 'own', started_from: null },
      { id: 'slack', started_from: 'slack' },
    ]);
    expect(await orm.schema.getUpdateSchemaSQL({ safe: true })).not.toContain(
      'started_from',
    );
  });

  it('leaves a new profile and one from before messengers to the schema sync', async () => {
    await runner().run();
    await orm.schema.create();
    expect(
      await db().selectFrom('runs').select('started_from').execute(),
    ).toEqual([]);
  });
});
