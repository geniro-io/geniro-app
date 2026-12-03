import type { AppSettingsSnapshot } from './app-settings';
import { DaemonConfigPush } from './daemon-config-push';

/**
 * Hands the daemon the copy of the agent-facing settings that `read_settings`
 * and `save_settings` work from (`PUT /v1/app-settings/snapshot`) — see
 * {@link DaemonConfigPush}.
 *
 * TWIN PARSER: `AppSettingsSnapshotSchema` in
 * `apps/daemon/src/v1/app-settings/app-settings.types.ts`.
 */
export class AppSettingsSnapshotPush extends DaemonConfigPush<AppSettingsSnapshot> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/app-settings/snapshot',
        what: 'the app settings copy',
        untilSaved:
          'the daemon answers settings reads from the copy it has until the next change is saved',
      },
      report,
      fetchImpl,
    );
  }
}
