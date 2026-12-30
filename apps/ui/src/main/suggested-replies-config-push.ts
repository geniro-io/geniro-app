import {
  SUGGESTED_REPLIES_ON_BY_DEFAULT,
  type SuggestedRepliesSettings,
} from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

export type SuggestedRepliesConfig = Pick<
  SuggestedRepliesSettings,
  'writer'
> & {
  enabled: boolean;
  chosen: Omit<
    NonNullable<SuggestedRepliesSettings['chosen']>,
    'modelName'
  > | null;
};

/** The settings with "as Geniro decides" decided, and without the name the screen keeps for the model. */
export function suggestedRepliesConfigOf(
  settings: SuggestedRepliesSettings,
): SuggestedRepliesConfig {
  const { enabled, writer, chosen } = settings;
  return {
    enabled: enabled ?? SUGGESTED_REPLIES_ON_BY_DEFAULT,
    writer,
    chosen:
      chosen === null
        ? null
        : {
            agent: chosen.agent,
            model: chosen.model,
            effort: chosen.effort,
            modelParameters: chosen.modelParameters,
            configDir: chosen.configDir,
          },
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
