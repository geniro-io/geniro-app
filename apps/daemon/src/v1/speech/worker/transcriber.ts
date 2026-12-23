import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type * as transcribeCpp from 'transcribe-cpp';

import {
  type SampleRange,
  SPEECH_SAMPLE_RATE,
  type SpeechPartial,
  type SpeechTranscription,
} from '../speech.types';
import {
  byLanguage,
  chunkSamples,
  liveSpeech,
  phrasesOf,
  speechChunks,
  tellsLanguage,
} from './speech-chunks';

const SPEECH_THRESHOLD = 0.5;
/** Unbroken speech is cut at a breath before it outgrows one chunk. */
const MAX_SPEECH_MS = 12_000;

/** Speech that reaches this close to the end stops in the middle of a word, which Whisper then makes up. */
const WORD_OVER = 0.15 * SPEECH_SAMPLE_RATE;

const withoutLastWord = (text: string): string => text.replace(/\s*\S+$/, '');

interface Heard {
  text: string;
  language: string | null;
}

const NO_SPEECH: SpeechTranscription = {
  outcome: 'no-speech',
  text: '',
  language: null,
};

function floatsOf(pcm: Uint8Array): Float32Array {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const samples = new Float32Array(Math.floor(pcm.byteLength / 2));
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = view.getInt16(i * 2, true) / 32_768;
  }
  return samples;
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

  async transcribe(
    pcm: Uint8Array,
    language: string | null,
    words: readonly string[],
    signal: AbortSignal,
  ): Promise<SpeechTranscription> {
    const samples = floatsOf(pcm);
    const chunks = speechChunks(
      await this.speechIn(samples, signal),
      samples.length,
    );
    const texts: string[] = [];
    let heard: string | null = null;
    for (const chunk of chunks) {
      const result = await this.hearChunk(
        samples,
        chunk,
        language,
        words,
        signal,
      );
      if (result.text !== '') {
        texts.push(result.text);
        heard ??= result.language;
      }
    }
    return texts.length === 0
      ? NO_SPEECH
      : { outcome: 'text', text: texts.join(' '), language: heard };
  }

  /** The words so far of a recording that goes on, from where the last answer settled. */
  async partial(
    pcm: Uint8Array,
    language: string | null,
    words: readonly string[],
    signal: AbortSignal,
  ): Promise<SpeechPartial> {
    const samples = floatsOf(pcm);
    const segments = await this.speechIn(samples, signal);
    const { settled, settledSamples, rest } = liveSpeech(
      segments,
      samples.length,
    );
    const goesOn = samples.length - (segments.at(-1)?.end ?? 0) < WORD_OVER;
    const texts: string[] = [];
    for (const chunk of settled) {
      texts.push(
        (await this.hearChunk(samples, chunk, language, words, signal)).text,
      );
    }
    const tail =
      rest.length === 0
        ? ''
        : (await this.hear(samples, rest, language, words, signal)).text;
    return {
      tail: goesOn ? withoutLastWord(tail) : tail,
      settled: texts.join(' ').trim(),
      settledSamples,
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

  /**
   * Hears a chunk that is over. Whisper reads a chunk in one language and drops,
   * or translates, what is said in another, so with the language left to it the
   * phrases are asked theirs first, and the chunk is parted where it changes.
   */
  private async hearChunk(
    samples: Float32Array,
    chunk: SampleRange[],
    language: string | null,
    words: readonly string[],
    signal: AbortSignal,
  ): Promise<Heard> {
    const phrases = phrasesOf(chunk);
    if (language !== null || phrases.length === 1) {
      return this.hear(samples, chunk, language, words, signal);
    }
    const heard: (Heard & { ranges: SampleRange[] })[] = [];
    for (const ranges of phrases) {
      heard.push({
        ranges,
        ...(tellsLanguage(ranges)
          ? await this.hear(samples, ranges, null, words, signal)
          : { text: '', language: null }),
      });
    }
    const parts: Heard[] = [];
    for (const run of byLanguage(heard)) {
      parts.push(
        run.length === 1
          ? run[0]!
          : await this.hear(
              samples,
              run.flatMap(({ ranges }) => ranges),
              null,
              words,
              signal,
            ),
      );
    }
    return {
      text: parts
        .map(({ text }) => text)
        .filter((text) => text !== '')
        .join(' '),
      language: parts[0]!.language,
    };
  }

  private async hear(
    samples: Float32Array,
    chunk: readonly SampleRange[],
    language: string | null,
    words: readonly string[],
    signal: AbortSignal,
  ): Promise<Heard> {
    const result = await this.session.run(chunkSamples(samples, chunk), {
      timestamps: 'none',
      signal,
      ...(language === null ? {} : { language }),
      ...(words.length === 0 ? {} : { vocabulary: vocabularyHint(words) }),
    });
    return {
      text: result.text.trim(),
      language: result.language === '' ? null : result.language,
    };
  }

  dispose(): void {
    this.session.dispose();
    this.model.dispose();
    this.vad.dispose();
    this.vadModel.dispose();
  }
}
