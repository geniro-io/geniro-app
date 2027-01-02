import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SQLITE_BUSY = 5;

export class AlreadyRunningError extends Error {
  constructor(dataDir: string) {
    super(
      `Geniro already runs on ${dataDir}. How it is: geniro status. To run a second one, give it a folder of its own in GENIRO_SERVER_DATA.`,
    );
  }
}

/**
 * Holds the data folder for this process until the answer is called, or throws
 * when another one holds it. The lock is the kernel's, on a file SQLite keeps
 * open: it goes with its process however that ends, so nothing a killed one
 * leaves behind has to be recognised or cleared.
 */
export function holdDataDir(dataDir: string): () => void {
  const lock = new DatabaseSync(join(dataDir, 'server.lock'), { timeout: 0 });
  try {
    lock.exec('BEGIN EXCLUSIVE');
  } catch (error) {
    lock.close();
    throw (error as { errcode?: number }).errcode === SQLITE_BUSY
      ? new AlreadyRunningError(dataDir)
      : error;
  }
  return () => lock.close();
}
