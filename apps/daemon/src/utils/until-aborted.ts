/** A wait given up because its signal fired; the work itself may still run on. */
export class WaitAbortedError extends Error {}

/**
 * `work`'s own outcome, or a {@link WaitAbortedError} as soon as `signal`
 * fires. What the work does after that is ignored, its failure included.
 */
export function untilAborted<T>(
  work: Promise<T>,
  signal: AbortSignal,
  reason: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(new WaitAbortedError(reason));
    const done = (): void => signal.removeEventListener('abort', abort);
    work.then(
      (value) => {
        done();
        resolve(value);
      },
      (err: unknown) => {
        done();
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}
