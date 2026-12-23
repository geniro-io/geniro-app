import { describe, expect, it } from 'vitest';

import { type SampleRange, SPEECH_SAMPLE_RATE } from '../speech.types';
import {
  byLanguage,
  chunkSamples,
  liveSpeech,
  phrasesOf,
  speechChunks,
  tellsLanguage,
} from './speech-chunks';

const at = (...seconds: [number, number][]): SampleRange[] =>
  seconds.map(([start, end]) => ({
    start: start * SPEECH_SAMPLE_RATE,
    end: end * SPEECH_SAMPLE_RATE,
  }));
const WINDOW = 30 * SPEECH_SAMPLE_RATE;
const total = (chunk: readonly SampleRange[]): number =>
  chunk.reduce((sum, { start, end }) => sum + end - start, 0);

describe('speechChunks', () => {
  it('hands the model no long pause, before, between or after the words', () => {
    const chunks = speechChunks(
      at([40, 43], [80, 84]),
      160 * SPEECH_SAMPLE_RATE,
    );

    expect(total(chunks.flat())).toBeLessThanOrEqual(8 * SPEECH_SAMPLE_RATE);
  });

  it('never hears together what a long pause parts, however short: Whisper drops the passage that changes the language', () => {
    const chunks = speechChunks(
      at([0, 5], [5.4, 7], [8.5, 11], [13, 20], [21, 23]),
      24 * SPEECH_SAMPLE_RATE,
    );

    expect(chunks.map((chunk) => chunk.length)).toEqual([2, 1, 1, 1]);
  });

  it('keeps every sample of speech, once and in order, in chunks of one Whisper window at most', () => {
    const segments = at(
      ...Array.from({ length: 50 }, (_, i): [number, number] => [
        i * 6,
        i * 6 + 5,
      ]),
      [300, 380],
    );
    const samples = 400 * SPEECH_SAMPLE_RATE;

    const chunks = speechChunks(segments, samples);

    expect(chunks.every((chunk) => total(chunk) <= WINDOW)).toBe(true);
    const ranges = chunks.flat();
    for (let i = 1; i < ranges.length; i += 1) {
      expect(ranges[i]!.start).toBeGreaterThanOrEqual(ranges[i - 1]!.end);
    }
    const covered = (sample: number): boolean =>
      ranges.some(({ start, end }) => start <= sample && sample < end);
    for (const { start, end } of segments) {
      for (let sample = start; sample < end; sample += 4_000) {
        expect(covered(sample)).toBe(true);
      }
      expect(covered(end - 1)).toBe(true);
    }
  });

  it('cuts at the longest pause, not in the middle of a sentence', () => {
    const chunks = speechChunks(
      at([0, 4], [4.2, 7], [7.6, 12], [12.1, 16], [16.3, 20]),
      34 * SPEECH_SAMPLE_RATE,
    );

    expect(chunks.map((chunk) => chunk.length)).toEqual([2, 3]);
  });

  it('answers nothing for a silent recording', () => {
    expect(speechChunks([], 5 * SPEECH_SAMPLE_RATE)).toEqual([]);
  });
});

describe('the language of a chunk', () => {
  it('is asked phrase by phrase, a phrase ending at a pause', () => {
    const [chunk] = speechChunks(
      at([0, 1], [1.2, 2.5], [3.5, 3.8], [4.8, 6]),
      7 * SPEECH_SAMPLE_RATE,
    );
    const phrases = phrasesOf(chunk!);
    expect(phrases.map((phrase) => phrase.length)).toEqual([2, 1, 1]);
    expect(phrases.map(tellsLanguage)).toEqual([true, false, true]);
  });

  it.each([
    [['ru', 'ru', 'ru'], [3]],
    [
      ['ru', 'en', 'en', 'ru'],
      [1, 2, 1],
    ],
    [
      ['ru', null, 'en'],
      [2, 1],
    ],
    [[null, 'en', 'pt', 'en'], [4]],
    [[null, null], [2]],
  ])('%j is heard in runs of %j', (languages, runs) => {
    expect(
      byLanguage(languages.map((language) => ({ language }))).map(
        ({ length }) => length,
      ),
    ).toEqual(runs);
  });
});

it("chunkSamples joins a chunk's stretches", () => {
  const pcm = Float32Array.from([0, 1, 2, 3, 4, 5]);

  expect([
    ...chunkSamples(pcm, [
      { start: 1, end: 3 },
      { start: 4, end: 6 },
    ]),
  ]).toEqual([1, 2, 4, 5]);
});

describe('liveSpeech', () => {
  const split = (
    seconds: number,
    ...segments: [number, number][]
  ): { settled: number; from: number; rest: number } => {
    const { settled, settledSamples, rest } = liveSpeech(
      at(...segments),
      seconds * SPEECH_SAMPLE_RATE,
    );
    return {
      settled: Math.round(total(settled.flat()) / SPEECH_SAMPLE_RATE),
      from: settledSamples / SPEECH_SAMPLE_RATE,
      rest: Math.round(total(rest) / SPEECH_SAMPLE_RATE),
    };
  };

  it('leaves speech that goes on open, and silence out of the next hearing', () => {
    expect(split(10)).toEqual({ settled: 0, from: 9.5, rest: 0 });
    expect(split(10, [8, 10])).toEqual({ settled: 0, from: 7.5, rest: 2 });
    expect(split(5, [0, 3], [4, 5])).toEqual({ settled: 0, from: 0, rest: 5 });
  });

  it('settles at a pause once enough was said, and at a long one always', () => {
    expect(split(12, [0, 7], [8, 12])).toMatchObject({ settled: 7, from: 7.5 });
    expect(split(6, [0, 2], [4, 6])).toMatchObject({ settled: 2, from: 3.5 });
    expect(split(6, [0, 4])).toMatchObject({ settled: 4, rest: 0 });
  });

  it('settles speech without a pause before it outgrows a hearing', () => {
    const { settled, from } = split(20, [0, 8], [8.2, 13], [13.1, 20]);
    expect(settled).toBe(8);
    expect(from).toBeCloseTo(8, 1);
  });

  it('cuts a recording that goes on where it cuts the finished one', () => {
    const segments = at(
      [0.5, 3],
      [3.2, 9],
      [9.8, 14],
      [14.1, 22],
      [22.2, 31],
      [33, 34],
      [35, 41],
      [44, 47],
      [47.3, 58],
    );
    const samples = 60 * SPEECH_SAMPLE_RATE;
    const heard: SampleRange[][] = [];
    let from = 0;
    for (let now = 1; now <= 60; now += 1) {
      const until = now * SPEECH_SAMPLE_RATE;
      const { settled, settledSamples } = liveSpeech(
        segments
          .filter(({ start, end }) => end > from && start < until)
          .map(({ start, end }) => ({
            start: Math.max(0, start - from),
            end: Math.min(end, until) - from,
          })),
        until - from,
      );
      heard.push(
        ...settled.map((chunk) =>
          chunk.map(({ start, end }) => ({
            start: start + from,
            end: end + from,
          })),
        ),
      );
      from += settledSamples;
    }

    expect(heard).toEqual(speechChunks(segments, samples));
  });
});
