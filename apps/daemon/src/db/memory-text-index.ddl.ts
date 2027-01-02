import { textIndexDdl } from './text-index';

/**
 * The full-text index of the shared agent memory: one SQLite FTS5 table over
 * each entry's title and body, kept in step with `memories` by three triggers.
 *
 * The second recorded exception to the typed-builder rule
 * (`.claude/rules/daemon-module-structure.md`), for the reason `chat-text-index.ddl.ts`
 * gives: no builder can say `CREATE VIRTUAL TABLE … USING fts5`, and a
 * trigger's body is SQL. Every statement is a constant, and every QUERY against
 * the table goes through the typed builder.
 *
 * Rows are keyed by `memories.rowid`, with `memory_id` beside it for the join.
 * A table rebuild by the schema sync drops the triggers, which
 * `MemoryTextIndexService.ensure` detects at boot and answers by rebuilding the
 * index from `memories`. {@link MEMORY_TEXT_RANK} is an INSERT stored in
 * `memories_fts_config`, so a drop and recreate loses it: `ensure` runs it at
 * every boot.
 *
 * CHANGING ANY STATEMENT HERE means bumping {@link MEMORY_TEXT_VERSION}, for
 * the reasons the chat index's doc block gives: every statement is
 * `IF NOT EXISTS`, and a new version's missing triggers are what make the next
 * boot rebuild.
 */

export const MEMORY_TEXT_VERSION = 2;

/**
 * The FTS table and its shadow tables, for the schema sync to leave out of
 * its introspection (see `CHAT_TEXT_TABLES`). Never matches `memories` itself.
 */
export const MEMORY_TEXT_TABLES = /^memories_fts(_|$)/;

export const MEMORY_TEXT_INDEX = textIndexDdl({
  table: 'memories_fts',
  version: MEMORY_TEXT_VERSION,
  source: 'memories',
  idColumn: 'memory_id',
  columns: 'title, body',
  values: 'new.title, new.body',
  watched: 'title, body',
});

export const {
  triggers: MEMORY_TEXT_TRIGGERS,
  retiredTriggerDrops: retiredMemoryTriggerDrops,
} = MEMORY_TEXT_INDEX;

/** Weights are positional and count the UNINDEXED column. */
export const MEMORY_TEXT_RANK = `INSERT INTO memories_fts(memories_fts, rank) VALUES('rank', 'bm25(0, 8.0, 1.0)')`;
