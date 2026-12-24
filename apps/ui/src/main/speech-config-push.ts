import { z } from 'zod';

import type { DaemonHandle, VoiceInputSettings } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

const STATUS_TIMEOUT_MS = 5_000;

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

const statusSchema = z.object({ busyModelDir: z.string().nullable() });

/** See {@link DaemonConfigPush}; it also asks which model a recording is being read with. */
export class SpeechConfigPush extends DaemonConfigPush<SpeechConfig> {
  constructor(
    report: (message: string) => void,
    private readonly statusFetch: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/speech/config',
        what: 'the voice input settings',
        untilSaved: 'dictation does not work until they are saved again',
      },
      report,
      statusFetch,
    );
  }

  /** The model folder a recording is being turned into text with, null when there is none; undefined when the daemon did not say. */
  async busyModelDir(
    handle: DaemonHandle | null,
  ): Promise<string | null | undefined> {
    if (handle === null) {
      return undefined;
    }
    const response = await this.statusFetch(
      `http://${handle.host}:${handle.port}/v1/speech/status`,
      {
        headers: { authorization: `Bearer ${handle.token}` },
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      return undefined;
    }
    return statusSchema.safeParse(await response.json()).data?.busyModelDir;
  }
}
