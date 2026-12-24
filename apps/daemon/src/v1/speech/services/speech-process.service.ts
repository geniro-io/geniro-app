import { extname, join } from 'node:path';

import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  ResidentWorker,
  type ResidentWorkerLaunch,
  workerScriptLaunch,
} from '../../../utils/resident-worker';
import {
  SPEECH_GIVE_UP_MS,
  SPEECH_IDLE_UNLOAD_MS,
  SPEECH_RESTART_DELAYS_MS,
  type SpeechWorkerRequest,
  type SpeechWorkerResults,
} from '../speech.types';

export const SPEECH_WORKER_LAUNCH = Symbol('SPEECH_WORKER_LAUNCH');

export class SpeechUnavailableError extends Error {}

function defaultLaunch(): ResidentWorkerLaunch {
  return workerScriptLaunch(
    join(__dirname, '..', 'worker'),
    'speech-worker',
    extname(__filename),
  );
}

/** Owns the one speech child: Whisper and the speech detector. */
@Injectable()
export class SpeechProcessService extends ResidentWorker<
  SpeechWorkerRequest,
  SpeechWorkerResults
> {
  constructor(
    @Optional()
    @Inject(SPEECH_WORKER_LAUNCH)
    launch: ResidentWorkerLaunch = defaultLaunch(),
  ) {
    super(launch, {
      label: 'speech',
      idleUnloadMs: SPEECH_IDLE_UNLOAD_MS,
      restartDelaysMs: SPEECH_RESTART_DELAYS_MS,
      giveUpMs: SPEECH_GIVE_UP_MS,
      workOps: new Set(['transcribe']),
      logOutput: false,
      unavailable: (message) => new SpeechUnavailableError(message),
    });
  }

  protected handshake(): Promise<void> {
    return Promise.resolve();
  }
}
