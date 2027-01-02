import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import { MigrationRunnerService } from '../services/migration-runner.service';
import { appMigrationsJournal } from './m0001-app-migrations-journal';
import { pullRequestGreenSha } from './m0012-pull-request-green-sha';

describe('0012-pull-request-green-sha', () => {
  let orm: MikroORM;
  let userDataDir: string;

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [PullRequestFollow],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
      }),
    );
    userDataDir = mkdtempSync(join(tmpdir(), 'geniro-m0012-'));
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const runner = (): MigrationRunnerService =>
    new MigrationRunnerService(orm.em, {
      migrations: [appMigrationsJournal, pullRequestGreenSha],
      userDataDir,
      appVersion: '9.9.9',
      writeLine: () => undefined,
    });

  const follow = (id: string, headSha: string | null): PullRequestFollow =>
    Object.assign(new PullRequestFollow(), {
      id,
      runId: 'run',
      prKey: id,
      url: id,
      openedAt: new Date(0).toISOString(),
      headSha,
    });

  it('counts the commits an older build had read as told, and leaves the schema sync nothing to change', async () => {
    await orm.schema.create();
    const em = orm.em.fork();
    em.persist([follow('read', 'a1'), follow('unread', null)]);
    await em.flush();
    await em
      .getKysely()
      .schema.alterTable('pull_request_follows')
      .dropColumn('green_sha')
      .execute();

    await runner().run();

    const rows = await orm.em.fork().find(PullRequestFollow, {});
    expect(
      Object.fromEntries(rows.map(({ id, greenSha }) => [id, greenSha])),
    ).toEqual({ read: 'a1', unread: null });
    expect(await orm.schema.getUpdateSchemaSQL({ safe: true })).toBe('');
  });

  it('leaves a new profile to the schema sync', async () => {
    await runner().run();
    await orm.schema.create();
    expect(await orm.em.fork().count(PullRequestFollow)).toBe(0);
  });
});
