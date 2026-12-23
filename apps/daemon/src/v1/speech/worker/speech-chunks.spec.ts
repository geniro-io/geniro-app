import { describe, expect, it } from 'vitest';

import { SPEECH_SAMPLE_RATE, type SampleRange } from '../speech.types';
import { chunkSamples, speechChunks } from './speech-chunks';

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

    expect(chunks).toHaveLength(1);
    expect(total(chunks[0]!)).toBeLessThanOrEqual(8 * SPEECH_SAMPLE_RATE);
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
      at([0, 6], [6.6, 12], [14, 20], [20.6, 26], [26.6, 33]),
      34 * SPEECH_SAMPLE_RATE,
    );

    expect(chunks.map((chunk) => chunk.length)).toEqual([2, 3]);
  });

  it('answers nothing for a silent recording', () => {
    expect(speechChunks([], 5 * SPEECH_SAMPLE_RATE)).toEqual([]);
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
