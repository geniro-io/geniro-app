import type { EntityManager } from '@mikro-orm/sqlite';

/** What one full-text index holds and where its rows come from. */
interface TextIndexSource {
  table: string;
  version: number;
  source: string;
  idColumn: string;
  columns: string;
  /** What fills `columns`, read off the trigger's `new` row. */
  values: string;
  /** The source columns whose update indexes the row again. */
  watched: string;
  /** Which source rows are indexed; absent: every one. */
  when?: string;
}

/**
 * Every trigger an index keeps, by the event it fires on. APPEND-ONLY: the
 * drops for earlier versions are derived from this list, so an event removed
 * from it would leave its old trigger installed for good.
 */
const TRIGGER_EVENTS = ['insert', 'update', 'delete'] as const;
type TriggerEvent = (typeof TRIGGER_EVENTS)[number];

/** Changing any text here means bumping the version of EVERY index. */
export function textIndexDdl({
  table,
  version,
  source,
  idColumn,
  columns,
  values,
  watched,
  when,
}: TextIndexSource) {
  const removeRow = `DELETE FROM ${table} WHERE rowid = old.rowid`;
  const insertRow = `INSERT OR REPLACE INTO ${table} (rowid, ${idColumn}, ${columns})`;
  const row = `new.rowid, new.id, ${values}`;
  const bodies: Record<TriggerEvent, string> = {
    insert: `AFTER INSERT ON ${source} ${when ? `WHEN ${when} ` : ''}BEGIN ${insertRow} VALUES (${row}); END`,
    update: `AFTER UPDATE OF ${watched} ON ${source} BEGIN ${removeRow}; ${insertRow} ${when ? `SELECT ${row} WHERE ${when}` : `VALUES (${row})`}; END`,
    delete: `AFTER DELETE ON ${source} BEGIN ${removeRow}; END`,
  };
  const triggerName = (of: number, event: TriggerEvent): string =>
    `${table}_v${of}_after_${event}`;
  /** `DROP TRIGGER` for every trigger a version before `before` created. */
  const retiredTriggerDrops = (before: number): string[] =>
    Array.from({ length: before - 1 }, (_, index) => index + 1).flatMap((old) =>
      TRIGGER_EVENTS.map(
        (event) => `DROP TRIGGER IF EXISTS ${triggerName(old, event)}`,
      ),
    );
  return {
    createTable: `CREATE VIRTUAL TABLE IF NOT EXISTS ${table} USING fts5(${idColumn} UNINDEXED, ${columns}, tokenize = 'unicode61 remove_diacritics 2')`,
    dropTable: `DROP TABLE IF EXISTS ${table}`,
    triggers: TRIGGER_EVENTS.map((event) => {
      const name = triggerName(version, event);
      return {
        name,
        sql: `CREATE TRIGGER IF NOT EXISTS ${name} ${bodies[event]}`,
      };
    }),
    retiredTriggerDrops,
    dropRetiredTriggers: retiredTriggerDrops(version),
  };
}

export type TextIndexDdl = ReturnType<typeof textIndexDdl>;

/** Which of the index's triggers exist. */
export async function presentTextIndexTriggers(
  em: EntityManager,
  { triggers }: TextIndexDdl,
): Promise<Set<string>> {
  const rows = await em
    .getKysely<{ sqlite_master: { type: string; name: string } }>({
      convertValues: false,
    })
    .selectFrom('sqlite_master')
    .select('name')
    .where('type', '=', 'trigger')
    .where(
      'name',
      'in',
      triggers.map((trigger) => trigger.name),
    )
    .execute();
  return new Set(rows.map((row) => row.name));
}

/**
 * Recreate the index, `fill` it from its source table and install its
 * triggers, in ONE transaction: a row written between the fill and the
 * triggers would otherwise be missed, and a crash part-way leaves the triggers
 * absent, which is what makes the next boot rebuild it. The table is dropped and
 * created again rather than emptied, so a changed definition takes effect.
 */
export async function rebuildTextIndex(
  em: EntityManager,
  index: TextIndexDdl,
  fill: (em: EntityManager) => Promise<unknown>,
): Promise<void> {
  await em.fork().transactional(async (tx) => {
    const run = async (statements: readonly string[]) => {
      for (const sql of statements) {
        await tx
          .getConnection()
          .execute(sql, [], 'run', tx.getTransactionContext());
      }
    };
    await run([
      ...index.dropRetiredTriggers,
      index.dropTable,
      index.createTable,
    ]);
    await fill(tx);
    await run(index.triggers.map((trigger) => trigger.sql));
  });
}
