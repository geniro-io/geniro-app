import type { GitIdentity, MachineLink } from '../shared/machines';
import { DaemonConfigPush } from './daemon-config-push';

/**
 * Hands the daemon the user's machines that chats can run on
 * (`PUT /v1/machines/links`) — see {@link DaemonConfigPush}. Until the first
 * push lands the daemon offers no machine.
 *
 * TWIN PARSER: `MachineLinksConfigSchema` in
 * `apps/daemon/src/v1/machines/machines.types.ts`.
 */
export interface MachineLinksConfig {
  machines: MachineLink[];
  gitIdentity: GitIdentity | null;
}

export class MachineLinksPush extends DaemonConfigPush<MachineLinksConfig> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/machines/links',
        what: 'the list of machines',
        untilSaved: 'chats on them wait until it is sent again',
      },
      report,
      fetchImpl,
    );
  }
}
