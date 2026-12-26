import type { Settings } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

/** The body of `PUT /v1/pull-requests/follows/config`. */
export interface PullRequestFixConfig {
  autoFix: boolean;
  offSince: string | null;
  followSince: string;
}

/** Null until `followSince` is stamped: the daemon fixes nothing it cannot date. */
export function pullRequestFixConfigOf({
  pullRequests: { autoFix, offSince, followSince },
}: Pick<Settings, 'pullRequests'>): PullRequestFixConfig | null {
  return followSince === null ? null : { autoFix, offSince, followSince };
}

/**
 * Hands the daemon the general "fix pull requests" switch — see
 * {@link DaemonConfigPush}. Until the first push lands the daemon follows nothing.
 *
 * TWIN PARSER: `PullRequestFixConfigSchema` in `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export class PullRequestFixConfigPush extends DaemonConfigPush<PullRequestFixConfig> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/pull-requests/follows/config',
        what: 'the pull request fix settings',
        untilSaved:
          'the daemon keeps its previous settings until they are saved again',
      },
      report,
      fetchImpl,
    );
  }
}
