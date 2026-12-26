import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type * as transcribeCpp from 'transcribe-cpp';

import {
  type SampleRange,
  SPEECH_LANGUAGES,
  SPEECH_SAMPLE_RATE,
  type SpeechPartial,
  type SpeechProgress,
  type SpeechTranscription,
} from '../speech.types';
import {
  fullerOf,
  gapsIn,
  type Heard,
  holdsMore,
  isSayable,
  Pace,
  quietestIn,
  repeatsIt,
  TIME_ERROR,
} from './missed-speech';
import {
  chunkSamples,
  common,
  lengthOf,
  liveSpeech,
  phrasesOf,
  placeIn,
  speechChunks,
} from './speech-chunks';

const SPEECH_THRESHOLD = 0.5;
/** Unbroken speech is cut at a breath before it outgrows one chunk. */
const MAX_SPEECH_MS = 12_000;

/** Speech that reaches this close to the end stops in the middle of a word, which Whisper then makes up. */
const WORD_OVER = 0.15 * SPEECH_SAMPLE_RATE;

const withoutLastWord = (text: string): string => text.replace(/\s*\S+$/, '');

/** How deep a chunk is parted: at its pauses, then at its sentences, and a sentence once more. */
const AGAIN = 3;
/** Speech this short can pass for any language. */
const SCRAP = 3 * SPEECH_SAMPLE_RATE;
/** A part shorter than this gives Whisper nothing to go on. */
const SHORTEST_PART = 0.6 * SPEECH_SAMPLE_RATE;
/** What a chunk hands on to the next one at most: more would outgrow what Whisper hears at a time. */
const MOST_CARRIED = 8 * SPEECH_SAMPLE_RATE;
/** The same words this many times in a row are Whisper going round in circles, and its times mean nothing. */
const CIRCLES = 3;

/** Whisper going round in circles is stopped with an error that carries the words before it. */
function heardBefore(
  err: unknown,
  signal: AbortSignal,
): transcribeCpp.TranscriptionResult {
  const { partialResult } = err as Partial<transcribeCpp.TranscribeError>;
  if (signal.aborted || partialResult === undefined) {
    throw err;
  }
  return partialResult;
}

interface Words {
  text: string;
  /** Some of the speech got no words. */
  missed: boolean;
}

const joined = (words: readonly Words[]): Words => ({
  text: words
    .map(({ text }) => text)
    .filter((text) => text !== '')
    .join(' '),
  missed: words.some(({ missed }) => missed),
});

interface HeardChunk {
  chunk: SampleRange[];
  whole: Heard;
  words: Words;
  /** How many languages the recording was known to have when the chunk was checked for lost speech. */
  checked: 'as one' | 'as two' | null;
}

/** What stays the same for every hearing of one recording. */
interface Recording {
  samples: Float32Array;
  speech: readonly SampleRange[];
  /** Null leaves it to Whisper. */
  language: string | null;
  hint: string[];
  signal: AbortSignal;
  onProgress: (progress: SpeechProgress) => void;
  /** Every hearing so far: the same sound is never heard twice. */
  heard: Map<string, Heard>;
}

const progressed = (
  { onProgress }: Recording,
  step: SpeechProgress['step'],
  range: readonly SampleRange[],
): void =>
  onProgress({ step, seconds: range.at(-1)!.end / SPEECH_SAMPLE_RATE });

const goesRound = ({ stretches }: Heard): boolean =>
  stretches.some((_, i) =>
    Array.from({ length: CIRCLES }, (_, n) => stretches[i + n]?.text).every(
      (text) => text === stretches[i]!.text,
    ),
  );

/**
 * Parts a chunk where its hearings start or stop a sentence, or in the middle
 * when they name no border. Each cut goes to the quietest moment around, which
 * without a pause may be the middle of a word: the parts then share the sound
 * between it and the border, so neither loses a syllable.
 */
