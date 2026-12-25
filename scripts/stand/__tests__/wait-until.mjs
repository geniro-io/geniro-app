import { setTimeout as pause } from 'node:timers/promises';

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * What `probe` answers once it answers something. There is no deadline: a
 * process start alone outlasts any on a loaded Mac. The wait fails only when
 * the process `pid` it waits on is gone and the probe still has nothing.
 */
export async function waitUntil(what, pid, probe) {
  for (;;) {
    const running = isRunning(pid);
    const found = probe();
    if (found) return found;
    if (!running) throw new Error(`${what}: pid ${pid} exited first`);
    await pause(25);
  }
}
