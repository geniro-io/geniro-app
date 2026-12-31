import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { tempDir } from '../v1/agents/__tests__/temp-dir';
import { Run } from '../v1/runs/entity/run.entity';
import { readAllOffThread, readOffThread } from './off-thread-read';
import { GENIRO_ORM_RUNTIME } from './sqlite.driver';

interface Database {
  runs: { id: string; title: string | null };
  missing: { id: string };
}

describe('readOffThread', () => {
  let orm: MikroORM;

  const connect = (dbName: string) =>
    MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName,
        // A statement binds at most 32766 values, and a run has over a hundred columns.
        batchSize: 100,
        entities: [Run],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );

  const pragmaOf = async (of: MikroORM) =>
    (await of.em.getConnection().getNativeClient()) as unknown as {
      pragma: (text: string) => unknown;
    };

  async function open(
    dbName: string,
    journal: 'wal' | 'rollback' = 'wal',
  ): Promise<void> {
    orm = await connect(dbName);
    await orm.schema.create();
    if (dbName !== ':memory:' && journal === 'wal') {
      (await pragmaOf(orm)).pragma('journal_mode = WAL');
    }
    const runs = Array.from({ length: 1500 }, (_, i) =>
      Object.assign(new Run(), {
        id: `run-${i}`,
        title: `Title ${i}`,
        status: 'completed' as const,
      }),
    );
    for (let from = 0; from < runs.length; from += 100) {
      await orm.em.fork().insertMany(Run, runs.slice(from, from + 100));
    }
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
    await orm.close(true);
    const file = join(tempDir('off-thread-'), 'geniro.db');
    // Under WAL every open connection keeps a shared lock, so no lock could hold the reader.
    await open(file, 'rollback');
    const holder = await connect(file);
    const holding = await pragmaOf(holder);
    holding.pragma('locking_mode = EXCLUSIVE');
    holding.pragma('user_version = 1');
    const order: string[] = [];

    const reading = readOffThread(
      orm.em,
      db()
        .selectFrom('runs')
        .select((eb) => eb.fn.count<number>('title').as('n')),
    ).then((rows) => {
      order.push('rows');
      return rows;
    });
    setImmediate(() => {
      order.push('turn');
      void holder.close(true);
    });

    expect(await reading).toEqual([{ n: 1500 }]);
    expect(order).toEqual(['turn', 'rows']);
  });

  it('rejects with what SQLite said when the statement fails', async () => {
    await expect(
      readOffThread(orm.em, db().selectFrom('missing').select('id')),
    ).rejects.toThrow(/no such table: missing/);
  });

  it.each(['file', ':memory:'])(
    'answers several reads in the order they were asked (%s)',
    async (where) => {
      if (where === ':memory:') {
        await orm.close(true);
        await open(':memory:');
      }
      const titled = (title: string) =>
        db().selectFrom('runs').select('id').where('title', '=', title);

      expect(
        await readAllOffThread(orm.em, [
          titled('Title 9'),
          titled('none'),
          titled('Title 2'),
        ]),
      ).toEqual([[{ id: 'run-9' }], [], [{ id: 'run-2' }]]);
      expect(await readAllOffThread(orm.em, [])).toEqual([]);
      expect(
        await readAllOffThread(
          orm.em,
          [1, 2, 3, 4, 5].map((at) => titled(`Title ${at}`)),
          3,
        ),
      ).toEqual([1, 2, 3, 4, 5].map((at) => [{ id: `run-${at}` }]));
    },
  );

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
