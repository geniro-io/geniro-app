import { describe, expect, it, vi } from 'vitest';

import { SPEECH_SAMPLE_RATE, type SpeechProgress } from '../speech.types';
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
const LETTER: Record<Language, string> = { ru: 'а', en: 'a' };

interface Spoken {
  language: Language;
  text: string;
}

/** Every sentence is one level of sound, its language's plus its number, and one word as long as its speech. */
function recordingOf(
  said: readonly Said[],
  lettersPerSecond = 14,
): { pcm: Int16Array; sentences: string[]; spoken: Map<number, Spoken> } {
  const pcm = new Int16Array(
    said.reduce((sum, [, seconds, pause]) => sum + seconds + pause, 0) *
      SPEECH_SAMPLE_RATE,
  );
  let at = 0;
  const spoken = new Map<number, Spoken>();
  said.forEach(([language, seconds, pauseAfter], i) => {
    const end = at + seconds * SPEECH_SAMPLE_RATE;
    const level = LOUDNESS[language] + i + 1;
    pcm.fill(level, at, end);
    spoken.set(level, {
      language,
      text: `${i + 1}`.padEnd(seconds * lettersPerSecond, LETTER[language]),
    });
    at = end + pauseAfter * SPEECH_SAMPLE_RATE;
  });
  return {
    pcm,
    spoken,
    sentences: [...spoken.values()].map((one) => one.text),
  };
}

interface Level {
  level: number;
  startSample: number;
  endSample: number;
}

/** Taken for the same level by every ear here, and quieter to the one that looks for a place to cut. */
const QUIETER = -500;

