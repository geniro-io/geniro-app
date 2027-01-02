import { textIndexDdl } from './text-index';

/**
 * The full-text index of every chat's messages and reasoning: one SQLite FTS5
 * table, kept in step with `items` by three triggers.
 *
 * The recorded exception to the typed-builder rule
 * (`.claude/rules/daemon-module-structure.md` names this file). Neither MikroORM's
 * schema generator nor Kysely's schema builder can say `CREATE VIRTUAL TABLE …
 * USING fts5`, and a trigger's body is SQL by definition. Every statement is a
 * constant: nothing here is built from a runtime value, and every QUERY against
 * the table goes through the typed builder.
 *
 * Triggers rather than writes from TypeScript, because `items` is written by
 * more than one path (the persist seam, ORM flushes, run teardown's purge) and
 * a path that forgot the index would leave it silently stale. Inside the
 * database the index moves in the same transaction as the row, so a message is
 * searchable the moment it is stored.
 *
 * Rows are keyed by `items.rowid` so a delete is a rowid lookup; `item_id`
 * rides beside it so a read joins on the item's real id. A table rebuild by the
 * schema sync drops its triggers (and may renumber rowids), which is exactly
 * what `ChatTextIndexService.ensure` checks for at boot: any trigger missing
 * means the index is rebuilt from `items`.
 *
 * CHANGING ANY STATEMENT HERE means bumping {@link CHAT_TEXT_VERSION}: every
 * statement is `IF NOT EXISTS`, so an install that already has the index would
 * otherwise keep the old definition for good. A new version's triggers are
 * missing on the next boot, which rebuilds the table and the triggers and
 * drops every earlier version's. The inserts are `OR REPLACE` so that two
 * versions' triggers left installed together — an older build started on a
 * newer profile — rewrite one row instead of failing every message write on
 * the duplicate rowid.
 *
 * `CASE WHEN json_valid(…)` guards every JSON read: a malformed payload must
 * never fail the item write the trigger runs inside.
 */

export const CHAT_TEXT_VERSION = 1;

/**
 * The FTS table and the shadow tables FTS5 keeps beside it (`chat_text_data`,
 * `_idx`, `_content`, `_docsize`, `_config`), for the schema sync to leave
 * out of its introspection: it reads every table's columns, an FTS5 column
 * has no declared type, and MikroORM's type mapping throws on one — so every
 * boot after the index exists would fail inside `orm.schema.update`.
 */
export const CHAT_TEXT_TABLES = /^chat_text(_|$)/;

/** What the index holds: the rows a person or an agent wrote in words. */
export const CHAT_TEXT_KINDS = ['message', 'reasoning'] as const;

export const CHAT_TEXT_INDEX = textIndexDdl({
  table: 'chat_text',
  version: CHAT_TEXT_VERSION,
  source: 'items',
  idColumn: 'item_id',
  columns: 'text',
  values: `json_extract(new.payload, '$.text')`,
  watched: 'kind, payload',
  when: `new.kind IN (${CHAT_TEXT_KINDS.map((kind) => `'${kind}'`).join(', ')}) AND (CASE WHEN json_valid(new.payload) THEN json_type(new.payload, '$.text') END) = 'text'`,
});

export const { triggers: CHAT_TEXT_TRIGGERS, retiredTriggerDrops } =
  CHAT_TEXT_INDEX;
