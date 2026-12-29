import { DaemonConfigPush } from './daemon-config-push';

/** The body of `PUT /v1/clouds/config`. */
export interface RemoteWorkConfig {
  enabled: boolean;
}

/**
 * Tells the daemon whether chats may run in a vendor's cloud
 * (`Settings.remoteWorkEnabled`). Until the first push lands none may.
 *
 * TWIN PARSER: `RemoteWorkConfigSchema` in `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export class RemoteWorkPush extends DaemonConfigPush<RemoteWorkConfig> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/clouds/config',
        what: 'the remote work setting',
        untilSaved: 'chats keep the places they could run in',
      },
      report,
      fetchImpl,
    );
  }
}
