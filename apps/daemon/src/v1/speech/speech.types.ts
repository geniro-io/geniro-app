import { z } from 'zod';

export const SPEECH_SAMPLE_RATE = 16_000;
const BYTES_PER_SAMPLE = 2;
/** TWIN: `DICTATION_MAX_SECONDS` in `apps/ui/src/shared/dictation.ts`. */
export const SPEECH_MAX_SECONDS = 5 * 60;
/** The recorder stops at the limit on a buffer boundary, so a full recording runs slightly over it. */
const SPEECH_SECONDS_SLACK = 2;
export const SPEECH_MAX_PCM_BYTES =
  (SPEECH_MAX_SECONDS + SPEECH_SECONDS_SLACK) *
  SPEECH_SAMPLE_RATE *
  BYTES_PER_SAMPLE;
/** TWINS: `DICTATION_WORDS_MAX` and `DICTATION_WORD_MAX_CHARS` in `apps/ui/src/shared/dictation.ts`. */
export const SPEECH_WORDS_MAX = 40;
export const SPEECH_WORD_MAX_CHARS = 50;

export const SPEECH_IDLE_UNLOAD_MS = 5 * 60_000;
export const SPEECH_RESTART_DELAYS_MS = [1_000, 5_000, 30_000] as const;
export const SPEECH_GIVE_UP_MS = 10 * 60_000;
export const SPEECH_LOAD_TIMEOUT_MS = 2 * 60_000;
/** TWIN: `transcribeTimeoutMs` in `apps/ui/src/renderer/dictation/transcribe.ts`, which waits a little longer. */
export function transcribeTimeoutMs(seconds: number): number {
  return SPEECH_LOAD_TIMEOUT_MS + Math.ceil(seconds) * 2_000;
}

/**
 * What Electron main pushes: whether dictation is on, and the folder of the
 * model it downloaded and verified.
 *
 * TWIN PARSER: `speechConfigOf` in `apps/ui/src/main/speech-config-push.ts`.
 */
export const SpeechConfigSchema = z
  .object({
    enabled: z.boolean(),
    modelDir: z.string().min(1).max(4096).nullable(),
  })
  .meta({ id: 'SpeechConfig' });
export type SpeechConfig = z.infer<typeof SpeechConfigSchema>;

export const SPEECH_STATES = ['off', 'no-model', 'ready'] as const;
export type SpeechState = (typeof SPEECH_STATES)[number];

/** A recording is read once through, and then what may have lost some words is checked. */
export const SPEECH_STEPS = ['reading', 'checking'] as const;

export const SpeechProgressSchema = z.object({
  step: z.enum(SPEECH_STEPS),
  /** How much of the recording this step has behind it. */
  seconds: z.number().nonnegative(),
});
export type SpeechProgress = z.infer<typeof SpeechProgressSchema>;

export const SpeechStatusSchema = z.object({
  state: z.enum(SPEECH_STATES),
  maxSeconds: z.number().int().positive(),
  /** The model folder a recording is being turned into text with; null when there is none. TWIN PARSER: `statusSchema` in `apps/ui/src/main/speech-config-push.ts`. */
  busyModelDir: z.string().nullable(),
  /** How far that recording is; null when there is none, or nothing of it is read yet. */
  progress: SpeechProgressSchema.nullable(),
});
export type SpeechStatus = z.infer<typeof SpeechStatusSchema>;

export const SPEECH_LANGUAGES = ['auto', 'ru', 'en'] as const;
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number];

/**
 * The limits are the service's to apply, not this schema's: a refused field is
 * logged with its value, and no sound or word of the user's may reach the log.
 */
export const TranscribeSpeechSchema = z.object({
  /** Base64 of 16 kHz mono int16 little-endian samples. */
  pcm: z.string(),
  language: z.enum(SPEECH_LANGUAGES),
  /** Spellings to prefer: the first `SPEECH_WORDS_MAX` are used. */
  words: z.array(z.string()),
});
export type TranscribeSpeech = z.infer<typeof TranscribeSpeechSchema>;

export const SPEECH_OUTCOMES = ['text', 'no-speech'] as const;

export const SpeechTranscriptionSchema = z.object({
  outcome: z.enum(SPEECH_OUTCOMES),
  /** Empty for `no-speech`. */
  text: z.string(),
  /** The language the model heard; null when it was told one. */
  language: z.string().nullable(),
  /** Some speech got no words, even heard again by itself. */
  missed: z.boolean(),
});
export type SpeechTranscription = z.infer<typeof SpeechTranscriptionSchema>;

/** What was said so far in a recording that goes on. */
export const SpeechPartialSchema = z.object({
  /** Speech a pause has ended: its words are final for the partials. */
  settled: z.string(),
  /** Some of the speech that is over got no words, even heard again by itself. */
  missed: z.boolean(),
  /** How much of the sent sound the next partial leaves out. */
  settledSamples: z.number().int().nonnegative(),
  /** Where in the sent sound the last speech ended; null when nobody spoke in it. */
  spokenSamples: z.number().int().nonnegative().nullable(),
  /** Speech that may still go on, so its words may still change. */
  tail: z.string(),
});
export type SpeechPartial = z.infer<typeof SpeechPartialSchema>;

interface SpeechSound {
  modelDir: string;
  /** Int16 samples, 16 kHz mono. */
  pcm: Uint8Array;
  language: string | null;
  words: string[];
}

/** One request to the speech child. */
export type SpeechWorkerRequest =
  | { op: 'load'; modelDir: string }
  | ({ op: 'transcribe' } & SpeechSound)
  | ({ op: 'partial' } & SpeechSound)
  /** Aborts the transcription in hand, if any. */
  | { op: 'cancel' };

export interface SpeechWorkerResults extends Record<string, unknown> {
  load: null;
  transcribe: SpeechTranscription;
  partial: SpeechPartial;
  cancel: null;
}

/** A stretch of the recording, in samples; `end` is exclusive. */
export interface SampleRange {
  start: number;
  end: number;
}
