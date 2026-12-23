import { Injectable, Logger } from '@nestjs/common';
import {
  BadRequestException,
  BaseException,
  ConflictException,
} from '@packages/common';

import {
  SPEECH_LOAD_TIMEOUT_MS,
  SPEECH_MAX_PCM_BYTES,
  SPEECH_MAX_SECONDS,
  SPEECH_SAMPLE_RATE,
  SPEECH_WORD_MAX_CHARS,
  SPEECH_WORDS_MAX,
  type SpeechConfig,
  type SpeechStatus,
  type SpeechTranscription,
  type SpeechWorkerRequest,
  type TranscribeSpeech,
  transcribeTimeoutMs,
} from '../speech.types';
import {
  SpeechProcessService,
  SpeechUnavailableError,
} from './speech-process.service';

const CANCEL_TIMEOUT_MS = 5_000;

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function usableWords(words: readonly string[]): string[] {
  return words
    .map((word) => word.trim())
    .filter((word) => word !== '' && word.length <= SPEECH_WORD_MAX_CHARS)
    .slice(0, SPEECH_WORDS_MAX);
}

/**
 * Dictation: hands one recording at a time to the speech child. The log takes
 * the length, the size, the time and the number of characters, never the sound
 * or a word of it.
 */
@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);
  private config: SpeechConfig = { enabled: false, modelDir: null };
  private current: {
    signal: AbortSignal;
    settled: Promise<void>;
    modelDir: string;
  } | null = null;

  constructor(private readonly process: SpeechProcessService) {}

  /** A recording in hand is finished with the model it began with; the child then starts anew with the next one. */
  setConfig(config: SpeechConfig): SpeechConfig {
    const idle = this.current === null;
    if (
      !config.enabled ||
      config.modelDir === null ||
      (idle && config.modelDir !== this.config.modelDir)
    ) {
      this.process.stop();
    }
    this.process.forgiveFailures();
    this.config = config;
    return config;
  }

  status(): SpeechStatus {
    return {
      state: !this.config.enabled
        ? 'off'
        : this.config.modelDir === null
          ? 'no-model'
          : 'ready',
      maxSeconds: SPEECH_MAX_SECONDS,
      busyModelDir: this.current?.modelDir ?? null,
    };
  }

  /** Loads the model while the user is still talking. A failure shows on the transcription itself. */
  prepare(): void {
    const modelDir = this.readyModelDir();
    if (this.current !== null) {
      return;
    }
    this.process
      .request(
        { op: 'load', modelDir },
        SPEECH_LOAD_TIMEOUT_MS,
      )
      .catch((err: unknown) => {
        this.logger.warn(
          `the speech model could not be loaded ahead: ${messageOf(err)}`,
        );
      });
  }

  async transcribe(
    { pcm, language, words }: TranscribeSpeech,
    signal: AbortSignal,
  ): Promise<SpeechTranscription> {
    const modelDir = this.readyModelDir();
    const samples = Buffer.from(pcm, 'base64');
    if (samples.byteLength > SPEECH_MAX_PCM_BYTES) {
      throw new BaseException('SPEECH_TOO_LONG', 413, {
        description: `a recording can be at most ${SPEECH_MAX_SECONDS / 60} minutes long`,
      });
    }
    if (samples.byteLength === 0 || samples.byteLength % 2 !== 0) {
      throw new BadRequestException(
        'SPEECH_INVALID',
        'the recording is not 16-bit sound',
      );
    }
    if (this.current?.signal.aborted === true) {
      await this.current.settled;
    }
    if (this.current !== null) {
      throw new ConflictException(
        'SPEECH_BUSY',
        'another recording is being turned into text',
      );
    }
    const seconds = samples.byteLength / 2 / SPEECH_SAMPLE_RATE;
    const startedAt = Date.now();
    const work = this.run(
      {
        op: 'transcribe',
        modelDir,
        pcm: samples,
        language: language === 'auto' ? null : language,
        words: usableWords(words),
      },
      transcribeTimeoutMs(seconds),
      signal,
    );
    const current = {
      signal,
      modelDir,
      settled: work.then(
        () => undefined,
        () => undefined,
      ),
    };
    this.current = current;
    const measured = `${seconds.toFixed(1)} s, ${samples.byteLength} bytes`;
    try {
      const result = await work;
      this.logger.log(
        `transcribed ${measured} in ${Date.now() - startedAt} ms: ${result.outcome}, ${result.text.length} characters`,
      );
      return result;
    } catch (err) {
      const spent = `after ${Date.now() - startedAt} ms`;
      if (signal.aborted) {
        this.logger.log(`transcribing ${measured} was cancelled ${spent}`);
        throw new BaseException('SPEECH_CANCELLED', 499, {
          description: 'the recording was cancelled',
        });
      }
      this.logger.warn(
        `transcribing ${measured} failed ${spent}: ${messageOf(err)}`,
      );
      throw new BaseException('SPEECH_FAILED', 503, {
        description: 'the recording could not be turned into text',
      });
    } finally {
      if (this.current === current) {
        this.current = null;
        if (this.config.modelDir !== modelDir) {
          this.process.stop();
        }
      }
    }
  }

  private async run(
    request: Extract<SpeechWorkerRequest, { op: 'transcribe' }>,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<SpeechTranscription> {
    const cancel = (): void => {
      if (this.process.alive) {
        this.process
          .request({ op: 'cancel' }, CANCEL_TIMEOUT_MS)
          .catch(() => this.process.stop());
      }
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      signal.throwIfAborted();
      return await this.process.request(request, timeoutMs);
    } catch (err) {
      if (err instanceof SpeechUnavailableError) {
        this.process.stop();
      }
      throw err;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }

  private readyModelDir(): string {
    const { enabled, modelDir } = this.config;
    if (!enabled || modelDir === null) {
      throw new ConflictException(
        'SPEECH_NOT_READY',
        enabled ? 'the speech model is not downloaded' : 'voice input is off',
      );
    }
    return modelDir;
  }
}
