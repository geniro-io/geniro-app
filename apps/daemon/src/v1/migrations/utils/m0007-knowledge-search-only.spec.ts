import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { KnowledgeDocument } from '../../knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../knowledge/entity/knowledge-revision.entity';
import { make } from '../../memory/__tests__/memory-db';
import { MigrationRunnerService } from '../services/migration-runner.service';
import { appMigrationsJournal } from './m0001-app-migrations-journal';
import { knowledgeSearchOnly } from './m0007-knowledge-search-only';

const WRITTEN = new Date('2026-12-01T10:00:00.000Z');
const LATER = new Date('2026-12-02T10:00:00.000Z');

describe('0007-knowledge-search-only', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let userDataDir: string;

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [KnowledgeDocument, KnowledgeRevision],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
      }),
    );
    em = orm.em;
    userDataDir = mkdtempSync(join(tmpdir(), 'geniro-m0007-'));
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const runner = () =>
    new MigrationRunnerService(em, {
      migrations: [appMigrationsJournal, knowledgeSearchOnly],
      userDataDir,
      appVersion: '9.9.9',
      writeLine: () => undefined,
    });

  async function document(
    id: string,
    approvedAt: Date | null,
    current: Pick<
      KnowledgeRevision,
      'sourceActor' | 'decidedAt' | 'approvedAt'
    >,
  ): Promise<void> {
    const text = { title: id, whenToRead: 'W.', body: 'B', bodyBytes: 1 };
    const written = { createdAt: WRITTEN, updatedAt: WRITTEN };
    const fork = em.fork();
    fork.persist(
      make(KnowledgeDocument, {
        ...text,
        ...written,
        id,
        handle: id,
        placeKey: 'global',
        status: 'active',
        rev: 1,
        approvedAt,
        sourceActor: current.sourceActor,
      }),
    );
    fork.persist(
      make(KnowledgeRevision, {
        ...text,
        ...written,
        ...current,
        id: `${id}-1`,
        documentId: id,
        handle: id,
        status: 'applied',
        rev: 1,
        baseRev: 0,
      }),
    );
    await fork.flush();
  }

  async function seedBefore(): Promise<void> {
    await orm.schema.update({ safe: true });
    await document('listed', WRITTEN, {
      sourceActor: 'user',
      decidedAt: WRITTEN,
      approvedAt: WRITTEN,
    });
    await document('own-off', null, {
      sourceActor: 'user',
      decidedAt: WRITTEN,
      approvedAt: null,
    });
    await document('approved-off', null, {
      sourceActor: 'agent',
      decidedAt: LATER,
      approvedAt: null,
    });
    await document('unreviewed', null, {
      sourceActor: 'agent',
      decidedAt: WRITTEN,
      approvedAt: null,
    });
    await em
      .fork()
      .getKysely()
      .schema.alterTable('knowledge_documents')
      .dropColumn('search_only')
      .execute();
  }

  async function documents() {
    const rows = await em.fork().find(KnowledgeDocument, {});
    return Object.fromEntries(
      rows.map((row) => [
        row.id,
        [row.approvedAt?.toISOString() ?? null, row.searchOnly],
      ]),
    );
  }

  it('gives the user’s own and approved text its review back off the list, and leaves listed and unreviewed documents as they were', async () => {
    await seedBefore();

    await runner().run();
    await runner().run();

    expect(await documents()).toEqual({
      listed: [WRITTEN.toISOString(), false],
      'own-off': [WRITTEN.toISOString(), true],
      'approved-off': [LATER.toISOString(), true],
      unreviewed: [null, false],
    });
    const own = await em.fork().findOneOrFail(KnowledgeRevision, 'own-off-1');
    expect(own.approvedAt).toEqual(WRITTEN);
    const moved = await em.fork().findOneOrFail(KnowledgeDocument, 'own-off');
    expect(moved.updatedAt).toEqual(WRITTEN);
  });

  it('adds the column as the schema sync would, and does nothing on a new profile', async () => {
    await runner().run();
    await orm.schema.update({ safe: true });
    expect(await orm.schema.getUpdateSchemaSQL({ safe: true })).toBe('');

    await em.fork().getKysely().schema.dropTable('app_migrations').execute();
    await seedBefore();
    await runner().run();
    expect(await orm.schema.getUpdateSchemaSQL({ safe: true })).toBe('');
  });
});
