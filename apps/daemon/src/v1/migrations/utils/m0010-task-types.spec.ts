import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import type { Kysely } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Project } from '../../projects/entity/project.entity';
import { LabelInstruction } from '../../tasks/entity/label-instruction.entity';
import { Task } from '../../tasks/entity/task.entity';
import { MigrationRunnerService } from '../services/migration-runner.service';
import { appMigrationsJournal } from './m0001-app-migrations-journal';
import { taskTypes } from './m0010-task-types';

type Row = Record<string, string | number | null>;

const CARDS: readonly [
  id: string,
  labels: readonly string[],
  type: string,
  kept: readonly string[],
][] = [
  ['bug', ['Bug'], 'bug', []],
  ['bugs', ['bugs', 'phone'], 'bug', ['phone']],
  ['debug', ['debug'], 'bug', ['debug']],
  ['bug-first', ['plan', 'Feature', 'Bug'], 'bug', ['plan', 'Feature']],
  ['feature', ['Feature', 'auto'], 'feature', ['auto']],
  ['enhancement', ['enhancement'], 'improvement', ['enhancement']],
  ['redesign', ['design', 'redesign'], 'improvement', ['design', 'redesign']],
  ['plan', ['plan'], 'research', ['plan']],
  [
    'investigation',
    ['investigation', 'ui'],
    'research',
    ['investigation', 'ui'],
  ],
  ['design', ['design'], 'improvement', ['design']],
  ['design-and-more', ['design', 'refactor'], 'task', ['design', 'refactor']],
  ['epic', ['epic'], 'task', ['epic']],
  ['other', ['refactor'], 'task', ['refactor']],
  ['none', [], 'task', []],
];

describe('0010-task-types', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let userDataDir: string;

  beforeEach(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Project, Task, LabelInstruction],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
      }),
    );
    em = orm.em;
    userDataDir = mkdtempSync(join(tmpdir(), 'geniro-m0010-'));
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const db = (): Kysely<Record<string, Row>> =>
    em.fork().getKysely<Record<string, Row>>();

  const runner = (): MigrationRunnerService =>
    new MigrationRunnerService(em, {
      migrations: [appMigrationsJournal, taskTypes],
      userDataDir,
      appVersion: '9.9.9',
      writeLine: () => undefined,
    });

  async function buildBefore(
    cards: readonly (readonly [
      id: string,
      labels: readonly string[],
      ...unknown[],
    ])[],
  ): Promise<void> {
    await db()
      .schema.createTable('tasks')
      .addColumn('id', 'text', (column) => column.primaryKey())
      .addColumn('project_id', 'text')
      .addColumn('labels', 'text')
      .addColumn('status', 'text')
      .addColumn('number', 'integer')
      .addColumn('deleted_at', 'integer')
      .execute();
    await db()
      .schema.createTable('label_instructions')
      .addColumn('id', 'text')
      .addColumn('project_id', 'text')
      .addColumn('label', 'text')
      .addColumn('deleted_at', 'integer')
      .execute();
    for (const [index, [id, labels]] of cards.entries()) {
      await db()
        .insertInto('tasks')
        .values({
          id,
          project_id: 'p1',
          labels: JSON.stringify(labels),
          status: 'todo',
          number: index + 1,
          deleted_at: id === 'bugs' ? 1 : null,
        })
        .execute();
    }
  }

  const rows = (): Promise<Row[]> =>
    db().selectFrom('tasks').selectAll().orderBy('number').execute();

  it('types every card by its labels, deleted ones too, and drops only the label that repeats the type', async () => {
    await buildBefore(CARDS);
    const before = await rows();

    await runner().run();

    const after = await rows();
    expect(
      after.map((row): unknown[] => [
        row.id,
        row.type,
        JSON.parse(String(row.labels)),
      ]),
    ).toEqual(CARDS.map(([id, , type, kept]) => [id, type, kept]));
    expect(
      after.map(({ id, status, number }) => ({ id, status, number })),
    ).toEqual(before.map(({ id, status, number }) => ({ id, status, number })));
  });

  it('keeps a repeating label whose instructions would stop reaching the agent, and drops one whose instructions were deleted', async () => {
    await buildBefore([
      ['here', ['Bug']],
      ['spelled', ['bugs']],
      ['feature', ['Feature']],
    ]);
    await db()
      .insertInto('label_instructions')
      .values([
        { id: 'a', project_id: 'p1', label: 'Bug', deleted_at: null },
        { id: 'b', project_id: null, label: 'Feature', deleted_at: 5 },
        { id: 'c', project_id: 'p2', label: 'Feature', deleted_at: null },
      ])
      .execute();

    await runner().run();

    expect((await rows()).map((row) => row.labels)).toEqual([
      '["Bug"]',
      '["bugs"]',
      '[]',
    ]);
  });

  it('revert puts every list of labels back word for word', async () => {
    await buildBefore(CARDS);
    const before = await rows();
    await runner().run();

    await runner().revert(taskTypes.id);

    expect(await rows()).toEqual(before);
  });

  it('does nothing on a new profile, before any table exists', async () => {
    await expect(runner().run()).resolves.toEqual({
      applied: ['0001-app-migrations-journal', '0010-task-types'],
    });
    const tables = await db().introspection.getTables();
    expect(tables.map((table) => table.name)).toEqual(['app_migrations']);
  });

  it('leaves the schema sync no table to rebuild', async () => {
    await orm.schema.create();
    await db().schema.alterTable('tasks').dropColumn('type').execute();

    await runner().run();

    const sync = await orm.schema.getUpdateSchemaSQL({ safe: true });
    expect(sync).not.toMatch(/tasks__temp_alter|alter table `tasks`/);
  });
});
