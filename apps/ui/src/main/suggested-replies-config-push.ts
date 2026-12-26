import {
  SUGGESTED_REPLIES_ON_BY_DEFAULT,
  type SuggestedRepliesSettings,
} from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

export type SuggestedRepliesConfig = Omit<
  SuggestedRepliesSettings,
  'enabled'
> & { enabled: boolean };

/** The settings with "as Geniro decides" decided. */
export function suggestedRepliesConfigOf(
  settings: SuggestedRepliesSettings,
): SuggestedRepliesConfig {
  return {
    ...settings,
    enabled: settings.enabled ?? SUGGESTED_REPLIES_ON_BY_DEFAULT,
  };
}

/**
 * Hands the daemon the user's suggested replies settings
 * (`PUT /v1/suggested-replies/config`) — see {@link DaemonConfigPush}. Until
 * the first push lands the daemon suggests nothing.
 *
 * TWIN PARSER: `SuggestedRepliesConfigSchema` in
 * `apps/daemon/src/v1/suggested-replies/suggested-replies.types.ts`.
 */
export class SuggestedRepliesConfigPush extends DaemonConfigPush<SuggestedRepliesConfig> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/suggested-replies/config',
        what: 'the suggested replies settings',
        untilSaved:
          'the daemon keeps its previous suggested replies settings until they are saved again',
      },
      report,
      fetchImpl,
    );
  }
}
