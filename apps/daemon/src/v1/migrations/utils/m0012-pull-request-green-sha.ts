import type { Kysely } from 'kysely';

import type { DatabaseMigration } from '../migrations.types';
import { columnsByTable } from './rename-columns';

interface Rows {
  pull_request_follows: { head_sha: string | null; green_sha: string | null };
}

/** The commits known before passed checks were news count as told, or an update would open a turn for every green pull request at once. */
export const pullRequestGreenSha: DatabaseMigration = {
  id: '0012-pull-request-green-sha',
  kind: 'database',
  async up({ db }) {
    const follows = (await columnsByTable(db)).get('pull_request_follows');
    if (follows === undefined || follows.has('green_sha')) {
      return;
    }
    await db.schema
      .alterTable('pull_request_follows')
      .addColumn('green_sha', 'text')
      .execute();
    await (db as unknown as Kysely<Rows>)
      .updateTable('pull_request_follows')
      .set((eb) => ({ green_sha: eb.ref('head_sha') }))
      .execute();
  },
  async down({ db }) {
    const follows = (await columnsByTable(db)).get('pull_request_follows');
    if (follows?.has('green_sha') === true) {
      await db.schema
        .alterTable('pull_request_follows')
        .dropColumn('green_sha')
        .execute();
    }
  },
};
