/**
 * The CPU this thread spends in `work`, in ms. A wait for a core is not
 * counted, so a bound on it does not move with how busy the machine is.
 */
export async function cpuMs(work: () => unknown): Promise<number> {
  const started = process.threadCpuUsage();
  await work();
  const { user, system } = process.threadCpuUsage(started);
  return (user + system) / 1000;
}
