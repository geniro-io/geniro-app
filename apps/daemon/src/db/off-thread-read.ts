import type { EntityManager } from '@mikro-orm/sqlite';
import { Logger } from '@nestjs/common';
import type { Compilable } from 'kysely';

import { SLOW_STATEMENT_MS, valueFreeSql } from './slow-statement-log';
import { runSqliteWorker } from './sqlite-worker';

const READ_BODY = `(Database, { file, statements }) => {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return statements.map(({ sql, parameters }) => db.prepare(sql).all(...parameters));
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
  return (await readAllOffThread(em, [query]))[0]!;
}

/**
 * The rows of several typed reads, in the order given, run one after another on
 * one worker's connection: for reads whose rows lie scattered over the file, so
 * the disk and not the statement is what they wait for. Answers land in memory
 * together, so the caller bounds how much one call asks for. With `readers`
 * that many workers share the reads, each on a connection and a snapshot of
 * its own.
 */
export async function readAllOffThread<Row>(
  em: EntityManager,
  queries: readonly Compilable<Row>[],
  readers = 1,
): Promise<Row[][]> {
  if (readers > 1 && queries.length > 1) {
    const share = Math.ceil(queries.length / readers);
    const shares: Promise<Row[][]>[] = [];
    for (let at = 0; at < queries.length; at += share) {
      shares.push(readAllOffThread(em, queries.slice(at, at + share)));
    }
    return (await Promise.all(shares)).flat();
  }
  if (queries.length === 0) {
    return [];
  }
  const compiled = queries.map((query) => query.compile());
  const file = em.config.get('dbName');
  if (file === undefined || file === ':memory:') {
    const answers: Row[][] = [];
    for (const query of compiled) {
      answers.push((await em.getKysely().executeQuery<Row>(query)).rows);
    }
    return answers;
  }
  const started = performance.now();
  try {
    return await runSqliteWorker<Row[][]>(READ_BODY, {
      file,
      statements: compiled.map(({ sql, parameters }) => ({
        sql,
        parameters: [...parameters],
      })),
    });
  } finally {
    const ms = performance.now() - started;
    if (ms >= SLOW_STATEMENT_MS) {
      const more =
        compiled.length === 1 ? '' : ` (and ${compiled.length - 1} more)`;
      logger.warn(
        `slow statement off the event loop ${Math.round(ms)} ms${more}: ${valueFreeSql(compiled[0]!.sql)}`,
      );
    }
  }
}
