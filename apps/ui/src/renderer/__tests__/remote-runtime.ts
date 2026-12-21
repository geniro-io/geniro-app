import type * as remoteSessionModule from '../remote/remote-session';

/** Whether the spec runs as a paired phone (a bare browser) or as the Mac's own window; jsdom alone reads as a phone. */
export const runtime = { remote: false };

/** The factory for `vi.mock('../remote/remote-session', …)`: `isRemoteRuntime()` answers `runtime.remote`. */
export async function remoteSessionAsRuntime(
  importOriginal: () => Promise<typeof remoteSessionModule>,
): Promise<typeof remoteSessionModule> {
  return { ...(await importOriginal()), isRemoteRuntime: () => runtime.remote };
}