function partsOf(
  { samples, speech }: Recording,
  chunk: readonly SampleRange[],
  hearings: readonly Heard[],
): SampleRange[][] {
  const { start } = chunk[0]!;
  const { end } = chunk.at(-1)!;
  const borders = [start, end];
  for (const hearing of hearings.filter((one) => !goesRound(one))) {
    for (const border of hearing.stretches.flatMap((one) => [
      one.start,
      one.end,
    ])) {
      if (borders.every((one) => Math.abs(one - border) > SHORTEST_PART)) {
        borders.push(border);
      }
    }
  }
  if (borders.length === 2) {
    const quarter = Math.round((end - start) / 4);
    borders.push(quietestIn(samples, start + quarter, end - quarter));
  }
  const cuts = borders
    .sort((a, b) => a - b)
    .map((border) => {
      if (border === start || border === end) {
        return { from: border, to: border };
      }
      const around = {
        start: Math.max(start, border - TIME_ERROR),
        end: Math.min(end, border + TIME_ERROR),
      };
      const quiet = quietestIn(samples, around.start, around.end);
      const hasPause = lengthOf(common(speech, [around])) < lengthOf([around]);
      return hasPause
        ? { from: quiet, to: quiet }
        : { from: Math.min(quiet, border), to: Math.max(quiet, border) };
    });
  return cuts
    .slice(1)
    .map(({ to }, i) => common(chunk, [{ start: cuts[i]!.from, end: to }]))
    .filter((part) => part.length > 0);
}

/**
 * Speech that goes on without a pause is cut anywhere, in the middle of a word
 * too. The sentence the cut fell into goes over to the next chunk whole, and so
 * does what the chunk's end got no words for.
 */
function carried(
  chunk: SampleRange[],
  whole: Heard,
  after: SampleRange[],
): { chunk: SampleRange[]; whole: Heard; after: SampleRange[] } {
  const same = { chunk, whole, after };
  const { end } = chunk.at(-1)!;
  const last = whole.stretches.at(-1);
  const goesOn = after[0]?.start === end;
  if (last === undefined || !goesOn) {
    return same;
  }
  const isCut = end - last.end <= TIME_ERROR;
  const cut = isCut ? last.start : last.end;
  const before = common(chunk, [{ start: chunk[0]!.start, end: cut }]);
  if (end - cut > MOST_CARRIED || lengthOf(before) < SCRAP) {
    return same;
  }
  const stretches = isCut ? whole.stretches.slice(0, -1) : whole.stretches;
  return {
    chunk: before,
    whole: {
      ...whole,
      stretches,
      text: isCut
        ? stretches.map(({ text }) => text.trim()).join(' ')
        : whole.text,
    },
    after: [{ start: cut, end: after[0]!.end }, ...after.slice(1)],
  };
}

function floatsOf(pcm: Uint8Array): Float32Array {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const samples = new Float32Array(Math.floor(pcm.byteLength / 2));
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = view.getInt16(i * 2, true) / 32_768;
  }
  return samples;
}

/** All that Whisper's prompt holds. The library would drop the words past it by itself, and with them the full stop that ends the list. */
const HINT_TOKENS = 223;

function heardIn(
  chunk: readonly SampleRange[],
  { text, language, segments }: transcribeCpp.TranscriptionResult,
): Heard {
  return {
    text: text.trim(),
    language: language === '' ? null : language,
    stretches: segments.map((segment) => ({
      start: placeIn(chunk, (segment.t0Ms * SPEECH_SAMPLE_RATE) / 1_000),
      end: placeIn(chunk, (segment.t1Ms * SPEECH_SAMPLE_RATE) / 1_000),
      text: segment.text,
    })),
  };
}

/** Whisper goes on in the style of its hint: a bare list makes it drop capitals and full stops, so the list ends as a sentence does. */
export function vocabularyHint(words: readonly string[]): string[] {
  return words.map((word, i) =>
    i === words.length - 1 && !/[.!?]$/.test(word) ? `${word}.` : word,
  );
}

