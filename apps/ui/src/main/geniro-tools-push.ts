import type { Settings } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

/** The body of `PUT /v1/agents/geniro-tools`. */
export interface GeniroToolsConfig {
  mode: Settings['geniroTools'];
}

/**
 * Hands the daemon the user's tools mode (`Settings.geniroTools`,
 * `PUT /v1/agents/geniro-tools`) — see {@link DaemonConfigPush}. Until the first
 * push lands the daemon offers code mode, its own default.
 *
 * TWIN PARSER: `GeniroToolsConfigSchema` in `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export class GeniroToolsPush extends DaemonConfigPush<GeniroToolsConfig> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/agents/geniro-tools',
        what: 'the Geniro tools mode',
        untilSaved:
          'the daemon keeps the tools mode it has until it is saved again',
      },
      report,
      fetchImpl,
    );
  }
}
