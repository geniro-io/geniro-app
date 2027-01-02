import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatSearchIndexDao } from '../v1/agents/dao/chat-search-index.dao';
import { ChatTextIndexService } from '../v1/agents/services/chat-text-index.service';
import { KnowledgeDocumentDao } from '../v1/knowledge/dao/knowledge-document.dao';
import { KnowledgeDocument } from '../v1/knowledge/entity/knowledge-document.entity';
import { KnowledgeTextIndexService } from '../v1/knowledge/services/knowledge-text-index.service';
import { MemoryDao } from '../v1/memory/dao/memory.dao';
import { Memory } from '../v1/memory/entity/memory.entity';
import { MemoryTextIndexService } from '../v1/memory/services/memory-text-index.service';
import { Item } from '../v1/runs/entity/item.entity';
import { Run } from '../v1/runs/entity/run.entity';
import mikroOrmConfig from './mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from './sqlite.driver';

// Installed profiles hold exactly this text. A statement that has to change
// needs a version bump in its ddl file, never only an edit here.
const INDEXES = [
  {
    name: 'chats',
    service: (orm: MikroORM) =>
      new ChatTextIndexService(new ChatSearchIndexDao(orm.em.fork())),
    create:
      "CREATE VIRTUAL TABLE IF NOT EXISTS chat_text USING fts5(item_id UNINDEXED, text, tokenize = 'unicode61 remove_diacritics 2')",
    drop: 'DROP TABLE IF EXISTS chat_text',
    rank: [],
    retired: [],
    triggers: [
      "CREATE TRIGGER IF NOT EXISTS chat_text_v1_after_insert AFTER INSERT ON items WHEN new.kind IN ('message', 'reasoning') AND (CASE WHEN json_valid(new.payload) THEN json_type(new.payload, '$.text') END) = 'text' BEGIN INSERT OR REPLACE INTO chat_text (rowid, item_id, text) VALUES (new.rowid, new.id, json_extract(new.payload, '$.text')); END",
      "CREATE TRIGGER IF NOT EXISTS chat_text_v1_after_update AFTER UPDATE OF kind, payload ON items BEGIN DELETE FROM chat_text WHERE rowid = old.rowid; INSERT OR REPLACE INTO chat_text (rowid, item_id, text) SELECT new.rowid, new.id, json_extract(new.payload, '$.text') WHERE new.kind IN ('message', 'reasoning') AND (CASE WHEN json_valid(new.payload) THEN json_type(new.payload, '$.text') END) = 'text'; END",
      'CREATE TRIGGER IF NOT EXISTS chat_text_v1_after_delete AFTER DELETE ON items BEGIN DELETE FROM chat_text WHERE rowid = old.rowid; END',
    ],
  },
  {
    name: 'knowledge',
    service: (orm: MikroORM) =>
      new KnowledgeTextIndexService(new KnowledgeDocumentDao(orm.em.fork())),
    create:
      "CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(document_id UNINDEXED, title, when_to_read, body, tokenize = 'unicode61 remove_diacritics 2')",
    drop: 'DROP TABLE IF EXISTS knowledge_fts',
    rank: [
      "INSERT INTO knowledge_fts(knowledge_fts, rank) VALUES('rank', 'bm25(0, 8.0, 4.0, 1.0)')",
    ],
    retired: [],
    triggers: [
      'CREATE TRIGGER IF NOT EXISTS knowledge_fts_v1_after_insert AFTER INSERT ON knowledge_documents BEGIN INSERT OR REPLACE INTO knowledge_fts (rowid, document_id, title, when_to_read, body) VALUES (new.rowid, new.id, new.title, new.when_to_read, new.body); END',
      'CREATE TRIGGER IF NOT EXISTS knowledge_fts_v1_after_update AFTER UPDATE OF title, when_to_read, body ON knowledge_documents BEGIN DELETE FROM knowledge_fts WHERE rowid = old.rowid; INSERT OR REPLACE INTO knowledge_fts (rowid, document_id, title, when_to_read, body) VALUES (new.rowid, new.id, new.title, new.when_to_read, new.body); END',
      'CREATE TRIGGER IF NOT EXISTS knowledge_fts_v1_after_delete AFTER DELETE ON knowledge_documents BEGIN DELETE FROM knowledge_fts WHERE rowid = old.rowid; END',
    ],
  },
  {
    name: 'memory',
    service: (orm: MikroORM) =>
      new MemoryTextIndexService(new MemoryDao(orm.em.fork())),
    create:
      "CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(memory_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2')",
    drop: 'DROP TABLE IF EXISTS memories_fts',
    rank: [
      "INSERT INTO memories_fts(memories_fts, rank) VALUES('rank', 'bm25(0, 8.0, 1.0)')",
    ],
    retired: [
      'DROP TRIGGER IF EXISTS memories_fts_v1_after_insert',
      'DROP TRIGGER IF EXISTS memories_fts_v1_after_update',
      'DROP TRIGGER IF EXISTS memories_fts_v1_after_delete',
    ],
    triggers: [
      'CREATE TRIGGER IF NOT EXISTS memories_fts_v2_after_insert AFTER INSERT ON memories BEGIN INSERT OR REPLACE INTO memories_fts (rowid, memory_id, title, body) VALUES (new.rowid, new.id, new.title, new.body); END',
      'CREATE TRIGGER IF NOT EXISTS memories_fts_v2_after_update AFTER UPDATE OF title, body ON memories BEGIN DELETE FROM memories_fts WHERE rowid = old.rowid; INSERT OR REPLACE INTO memories_fts (rowid, memory_id, title, body) VALUES (new.rowid, new.id, new.title, new.body); END',
      'CREATE TRIGGER IF NOT EXISTS memories_fts_v2_after_delete AFTER DELETE ON memories BEGIN DELETE FROM memories_fts WHERE rowid = old.rowid; END',
    ],
  },
];

async function database(): Promise<MikroORM> {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [Run, Item, Memory, KnowledgeDocument],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  return orm;
}

function stored(orm: MikroORM): Promise<unknown[]> {
  return orm.em
    .getConnection()
    .execute(
      'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name',
    );
}

describe.each(INDEXES)('the full-text index of $name', (index) => {
  let orm: MikroORM;

  beforeEach(async () => {
    orm = await database();
  });

  afterEach(async () => {
    await orm.close(true);
  });

  async function installAsReleased(target: MikroORM): Promise<void> {
    for (const sql of [index.create, ...index.rank, ...index.triggers]) {
      await target.em.getConnection().execute(sql, [], 'run');
    }
  }

  async function statementsOfBoot(): Promise<unknown[]> {
    const execute = vi.spyOn(orm.em.getConnection(), 'execute');
    try {
      await index.service(orm).ensure();
      return execute.mock.calls.map(([sql]) => sql);
    } finally {
      execute.mockRestore();
    }
  }

  it('is built by exactly the released statements', async () => {
    expect(await statementsOfBoot()).toEqual([
      index.create,
      ...index.rank,
      ...index.retired,
      index.drop,
      index.create,
      ...index.triggers,
      ...index.rank,
    ]);

    const released = await database();
    try {
      await installAsReleased(released);
      expect(await stored(orm)).toEqual(await stored(released));
    } finally {
      await released.close(true);
    }
  });

  it('is not rebuilt at boot on a profile that already has it', async () => {
    await installAsReleased(orm);
    const before = await stored(orm);

    expect(await statementsOfBoot()).toEqual([index.create, ...index.rank]);
    expect(await stored(orm)).toEqual(before);
  });
});
