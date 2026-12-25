import { runSqliteWorker } from '../../../db/sqlite-worker';

/** How long the worker's connection waits for a write lock another holds. */
const VACUUM_BUSY_TIMEOUT_MS = 60_000;

/**
 * Raw SQL by necessity: no builder expresses `VACUUM`, and it is recorded as an
 * exception in `.claude/rules/daemon-module-structure.md`. Constants only.
 */
const VACUUM_BODY = `(Database, { file, busyTimeoutMs }) => {
  const db = new Database(file, { timeout: busyTimeoutMs });
  try {
    db.exec('VACUUM');
  } finally {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      db.close();
    }
  }
}`;

/**
 * Rewrite the database file without its free pages, on a connection of its
 * own in a worker thread: better-sqlite3 is synchronous, so on the daemon's own
 * connection the statement would hold the event loop — every request, health
 * check included — for as long as it runs. Under WAL readers keep reading;
 * a writer on another connection gives up after its busy timeout, so it runs
 * only before the daemon serves anything (`StorageService.compactIfScheduled`).
 * The checkpoint runs whether or not the VACUUM succeeded: a failed one (a
 * full disk) leaves its pages in the WAL, the size of the database.
 */
export function vacuumDatabase(file: string, driver?: string): Promise<void> {
  return runSqliteWorker<void>(
    VACUUM_BODY,
    { file, busyTimeoutMs: VACUUM_BUSY_TIMEOUT_MS },
    driver,
  );
}
