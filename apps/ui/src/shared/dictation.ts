import type { SearchModelFailureReason } from './search-model';

export const VOICE_INPUT_LANGUAGES = ['auto', 'ru', 'en'] as const;
export type VoiceInputLanguage = (typeof VOICE_INPUT_LANGUAGES)[number];

/** `offer`: the button is there and its first press offers the model. `off`: no button at all. */
export const VOICE_INPUT_MODES = ['offer', 'on', 'off'] as const;
export type VoiceInputMode = (typeof VOICE_INPUT_MODES)[number];

/** TWIN: `SPEECH_MAX_SECONDS` in `apps/daemon/src/v1/speech/speech.types.ts`. */
export const DICTATION_MAX_SECONDS = 5 * 60;
/** TWINS: `SPEECH_WORDS_MAX` and `SPEECH_WORD_MAX_CHARS` in `apps/daemon/src/v1/speech/speech.types.ts`. */
export const DICTATION_WORDS_MAX = 40;
export const DICTATION_WORD_MAX_CHARS = 50;

/** The folder under `<userData>` that holds the speech model, apart from the search model's: deleting that one clears its whole folder. */
export const SPEECH_MODEL_DIR_NAME = 'speech-models';

/** Each fits one line beside its button at 390 px, so the row keeps its height when a download fails. */
export const SPEECH_MODEL_FAILURE_SENTENCES: Record<
  SearchModelFailureReason,
  string
> = {
  'not-published': "The model isn't published yet.",
  'disk-full': 'Not enough disk space.',
  checksum: 'The download arrived damaged.',
  network: 'The network connection failed.',
  unknown: 'Something went wrong.',
};

/** Said before macOS asks for the microphone, and beside the microphone setting. */
export const AGENTS_MICROPHONE_NOTICE =
  'Once macOS allows it, commands your agents run can use the microphone too.';
