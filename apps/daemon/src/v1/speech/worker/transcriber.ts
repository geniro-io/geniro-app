import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import type * as transcribeCpp from 'transcribe-cpp';

import type { SpeechTranscription } from '../speech.types';
import { chunkSamples, speechChunks } from './speech-chunks';

const SPEECH_THRESHOLD = 0.5;
/** Unbroken speech is cut at a breath before it outgrows one chunk. */
const MAX_SPEECH_MS = 25_000;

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
    const { segments } = await this.vad.run(samples, {
      threshold: SPEECH_THRESHOLD,
      maxSpeechMs: MAX_SPEECH_MS,
      signal,
    });
    const chunks = speechChunks(
      segments.map(({ startSample, endSample }) => ({
        start: startSample,
        end: endSample,
      })),
      samples.length,
    );
    const texts: string[] = [];
    let heard: string | null = null;
    for (const chunk of chunks) {
      const result = await this.session.run(chunkSamples(samples, chunk), {
        timestamps: 'none',
        signal,
        ...(language === null ? {} : { language }),
        ...(words.length === 0 ? {} : { vocabulary: vocabularyHint(words) }),
      });
      const text = result.text.trim();
      if (text !== '') {
        texts.push(text);
        heard ??= result.language === '' ? null : result.language;
      }
    }
    return texts.length === 0
      ? NO_SPEECH
      : { outcome: 'text', text: texts.join(' '), language: heard };
  }

  dispose(): void {
    this.session.dispose();
    this.model.dispose();
    this.vad.dispose();
    this.vadModel.dispose();
  }
}