/**
 * The two files of a model folder, by what is in it: the app may still run on a
 * model an older version downloaded. The detector's name says `vad`, which the
 * manifest keeps to; what a file holds is written in the file itself.
 */
export async function modelFiles(
  modelDir: string,
): Promise<{ vad: string; model: string }> {
  const names = (await readdir(modelDir)).filter((name) =>
    name.endsWith('.gguf'),
  );
  const vad = names.filter((name) => name.includes('vad'));
  const model = names.filter((name) => !name.includes('vad'));
  if (vad.length !== 1 || model.length !== 1) {
    throw new Error(
      `a speech model folder holds one detector and one recogniser, this one holds ${vad.length} and ${model.length}`,
    );
  }
  return { vad: join(modelDir, vad[0]!), model: join(modelDir, model[0]!) };
}

/** The package ships ESM alone, and the CommonJS build turns a written `import()` into the `require` it refuses. */
const importModule = new Function('id', 'return import(id)') as (
  id: 'transcribe-cpp',
) => Promise<typeof transcribeCpp>;

/** The only file that knows `transcribe-cpp`. */
export class Transcriber {
  /** Kept from one hearing to the next: a recording that goes on comes in pieces. */
  private readonly pace = new Pace();
  private lastLanguage: string | null = null;
  /** The recording has changed its language. */
  private twoLanguages = false;

  private constructor(
    readonly modelDir: string,
    private readonly vadModel: transcribeCpp.TranscribeModel,
    private readonly vad: transcribeCpp.VadSession,
    private readonly model: transcribeCpp.TranscribeModel,
    private readonly session: transcribeCpp.Session,
  ) {}

  static async load(modelDir: string): Promise<Transcriber> {
    const { setLogHandler, TranscribeModel: Model } =
      await importModule('transcribe-cpp');
    setLogHandler(() => undefined);
    const files = await modelFiles(modelDir);
    const vadModel = await Model.load(files.vad, { backend: 'cpu' });
    const model = await Model.load(files.model);
    return new Transcriber(
      modelDir,
      vadModel,
      vadModel.createVadSession(),
      model,
      model.createSession(),
    );
  }

  newRecording(): void {
    this.pace.newRecording();
    this.lastLanguage = null;
    this.twoLanguages = false;
  }

  async transcribe(
    pcm: Uint8Array,
    language: string | null,
    words: readonly string[],
    signal: AbortSignal,
    onProgress: (progress: SpeechProgress) => void = () => undefined,
  ): Promise<SpeechTranscription> {
    const samples = floatsOf(pcm);
    const speech = await this.speechIn(samples, signal);
    const recording = {
      samples,
      speech,
      language,
      hint: this.hintOf(words),
      signal,
      onProgress,
      heard: new Map(),
    };
    const {
      text,
      missed,
      language: spoken,
    } = await this.hearChunks(recording, speechChunks(speech, samples.length));
    return {
      outcome: text === '' ? 'no-speech' : 'text',
      text,
      missed,
      language: spoken,
    };
  }

  /** The words so far of a recording that goes on, from where the last answer settled. */
  async partial(
    pcm: Uint8Array,
    language: string | null,
    words: readonly string[],
    signal: AbortSignal,
  ): Promise<SpeechPartial> {
    const samples = floatsOf(pcm);
    const speech = await this.speechIn(samples, signal);
    const recording = {
      samples,
      speech,
      language,
      hint: this.hintOf(words),
      signal,
      onProgress: () => undefined,
      heard: new Map(),
    };
    const { settled, settledSamples, rest } = liveSpeech(
      speech,
      samples.length,
    );
    const goesOn = samples.length - (speech.at(-1)?.end ?? 0) < WORD_OVER;
    const heard = await this.hearChunks(recording, settled, rest);
    const tail =
      heard.open.length === 0
        ? ''
        : (await this.hear(recording, heard.open)).text;
    return {
      tail: goesOn ? withoutLastWord(tail) : tail,
      settled: heard.text,
      missed: heard.missed,
      settledSamples: Math.min(
        settledSamples,
        heard.open[0]?.start ?? settledSamples,
      ),
      spokenSamples: speech.at(-1)?.end ?? null,
    };
  }

