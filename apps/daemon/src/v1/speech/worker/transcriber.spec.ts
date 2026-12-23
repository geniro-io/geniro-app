import { describe, expect, it } from 'vitest';

import { SPEECH_SAMPLE_RATE } from '../speech.types';
import { Transcriber, vocabularyHint } from './transcriber';

describe('vocabularyHint', () => {
  it('ends the list as a sentence, so the text keeps its capitals and full stops', () => {
    expect(vocabularyHint(['pnpm full-check', 'commit'])).toEqual([
      'pnpm full-check',
      'commit.',
    ]);
    expect(vocabularyHint(['Node.js', 'Yahoo!'])).toEqual([
      'Node.js',
      'Yahoo!',
    ]);
    expect(vocabularyHint([])).toEqual([]);
  });
});

type Language = 'ru' | 'en';
type Said = [language: Language, seconds: number, pauseAfter: number];

const LOUDNESS: Record<Language, number> = { ru: 1_000, en: 2_000 };

/** Every sentence is one level of sound: its language's, plus its number. */
function recordingOf(said: readonly Said[]): {
  pcm: Int16Array;
  sentences: string[];
} {
  const pcm = new Int16Array(
    said.reduce((sum, [, seconds, pause]) => sum + seconds + pause, 0) *
      SPEECH_SAMPLE_RATE,
  );
  let at = 0;
  const sentences = said.map(([language, seconds, pauseAfter], i) => {
    const end = at + seconds * SPEECH_SAMPLE_RATE;
    pcm.fill(LOUDNESS[language] + i + 1, at, end);
    at = end + pauseAfter * SPEECH_SAMPLE_RATE;
    return `${language}${i + 1}`;
  });
  return { pcm, sentences };
}

/** The levels of a recording one after another, silence left out. */
function levelsIn(
  samples: Float32Array,
): { level: number; startSample: number; endSample: number }[] {
  const found: { level: number; startSample: number; endSample: number }[] = [];
  let level = 0;
  samples.forEach((sample, i) => {
    const now = Math.round(sample * 32_768);
    if (now !== level) {
      level = now;
      if (now !== 0) {
        found.push({ level, startSample: i, endSample: i });
      }
    }
    if (now !== 0) {
      found.at(-1)!.endSample = i + 1;
    }
  });
  return found;
}

const heardLanguage = (level: number): Language =>
  level > LOUDNESS.en ? 'en' : 'ru';

/** Hears as Whisper does: the first words choose the language, and what is said in another is left out. */
const whisper = {
  run: async (samples: Float32Array) => {
    const levels = levelsIn(samples).map(({ level }) => level);
    const language = heardLanguage(levels[0]!);
    return {
      language,
      text: levels
        .filter((level) => heardLanguage(level) === language)
        .map((level) => `${language}${level - LOUDNESS[language]}`)
        .join(' '),
    };
  },
};
const detector = {
  run: async (samples: Float32Array) => ({ segments: levelsIn(samples) }),
};

const transcriber = Reflect.construct(Transcriber, [
  '/models/whisper',
  {},
  detector,
  {},
  whisper,
]) as Transcriber;
const bytesOf = (pcm: Int16Array): Uint8Array =>
  new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
const never = new AbortController().signal;

const MIXED: [string, Said[]][] = [
  [
    'at long pauses',
    [
      ['ru', 5, 2],
      ['en', 6, 2],
      ['ru', 4, 3],
      ['en', 5, 0],
    ],
  ],
  [
    'at short ones, inside one chunk',
    [
      ['ru', 2, 0.8],
      ['en', 2, 0.8],
      ['ru', 2, 1],
      ['en', 2, 1],
    ],
  ],
  [
    'over some minutes',
    Array.from({ length: 24 }, (_, i): Said => [
      i % 3 === 0 ? 'en' : 'ru',
      4,
      i % 2 === 0 ? 0.8 : 1.4,
    ]),
  ],
];

describe.each(MIXED)('a dictation that changes the language %s', (_, said) => {
  const { pcm, sentences } = recordingOf(said);

  it('loses no sentence when it is heard at the end alone', async () => {
    const { text } = await transcriber.transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text.split(' ')).toEqual(sentences);
  });

  it('loses none, and says none twice, when it is heard while it goes on', async () => {
    const settled: string[] = [];
    let from = 0;
    for (
      let until = SPEECH_SAMPLE_RATE;
      until < pcm.length;
      until += SPEECH_SAMPLE_RATE
    ) {
      const heard = await transcriber.partial(
        bytesOf(pcm.slice(from, until)),
        null,
        [],
        never,
      );
      settled.push(heard.settled);
      from += heard.settledSamples;
    }
    const { text } = await transcriber.transcribe(
      bytesOf(pcm.slice(from)),
      null,
      [],
      never,
    );
    expect([...settled, text].join(' ').split(/\s+/).filter(Boolean)).toEqual(
      sentences,
    );
  });
});
