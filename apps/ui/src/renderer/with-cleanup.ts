/** Runs `work`, then `cleanup` whether it answered or threw. */
export async function withCleanup<T>(
  work: () => Promise<T>,
  cleanup: () => void | Promise<void>,
): Promise<T> {
  try {
    return await work();
  } finally {
    await cleanup();
  }
}
