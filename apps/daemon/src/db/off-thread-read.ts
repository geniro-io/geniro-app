import type { EntityManager } from '@mikro-orm/sqlite';
import { Logger } from '@nestjs/common';
import type { Compilable } from 'kysely';

import { SLOW_STATEMENT_MS, valueFreeSql } from './slow-statement-log';
import { runSqliteWorker } from './sqlite-worker';

const READ_BODY = `(Database, { file, sql, parameters }) => {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all(...parameters);
  } finally {
    db.close();
  }
}`;

const logger = new Logger('SlowStatement');

/**
 * The rows of one typed read that no batching can cut — a full-text match, an
 * aggregate over a whole journal — run in a worker thread on a read-only
 * connection. It sees committed rows only, so never call it inside a
 * transaction for what that transaction wrote. An in-memory database has no
 * second connection and is read on its own.
 */
export async function readOffThread<Row>(
  em: EntityManager,
  query: Compilable<Row>,
): Promise<Row[]> {
  const compiled = query.compile();
  const file = em.config.get('dbName');
  if (file === undefined || file === ':memory:') {
    return (await em.getKysely().executeQuery<Row>(compiled)).rows;
  }
  const started = performance.now();
  try {
    return await runSqliteWorker<Row[]>(READ_BODY, {
      file,
      sql: compiled.sql,
      parameters: [...compiled.parameters],
    });
  } finally {
    const ms = performance.now() - started;
    if (ms >= SLOW_STATEMENT_MS) {
      logger.warn(
        `slow statement off the event loop ${Math.round(ms)} ms: ${valueFreeSql(compiled.sql)}`,
      );
    }
  }
}
