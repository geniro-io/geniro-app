import type { DaemonHandle } from '../shared/contracts';
import { PUSH_TIMEOUT_MS } from './daemon-config-push';

/**
 * Tells the daemon settings.json was just written, whichever key changed
 * (`POST /v1/app-settings/changed`), so it announces it to paired devices:
 * Electron's own push never reaches a browser. A failure is reported and never
 * thrown; the writer has nothing to do about a device that misses one.
 *
 * TWIN PARSER: `AppSettingsController.changed` in
 * `apps/daemon/src/v1/app-settings/controllers/app-settings.controller.ts`.
 */
export async function announceSettingsWritten(
  handle: DaemonHandle | null,
  report: (message: string) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (handle === null) {
    return;
  }
  try {
    const response = await fetchImpl(
      `http://${handle.host}:${handle.port}/v1/app-settings/changed`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${handle.token}` },
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      report(
        `the daemon refused to announce a settings write (${response.status}); paired devices read it on their next change`,
      );
    }
  } catch (error) {
    report(
      `a settings write could not be announced to the daemon: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
