import { textIndexDdl } from './text-index';

/**
 * The full-text index of the knowledge store: one SQLite FTS5 table over each
 * document's title, when-to-read line and body, kept in step with
 * `knowledge_documents` by three triggers.
 *
 * The third recorded exception to the typed-builder rule
 * (`.claude/rules/daemon-module-structure.md`), for the reason
 * `chat-text-index.ddl.ts` gives. Every statement is a constant, and every
 * QUERY against the table goes through the typed builder.
 *
 * Rows are keyed by `knowledge_documents.rowid`, with `document_id` beside it
 * for the join. {@link KNOWLEDGE_TEXT_RANK} is an INSERT stored in
 * `knowledge_fts_config`, so a drop and recreate loses it:
 * `KnowledgeTextIndexService.ensure` runs it at every boot.
 *
 * CHANGING ANY STATEMENT HERE means bumping {@link KNOWLEDGE_TEXT_VERSION}, for
 * the reasons the chat index's doc block gives.
 *
 * Keep {@link KNOWLEDGE_TEXT_TABLES} in `skipTables` for as long as a profile
 * may hold this table, a revert included: an FTS5 column has no declared type,
 * so a schema sync that sees it throws at every boot.
 */

export const KNOWLEDGE_TEXT_VERSION = 1;

/** The FTS table and its shadow tables, for the schema sync to leave out. */
export const KNOWLEDGE_TEXT_TABLES = /^knowledge_fts(_|$)/;

export const KNOWLEDGE_TEXT_INDEX = textIndexDdl({
  table: 'knowledge_fts',
  version: KNOWLEDGE_TEXT_VERSION,
  source: 'knowledge_documents',
  idColumn: 'document_id',
  columns: 'title, when_to_read, body',
  values: 'new.title, new.when_to_read, new.body',
  watched: 'title, when_to_read, body',
});

export const KNOWLEDGE_TEXT_TRIGGERS = KNOWLEDGE_TEXT_INDEX.triggers;

/** Weights are positional and count the UNINDEXED column. */
export const KNOWLEDGE_TEXT_RANK = `INSERT INTO knowledge_fts(knowledge_fts, rank) VALUES('rank', 'bm25(0, 8.0, 4.0, 1.0)')`;
