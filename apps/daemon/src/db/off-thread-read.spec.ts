import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { tempDir } from '../v1/agents/__tests__/temp-dir';
import { Run } from '../v1/runs/entity/run.entity';
import { readOffThread } from './off-thread-read';
import { GENIRO_ORM_RUNTIME } from './sqlite.driver';

interface Database {
  runs: { id: string; title: string | null };
  missing: { id: string };
}

describe('readOffThread', () => {
  let orm: MikroORM;

  async function open(dbName: string): Promise<void> {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName,
        entities: [Run],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
    if (dbName !== ':memory:') {
      const client = (await orm.em
        .getConnection()
        .getNativeClient()) as unknown as { pragma: (text: string) => unknown };
      client.pragma('journal_mode = WAL');
    }
    await orm.em.fork().insertMany(
      Run,
      Array.from({ length: 1500 }, (_, i) =>
        Object.assign(new Run(), {
          id: `run-${i}`,
          title: `Title ${i}`,
          status: 'completed' as const,
        }),
      ),
    );
  }

  const db = () => orm.em.getKysely<Database>({ convertValues: false });

  beforeEach(() => open(join(tempDir('off-thread-'), 'geniro.db')));

  afterEach(() => orm.close(true));

  it('answers the rows of a typed read with its values bound', async () => {
    expect(
      await readOffThread(
        orm.em,
        db()
          .selectFrom('runs')
          .select(['id', 'title'])
          .where('title', 'in', ["Title 7' or 1=1", 'Title 8']),
      ),
    ).toEqual([{ id: 'run-8', title: 'Title 8' }]);
  });

  it('leaves the event loop turning while the statement runs', async () => {
    let turns = 0;
    const ticking = setInterval(() => {
      turns += 1;
    }, 1);

    const [row] = await readOffThread(
      orm.em,
      db()
        .selectFrom('runs as a')
        .innerJoin('runs as b', (join) => join.onTrue())
        .select((eb) => eb.fn.count<number>('a.title').as('n')),
    );
    clearInterval(ticking);

    expect(row).toEqual({ n: 1500 * 1500 });
    expect(turns).toBeGreaterThan(0);
  });

  it('rejects with what SQLite said when the statement fails', async () => {
    await expect(
      readOffThread(orm.em, db().selectFrom('missing').select('id')),
    ).rejects.toThrow(/no such table: missing/);
  });

  it('reads an in-memory database on its own connection', async () => {
    await orm.close(true);
    await open(':memory:');

    expect(
      await readOffThread(
        orm.em,
        db().selectFrom('runs').select('id').where('title', '=', 'Title 3'),
      ),
    ).toEqual([{ id: 'run-3' }]);
  });
});