  private async speechIn(
    samples: Float32Array,
    signal: AbortSignal,
  ): Promise<SampleRange[]> {
    const { segments } = await this.vad.run(samples, {
      threshold: SPEECH_THRESHOLD,
      maxSpeechMs: MAX_SPEECH_MS,
      signal,
    });
    return segments.map(({ startSample, endSample }) => ({
      start: startSample,
      end: endSample,
    }));
  }

  /** Hears chunks that are over, and over again whatever of them may have lost some speech. */
  private async hearChunks(
    recording: Recording,
    chunks: readonly SampleRange[][],
    rest: SampleRange[] = [],
  ): Promise<Words & { language: string | null; open: SampleRange[] }> {
    const heard: HeardChunk[] = [];
    let open = rest;
    const left = [...chunks];
    for (let next = left.shift(); next !== undefined; next = left.shift()) {
      const { chunk, whole, after } = carried(
        next,
        await this.hearOffered(recording, next),
        left[0] ?? open,
      );
      if (left.length === 0) {
        open = after;
      } else {
        left[0] = after;
      }
      this.pace.add(whole.text, common(recording.speech, chunk));
      heard.push({
        chunk,
        whole,
        words: { text: whole.text, missed: false },
        checked: null,
      });
      progressed(recording, 'reading', chunk);
    }
    for (let at = 0; at < heard.length;) {
      const one = heard[at]!;
      const { twoLanguages } = this;
      if (one.checked === null || (twoLanguages && one.checked === 'as one')) {
        one.words = await this.completed(recording, one.chunk, one.whole);
        one.checked =
          twoLanguages || one.words.text !== one.whole.text
            ? 'as two'
            : 'as one';
      }
      // What came before the first change of language may be translated too.
      at = this.twoLanguages === twoLanguages ? at + 1 : 0;
      progressed(recording, 'checking', one.chunk);
    }
    return {
      ...joined(heard.map(({ words }) => words)),
      language:
        heard.find(({ whole }) => whole.text !== '')?.whole.language ?? null,
      open,
    };
  }

  /**
   * Whisper puts a chunk into one language and says nothing of what it left out
   * in another, or translates it. Too few words for the speech show that, and
   * a recording that has changed its language once may do so in any chunk: it is
   * then parted and each part is heard alone.
   */
  private async completed(
    recording: Recording,
    chunk: SampleRange[],
    whole: Heard,
    again = AGAIN,
  ): Promise<Words> {
    const { speech } = recording;
    const said = common(speech, chunk);
    const phrases = phrasesOf(chunk);
    const hasGap = gapsIn(whole, said).length > 0;
    const isMissing = this.pace.isMissing(whole.text, said);
    const isShort =
      hasGap ||
      this.pace.isFew(whole.text, said) ||
      whole.stretches.some((stretch) =>
        this.pace.isMissing(stretch.text, common(said, [stretch])),
      );
    const mayBeTranslated =
      this.twoLanguages && (phrases.length > 1 || whole.stretches.length > 1);
    if (again === 0 || (!isShort && !mayBeTranslated)) {
      return { text: whole.text, missed: isMissing };
    }
    const ways: SampleRange[][][] = [];
    const hearings = [
      { ...whole, language: whole.language ?? recording.language },
    ];
    if (phrases.length > 1) {
      ways.push(phrases);
    } else if (isShort) {
      const other =
        (whole.language ?? recording.language) === 'ru' ? 'en' : 'ru';
      hearings.push({
        ...(await this.hear(recording, chunk, other)),
        language: other,
      });
      ways.push(partsOf(recording, chunk, hearings));
    } else {
      ways.push(partsOf(recording, chunk, [whole]));
    }
    if (phrases.length === 1 && isMissing) {
      ways.push(partsOf(recording, chunk, []));
    }
    let gapStays = hasGap;
    for (const parts of ways) {
      const words = await this.hearParts(recording, parts, hearings, again - 1);
      if (holdsMore(words.text, whole.text)) {
        this.twoLanguages = true;
        return words;
      }
      if (isMissing && repeatsIt(words.text, whole.text)) {
        return words;
      }
      gapStays &&= words.missed;
    }
    if (isShort) {
      this.pace.provenSlow();
    }
    return { text: whole.text, missed: isMissing || gapStays };
  }

