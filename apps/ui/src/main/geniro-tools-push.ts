import type { Settings } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

/** The body of `PUT /v1/agents/geniro-tools`. */
export interface GeniroToolsConfig {
  mode: Settings['geniroTools'];
  bridges: Settings['codeModeBridges'];
}

/** The tools config the daemon holds, read from the settings that set it. */
export function geniroToolsConfigOf(
  settings: Pick<Settings, 'geniroTools' | 'codeModeBridges'>,
): GeniroToolsConfig {
  return {
    mode: settings.geniroTools,
    bridges: {
      files: settings.codeModeBridges.files,
      shell: settings.codeModeBridges.shell,
      edits: settings.codeModeBridges.edits,
    },
  };
}

/**
 * Hands the daemon the user's tools mode and code-mode bridges
 * (`Settings.geniroTools`, `Settings.codeModeBridges`,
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