/** The levels of a recording one after another, silence left out. */
function levelsIn(samples: Float32Array): Level[] {
  const found: Level[] = [];
  let level = 0;
  samples.forEach((sample, i) => {
    const heard = Math.round(sample * 32_768);
    const now = heard % 1_000 >= 500 ? heard - QUIETER : heard;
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

/** Finds speech as the detector does: a change of language without a pause is one stretch to it. */
const detector = {
  run: async (samples: Float32Array) => {
    const segments: Level[] = [];
    for (const one of levelsIn(samples)) {
      const last = segments.at(-1);
      if (last?.endSample === one.startSample) {
        last.endSample = one.endSample;
      } else {
        segments.push({ ...one });
      }
    }
    return { segments };
  },
};

const A_SCRAP = 0.5 * SPEECH_SAMPLE_RATE;
const toMs = (sample: number): number => (sample * 1_000) / SPEECH_SAMPLE_RATE;

interface HearingOptions {
  language?: string;
  vocabulary?: string[];
}
type Hearing = (
  samples: Float32Array,
  options?: HearingOptions,
) => Promise<{
  language: string;
  text: string;
  segments: { t0Ms: number; t1Ms: number; text: string }[];
}>;

/**
 * Hears as Whisper does: puts everything into one language, Russian when there
 * is any, and says nothing of what it leaves out in the other.
 */
const whisperOn =
  (spoken: ReadonlyMap<number, Spoken>): Hearing =>
  async (samples, { language: told } = {}) => {
    const said = levelsIn(samples).filter(
      ({ startSample, endSample }) => endSample - startSample >= A_SCRAP,
    );
    const languages = said.map(({ level }) => spoken.get(level)!.language);
    const language =
      languages.find((one) => one === told) ??
      languages.find((one) => one === 'ru') ??
      'en';
    const segments = said.flatMap(({ level, startSample, endSample }) =>
      spoken.get(level)!.language === language
        ? [
            {
              t0Ms: toMs(startSample),
              t1Ms: toMs(endSample),
              text: spoken.get(level)!.text,
            },
          ]
        : [],
    );
    return {
      language,
      segments,
      text: segments.map(({ text }) => text).join(' '),
    };
  };

/** One token to a letter, so a spec can see where the prompt is full. */
const model = { tokenize: (text: string) => [...text] };

const transcriberOn = (
  hearing: Hearing,
  finder: unknown = detector,
): Transcriber =>
  Reflect.construct(Transcriber, [
    '/models/whisper',
    {},
    finder,
    model,
    { run: hearing },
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
    'at breaths',
    [
      ['ru', 2, 0.3],
      ['en', 2, 0.2],
      ['ru', 5, 0.3],
      ['en', 3, 0.5],
      ['ru', 2, 0.1],
      ['en', 4, 0.3],
    ],
  ],
  [
    'in the middle of a sentence, without a pause',
    [
      ['ru', 2, 0],
      ['en', 2, 0],
      ['ru', 3, 0.4],
      ['en', 2, 0],
      ['ru', 3, 0],
    ],
  ],
  [
    'over some minutes',
    Array.from({ length: 24 }, (_, i): Said => [
      i % 3 === 0 ? 'en' : 'ru',
      4,
      [0, 0.2, 0.8, 1.6][i % 4]!,
    ]),
  ],
];

describe.each(MIXED)('a dictation that changes the language %s', (_, said) => {
  const { pcm, sentences, spoken } = recordingOf(said);

  it('loses no sentence when it is heard at the end alone', async () => {
    const heard = await transcriberOn(whisperOn(spoken)).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(heard.text.split(' ')).toEqual(sentences);
    expect(heard.missed).toBe(false);
  });

  it('loses none, and says none twice, when it is heard while it goes on', async () => {
    const transcriber = transcriberOn(whisperOn(spoken));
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

it('brings back a sentence Whisper translated, once the language has changed', async () => {
  const { pcm, sentences, spoken } = recordingOf([
    ['ru', 4, 2],
    ['en', 3, 0],
    ['ru', 3, 0],
    ['en', 3, 0],
  ]);
  const honest = whisperOn(spoken);
  const hearing: Hearing = async (samples, options) => {
    const levels = levelsIn(samples).filter(
      ({ startSample, endSample }) => endSample - startSample >= A_SCRAP,
    );
    if (levels.length < 2) {
      return honest(samples, options);
    }
    const segments = levels.map(({ level, startSample, endSample }) => ({
      t0Ms: toMs(startSample),
      t1Ms: toMs(endSample),
      text: spoken.get(level)!.text.replaceAll(LETTER.ru, LETTER.en),
    }));
    return {
      language: 'en',
      segments,
      text: segments.map(({ text }) => text).join(' '),
    };
  };
  const { text } = await transcriberOn(hearing).transcribe(
    bytesOf(pcm),
    null,
    [],
    never,
  );
  expect(text.split(' ')).toEqual(sentences);
});

describe('a dictation in one language', () => {
  const SENTENCES = Array.from({ length: 20 }, (): Said => ['ru', 4, 0.5]);

  it.each([8, 14, 20])(
    'at %i letters a second is not heard over and over',
    async (lettersPerSecond) => {
      const { pcm, sentences, spoken } = recordingOf(
        SENTENCES,
        lettersPerSecond,
      );
      const hearing = vi.fn(whisperOn(spoken));
      const { text, missed } = await transcriberOn(hearing).transcribe(
        bytesOf(pcm),
        null,
        [],
        never,
      );
      expect(text.split(' ')).toEqual(sentences);
      expect(missed).toBe(false);
      expect(hearing.mock.calls.length).toBeLessThan(2 * SENTENCES.length);
    },
  );

  it('takes nothing Whisper makes up for the scraps a slow sentence is parted into', async () => {
    const { pcm, sentences, spoken } = recordingOf([['ru', 4, 0]], 5);
    const honest = whisperOn(spoken);
    const hearing: Hearing = async (samples, options) =>
      samples.length < 4 * SPEECH_SAMPLE_RATE
        ? {
            language: 'en',
            text: 'Thank you.',
            segments: [{ t0Ms: 0, t1Ms: 900, text: 'Thank you.' }],
          }
        : honest(samples, options);
    const { text } = await transcriberOn(hearing).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text).toBe(sentences[0]);
  });

  it('keeps a sentence said twice, which Whisper writes once', async () => {
    const { pcm, sentences, spoken } = recordingOf([
      ['en', 2, 0.1],
      ['en', 2, 0.1],
      ['en', 2, 0],
    ]);
    const twice = sentences[0]!;
    const honest = whisperOn(spoken);
    const hearing: Hearing = async (samples, options) => {
      const { language, segments } = await honest(samples, options);
      const text = segments.length === 0 ? '' : twice;
      return {
        language,
        text,
        segments: [{ t0Ms: 0, t1Ms: toMs(samples.length), text }],
      };
    };
    const { text } = await transcriberOn(hearing).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text.split(' ').length).toBeGreaterThan(1);
    expect(new Set(text.split(' '))).toEqual(new Set([twice]));
  });

  it('hears a scrap that passed for a third language in the one before it', async () => {
    const { pcm, sentences, spoken } = recordingOf([
      ['ru', 4, 2],
      ['ru', 1, 0],
    ]);
    const honest = whisperOn(spoken);
    const hearing: Hearing = async (samples, options) =>
      samples.length < 2 * SPEECH_SAMPLE_RATE && options?.language === undefined
        ? { language: 'pt', text: 'E isso?', segments: [] }
        : honest(samples, options);
    const { text } = await transcriberOn(hearing).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text.split(' ')).toEqual(sentences);
  });
});

describe('a hearing that fails', () => {
  const { pcm, sentences, spoken } = recordingOf([['ru', 4, 0]]);
  const failing =
    (partialResult?: Awaited<ReturnType<Hearing>>): Hearing =>
    () =>
      Promise.reject(Object.assign(new Error('stopped'), { partialResult }));

  it('gives the words it had when Whisper went round in circles', async () => {
    const before = await whisperOn(spoken)(
      Float32Array.from(pcm, (sample) => sample / 32_768),
    );
    const { text } = await transcriberOn(failing(before)).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text).toBe(sentences[0]);
  });

  it('is an error when it was cancelled, or had none', async () => {
    const cancelled = AbortSignal.abort();
    const before = { language: 'ru', text: 'сл', segments: [] };
    await expect(
      transcriberOn(failing(before)).transcribe(
        bytesOf(pcm),
        null,
        [],
        cancelled,
      ),
    ).rejects.toThrow('stopped');
    await expect(
      transcriberOn(failing()).transcribe(bytesOf(pcm), null, [], never),
    ).rejects.toThrow('stopped');
  });
});

it('says so when speech got no words, even heard again by itself', async () => {
  const { pcm, sentences, spoken } = recordingOf([
    ['ru', 4, 1],
    ['en', 4, 1],
    ['ru', 4, 0],
  ]);
  const honest = whisperOn(spoken);
  const hearing: Hearing = async (samples, options) => {
    const heard = await honest(samples, options);
    return heard.text.includes(sentences[1]!)
      ? { language: 'en', text: '', segments: [] }
      : heard;
  };
  const transcriber = transcriberOn(hearing);
  const { text, missed } = await transcriber.transcribe(
    bytesOf(pcm),
    null,
    [],
    never,
  );
  expect(text).toBe(`${sentences[0]} ${sentences[2]}`);
  expect(missed).toBe(true);
  expect(
    await transcriber.partial(bytesOf(pcm), null, [], never),
  ).toMatchObject({ missed: true });
});

it('hears no sound twice in the same language, however often it is checked', async () => {
  const { pcm, sentences, spoken } = recordingOf([
    ['ru', 3, 0],
    ['en', 3, 2],
    ['ru', 3, 0.3],
    ['ru', 3, 0],
  ]);
  const hearing = vi.fn(whisperOn(spoken));
  const { text } = await transcriberOn(hearing).transcribe(
    bytesOf(pcm),
    null,
    [],
    never,
  );
  expect(text.split(' ')).toEqual(sentences);
  const heard = hearing.mock.calls.map(
    ([samples, options]) =>
      `${samples.length} ${samples[0]} ${samples.at(-1)} ${options?.language}`,
  );
  expect(new Set(heard).size).toBe(heard.length);
});

describe('a language that changes without any pause', () => {
  const DIP = 0.04 * SPEECH_SAMPLE_RATE;
  const said: Said[] = Array.from({ length: 5 }, (_, i): Said => [
    i % 2 === 0 ? 'ru' : 'en',
    3,
    0,
  ]);
  const { pcm, sentences, spoken } = recordingOf(said);
  /** The quietest moment near a border is inside the first word after it, as between "т" and "к" of "Отключи". */
  for (let border = 3; border < 15; border += 3) {
    const at = (border + 0.1) * SPEECH_SAMPLE_RATE;
    pcm.subarray(at, at + DIP).forEach((level, i, dip) => {
      dip[i] = level + QUIETER;
    });
  }

  /** A sentence that is not heard from its start loses its first sound. */
  const clipping =
    (late = 0): Hearing =>
    async (samples, options) => {
      const heard = await whisperOn(spoken)(samples, options);
      const whole = 3 * SPEECH_SAMPLE_RATE;
      const segments = heard.segments.map(({ t0Ms, t1Ms, text }) => ({
        t0Ms: t0Ms + (t0Ms === 0 ? 0 : late),
        t1Ms,
        text:
          ((t1Ms - t0Ms) * SPEECH_SAMPLE_RATE) / 1_000 < whole - DIP / 2
            ? text.slice(1)
            : text,
      }));
      return {
        ...heard,
        segments,
        text: segments.map(({ text }) => text).join(' '),
      };
    };

  it('keeps the first sound of a sentence a quiet consonant follows', async () => {
    const { text } = await transcriberOn(clipping()).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text.split(' ')).toEqual(sentences);
  });

  it('takes that sound from the hearing of the whole when Whisper’s times are late', async () => {
    const { text } = await transcriberOn(clipping(90)).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text.split(' ')).toEqual(sentences);
  });
});

describe('speech that goes on without a pause past what is heard at a time', () => {
  const LONGEST = 12 * SPEECH_SAMPLE_RATE;
  /** The detector cuts unbroken speech where its limit falls, in the middle of a word too. */
  const cutting = {
    run: async (samples: Float32Array) => {
      const { segments } = await detector.run(samples);
      return {
        segments: segments.flatMap(({ level, startSample, endSample }) =>
          Array.from(
            { length: Math.ceil((endSample - startSample) / LONGEST) },
            (_, i): Level => ({
              level,
              startSample: startSample + i * LONGEST,
              endSample: Math.min(endSample, startSample + (i + 1) * LONGEST),
            }),
          ),
        ),
      };
    },
  };
  const { pcm, sentences, spoken } = recordingOf(
    Array.from({ length: 11 }, (_, i): Said => [
      i % 3 === 1 ? 'en' : 'ru',
      5,
      0,
    ]),
  );

  it('gives the sentence a cut fell into to the next chunk whole', async () => {
    const { text } = await transcriberOn(whisperOn(spoken), cutting).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
    );
    expect(text.split(' ')).toEqual(sentences);
  });

  it('does so while the recording goes on, too', async () => {
    const transcriber = transcriberOn(whisperOn(spoken), cutting);
    const texts: string[] = [];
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
      texts.push(heard.settled);
      from += heard.settledSamples;
    }
    const last = await transcriber.transcribe(
      bytesOf(pcm.slice(from)),
      null,
      [],
      never,
    );
    texts.push(last.text);
    expect(texts.join(' ').split(/\s+/).filter(Boolean)).toEqual(sentences);
  });

  it('tells how far it is with reading, and then with checking, up to the end of both', async () => {
    const told: SpeechProgress[] = [];
    await transcriberOn(whisperOn(spoken), cutting).transcribe(
      bytesOf(pcm),
      null,
      [],
      never,
      (progress) => told.push(progress),
    );
    for (const step of ['reading', 'checking'] as const) {
      const seconds = told
        .filter((one) => one.step === step)
        .map((one) => one.seconds);
      expect(seconds.length).toBeGreaterThan(2);
      expect(seconds[0]).toBeLessThan(20);
      expect(seconds.at(-1)).toBe(55);
    }
    expect(told.findIndex(({ step }) => step === 'checking')).toBe(
      told.findLastIndex(({ step }) => step === 'reading') + 1,
    );
  });
});

