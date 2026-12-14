import { Worker } from 'node:worker_threads';

/**
 * Run `body` in a worker thread of its own, on its own better-sqlite3
 * connection: better-sqlite3 is synchronous, so a long statement on the
 * daemon's connection holds the event loop, every request included. `body` is
 * the source of a function of `(Database, data)`; what it returns is the answer.
 */
export function runSqliteWorker<T>(
  body: string,
  data: Readonly<Record<string, unknown>>,
  driver: string = require.resolve('better-sqlite3'),
): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      `const { parentPort, workerData } = require('node:worker_threads');
parentPort.postMessage((${body})(require(workerData.driver), workerData.data));`,
      { eval: true, workerData: { driver, data } },
    );
    let answer: { value: T } | null = null;
    worker.once('message', (value: T) => {
      answer = { value };
    });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (answer === null) {
        reject(new Error(`the database worker stopped early (${code})`));
      } else {
        resolve(answer.value);
      }
    });
  });
}
