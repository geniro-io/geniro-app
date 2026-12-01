import type { Settings } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

/** The body of `PUT /v1/agents/options`. */
export interface AgentOptionsConfig {
  options: Settings['agentOptions'];
}

/**
 * Hands the daemon the user's agent switches (`Settings.agentOptions`,
 * `PUT /v1/agents/options`) — see {@link DaemonConfigPush}. Until the first
 * push lands the daemon reads each turn's own copy of the switches.
 *
 * TWIN PARSER: `AgentOptionsConfigSchema` in `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export class AgentOptionsPush extends DaemonConfigPush<AgentOptionsConfig> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/agents/options',
        what: 'the agent switches',
        untilSaved:
          'each run keeps the switches it was started with until they are saved again',
      },
      report,
      fetchImpl,
    );
  }
}