  private async hearParts(
    recording: Recording,
    parts: readonly SampleRange[][],
    hearings: readonly Heard[],
    again: number,
  ): Promise<Words> {
    const heard: Heard[] = [];
    for (const part of parts) {
      const one = await this.hearOffered(recording, part);
      this.pace.add(one.text, common(recording.speech, part));
      heard.push(one);
      progressed(recording, 'checking', part);
    }
    const words: Words[] = [];
    for (const [i, part] of parts.entries()) {
      const one = await this.completed(recording, part, heard[i]!, again);
      const isInvented = !isSayable(one.text, common(recording.speech, part));
      words.push(
        isInvented
          ? { text: '', missed: true }
          : { ...one, text: fullerOf(one.text, part, hearings) },
      );
    }
    return joined(words);
  }

  /**
   * Hears a chunk. A scrap of speech can pass for a language dictation does not
   * offer ("И ещё" for "E isso?"): it is heard in the one before it.
   */
  private async hearOffered(
    recording: Recording,
    chunk: readonly SampleRange[],
  ): Promise<Heard> {
    const heard = await this.hear(recording, chunk);
    if (recording.language !== null || heard.text === '') {
      return heard;
    }
    if (SPEECH_LANGUAGES.some((offered) => offered === heard.language)) {
      this.twoLanguages ||=
        this.lastLanguage !== null && this.lastLanguage !== heard.language;
      this.lastLanguage = heard.language;
      return heard;
    }
    if (this.lastLanguage === null || lengthOf(chunk) > SCRAP) {
      this.lastLanguage = null;
      return heard;
    }
    return this.hear(recording, chunk, this.lastLanguage);
  }

  private async hear(
    recording: Recording,
    chunk: readonly SampleRange[],
    inLanguage = recording.language,
  ): Promise<Heard> {
    const { samples, speech, hint, signal, heard } = recording;
    const key = JSON.stringify([inLanguage, chunk]);
    const before = heard.get(key);
    if (before !== undefined) {
      return before;
    }
    const run = (vocabulary: string[]): Promise<Heard> =>
      this.session
        .run(chunkSamples(samples, chunk), {
          timestamps: 'segment',
          signal,
          ...(inLanguage === null ? {} : { language: inLanguage }),
          ...(vocabulary.length === 0 ? {} : { vocabulary }),
        })
        .catch((err: unknown) => heardBefore(err, signal))
        .then((result) => heardIn(chunk, result));
    let now = await run(hint);
    // Given words to go on with, Whisper now and then makes a page of text up for one "Mm.".
    if (hint.length > 0 && !isSayable(now.text, common(speech, chunk))) {
      now = await run([]);
    }
    heard.set(key, now);
    return now;
  }

  /** The words the model is told to spell, the first of them that fit its prompt. */
  private hintOf(words: readonly string[]): string[] {
    let fitting: string[] = [];
    for (let count = 1; count <= words.length; count += 1) {
      const hint = vocabularyHint(words.slice(0, count));
      if (this.model.tokenize(hint.join(', ')).length > HINT_TOKENS) {
        break;
      }
      fitting = hint;
    }
    return fitting;
  }

  dispose(): void {
    this.session.dispose();
    this.model.dispose();
    this.vad.dispose();
    this.vadModel.dispose();
  }
}
