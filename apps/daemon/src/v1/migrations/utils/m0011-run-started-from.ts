import { type Kysely, sql } from 'kysely';

import type { DatabaseMigration } from '../migrations.types';
import { columnsByTable } from './rename-columns';

interface Rows {
  runs: { id: string; started_from: string | null };
}

/** The chats a messenger opened before a run kept which one, read off their conversations. */
export const runStartedFrom: DatabaseMigration = {
  id: '0011-run-started-from',
  kind: 'database',
  async up({ db }) {
    const columns = await columnsByTable(db);
    const runs = columns.get('runs');
    if (
      runs === undefined ||
      runs.has('started_from') ||
      !columns.has('trigger_threads')
    ) {
      return;
    }
    await db.schema
      .alterTable('runs')
      .addColumn('started_from', 'text')
      .execute();
    await (db as unknown as Kysely<Rows>)
      .updateTable('runs')
      .set({
        started_from: sql<string>`(select source from trigger_threads where run_id = runs.id)`,
      })
      .where(
        'id',
        'in',
        sql<string>`(select run_id from trigger_threads where run_id is not null)`,
      )
      .execute();
  },
  async down({ db }) {
    const columns = await columnsByTable(db);
    if (columns.get('runs')?.has('started_from') === true) {
      await db.schema.alterTable('runs').dropColumn('started_from').execute();
    }
  },
};
