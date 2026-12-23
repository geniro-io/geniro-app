import type { VoiceInputSettings } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

/** The body of `PUT /v1/speech/config`. */
export interface SpeechConfig {
  enabled: boolean;
  modelDir: string | null;
}

/** TWIN PARSER: `SpeechConfigSchema` in `apps/daemon/src/v1/speech/speech.types.ts`. */
export function speechConfigOf(
  mode: VoiceInputSettings['mode'],
  modelDir: string | null,
): SpeechConfig {
  return { enabled: mode === 'on', modelDir };
}

/** See {@link DaemonConfigPush}. */
export class SpeechConfigPush extends DaemonConfigPush<SpeechConfig> {
  constructor(report: (message: string) => void, fetchImpl?: typeof fetch) {
    super(
      {
        path: '/v1/speech/config',
        what: 'the voice input settings',
        untilSaved: 'dictation does not work until they are saved again',
      },
      report,
      fetchImpl,
    );
  }
}
