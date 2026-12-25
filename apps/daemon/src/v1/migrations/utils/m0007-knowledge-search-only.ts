import type { ExpressionBuilder, Kysely } from 'kysely';

import type { DatabaseMigration } from '../migrations.types';
import { columnsByTable } from './rename-columns';

interface KnowledgeRows {
  knowledge_documents: {
    id: string;
    rev: number;
    approved_at: number | null;
    search_only: boolean | number;
  };
  knowledge_revisions: {
    document_id: string;
    rev: number | null;
    status: string;
    source_actor: string;
    approved_at: number | null;
    created_at: number;
    decided_at: number | null;
  };
}

/** An agent's applied write is stamped decided within its own call; one decided later was approved by the user. */
const DECIDED_BY_HAND_MS = 1000;

function takenByUser(
  eb: ExpressionBuilder<KnowledgeRows, 'knowledge_revisions'>,
) {
  return eb.or([
    eb('knowledge_revisions.source_actor', '=', 'user'),
    eb(
      eb(
        'knowledge_revisions.decided_at',
        '-',
        eb.ref('knowledge_revisions.created_at'),
      ),
      '>',
      DECIDED_BY_HAND_MS,
    ),
  ]);
}

/**
 * Taking a document off the list of new chats used to clear its review. The
 * list gets a column of its own, and text the user wrote or approved gets its
 * review back, staying off the list. An agent's text nobody can be shown to
 * have approved stays unreviewed.
 */
export const knowledgeSearchOnly: DatabaseMigration = {
  id: '0007-knowledge-search-only',
  kind: 'database',
  async up({ db }) {
    const columns = await columnsByTable(db);
    const documents = columns.get('knowledge_documents');
    if (documents === undefined || !columns.has('knowledge_revisions')) {
      return;
    }
    if (!documents.has('search_only')) {
      await db.schema
        .alterTable('knowledge_documents')
        .addColumn('search_only', 'integer', (column) =>
          column.notNull().defaultTo(false),
        )
        .execute();
    }
    const rows = db as unknown as Kysely<KnowledgeRows>;
    await rows
      .updateTable('knowledge_revisions')
      .set((eb) => ({
        approved_at: eb.fn.coalesce('decided_at', 'created_at'),
      }))
      .where('status', '=', 'applied')
      .where('approved_at', 'is', null)
      .where(takenByUser)
      .execute();
    const current = (
      eb: ExpressionBuilder<KnowledgeRows, 'knowledge_documents'>,
    ) =>
      eb
        .selectFrom('knowledge_revisions')
        .whereRef(
          'knowledge_revisions.document_id',
          '=',
          'knowledge_documents.id',
        )
        .whereRef('knowledge_revisions.rev', '=', 'knowledge_documents.rev')
        .where('knowledge_revisions.status', '=', 'applied')
        .where('knowledge_revisions.approved_at', 'is not', null)
        .select('knowledge_revisions.approved_at')
        .limit(1);
    await rows
      .updateTable('knowledge_documents')
      .set((eb) => ({ approved_at: current(eb), search_only: 1 }))
      .where('approved_at', 'is', null)
      .where((eb) => eb.exists(current(eb)))
      .execute();
  },
  async down({ db }) {
    const documents = (await columnsByTable(db)).get('knowledge_documents');
    if (documents?.has('search_only') !== true) {
      return;
    }
    await (db as unknown as Kysely<KnowledgeRows>)
      .updateTable('knowledge_documents')
      .set({ approved_at: null })
      .where('search_only', '=', 1)
      .execute();
    await db.schema
      .alterTable('knowledge_documents')
      .dropColumn('search_only')
      .execute();
  },
};