describe('the words the model is told to spell', () => {
  const { pcm, sentences, spoken } = recordingOf([['ru', 4, 0]]);
  const honest = whisperOn(spoken);

  it('are the first of the given ones that fit its prompt, a sentence still', async () => {
    const hearing = vi.fn(honest);
    const words = Array.from({ length: 40 }, (_, i) => `word-${i}`.padEnd(20));
    await transcriberOn(hearing).transcribe(bytesOf(pcm), null, words, never);
    const given = hearing.mock.calls[0]![1]!.vocabulary!;
    expect(given.length).toBeGreaterThan(5);
    expect(given.length).toBeLessThan(words.length);
    expect(given.join(', ').length).toBeLessThanOrEqual(223);
    expect(given.slice(0, -1)).toEqual(words.slice(0, given.length - 1));
    expect(given.at(-1)).toMatch(/\.$/);
  });

  it('are left out when what it hears with them could not have been said', async () => {
    const hearing: Hearing = async (samples, options) =>
      options?.vocabulary === undefined
        ? honest(samples, options)
        : { language: 'ru', text: 'дальше '.repeat(120), segments: [] };
    const heard = await transcriberOn(hearing).transcribe(
      bytesOf(pcm),
      null,
      ['Geniro'],
      never,
    );
    expect(heard).toMatchObject({ text: sentences[0], missed: false });
  });
});

it('says where the last speech of a recording that goes on ended, or that there was none', async () => {
  const { pcm, spoken } = recordingOf([
    ['ru', 2, 1],
    ['ru', 2, 3],
  ]);
  const transcriber = transcriberOn(whisperOn(spoken));
  const after = async (seconds: number): Promise<number | null> =>
    (
      await transcriber.partial(
        bytesOf(pcm.slice(0, seconds * SPEECH_SAMPLE_RATE)),
        null,
        [],
        never,
      )
    ).spokenSamples;
  expect(await after(8)).toBe(5 * SPEECH_SAMPLE_RATE);
  expect(
    (
      await transcriber.partial(
        bytesOf(new Int16Array(SPEECH_SAMPLE_RATE)),
        null,
        [],
        never,
      )
    ).spokenSamples,
  ).toBeNull();
});
