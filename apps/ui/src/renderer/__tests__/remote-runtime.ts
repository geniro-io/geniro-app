import type * as remoteSessionModule from '../remote/remote-session';

/**
 * Whether the spec runs as the Mac's own window (`false`), as a paired phone
 * (`true`), or as jsdom reads it (`null`: no preload bridge at import, so a phone).
 * `guest` set apart makes a remote window that is its owner's, as a server's own is.
 */
export const runtime = {
  remote: false as boolean | null,
  guest: null as boolean | null,
};

/** The factory for `vi.mock('../remote/remote-session', …)`: `isRemoteRuntime()` answers `runtime.remote`, and `isGuestDevice()` `runtime.guest` where one is set. */
export async function remoteSessionAsRuntime(
  importOriginal: () => Promise<typeof remoteSessionModule>,
): Promise<typeof remoteSessionModule> {
  const actual = await importOriginal();
  return {
    ...actual,
    isRemoteRuntime: () => runtime.remote ?? actual.isRemoteRuntime(),
    isGuestDevice: () =>
      runtime.guest ?? runtime.remote ?? actual.isGuestDevice(),
  };
}
