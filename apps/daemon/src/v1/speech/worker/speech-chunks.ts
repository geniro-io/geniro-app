import { type SampleRange, SPEECH_SAMPLE_RATE } from '../speech.types';

/** Kept around every stretch of speech, so no word is clipped. */
const EDGE = SPEECH_SAMPLE_RATE / 4;
/** Whisper hears 30 s at a time, and speech that goes on is heard again and again: a chunk stays well inside. */
const MAX_CHUNK = 18 * SPEECH_SAMPLE_RATE;
/** Less than this gives Whisper too little to go on, and its sentences come out in pieces. */
const MIN_CHUNK = 6 * SPEECH_SAMPLE_RATE;
/** A pause this long ends a chunk that holds enough. */
const PAUSE = 0.7 * SPEECH_SAMPLE_RATE;
/** A pause this long ends any chunk: what follows is often another thought. */
const LONG_PAUSE = 1.5 * SPEECH_SAMPLE_RATE;
/** Enough to hear by itself: up to any pause, and up to a clear one. */
const MIN_PHRASE = 3 * SPEECH_SAMPLE_RATE;
const FEW_WORDS = 1.2 * SPEECH_SAMPLE_RATE;

export const lengthOf = (ranges: readonly SampleRange[]): number =>
  ranges.reduce((sum, range) => sum + range.end - range.start, 0);

/** The index to cut before: the longest pause that leaves at least {@link MIN_CHUNK}, else the end. */
function cutAt(ranges: readonly SampleRange[], next: SampleRange): number {
  let best = ranges.length;
  let bestPause = next.start - ranges.at(-1)!.end;
  let kept = 0;
  for (let i = 1; i < ranges.length; i += 1) {
    kept += ranges[i - 1]!.end - ranges[i - 1]!.start;
    const pause = ranges[i]!.start - ranges[i - 1]!.end;
    if (kept >= MIN_CHUNK && pause > bestPause) {
      best = i;
      bestPause = pause;
    }
  }
  return best;
}

function pieces({ start, end }: SampleRange): SampleRange[] {
  const found: SampleRange[] = [];
  for (let from = start; from < end; from += MAX_CHUNK) {
    found.push({ start: from, end: Math.min(end, from + MAX_CHUNK) });
  }
  return found;
}

/** The detector cuts speech that goes on where its own limit falls: a cut without a pause is none. */
function unbroken(segments: readonly SampleRange[]): SampleRange[] {
  const whole: SampleRange[] = [];
  for (const { start, end } of segments) {
    const last = whole.at(-1);
    if (last?.end === start) {
      last.end = end;
    } else {
      whole.push({ start, end });
    }
  }
  return whole;
}

function grouped(segments: readonly SampleRange[]): SampleRange[][] {
  const chunks: SampleRange[][] = [];
  let current: SampleRange[] = [];
  for (const next of unbroken(segments).flatMap(pieces)) {
    const pause = next.start - (current.at(-1)?.end ?? next.start);
    if (
      pause >= LONG_PAUSE ||
      (pause >= PAUSE && lengthOf(current) >= MIN_CHUNK)
    ) {
      chunks.push(current);
      current = [];
    }
    while (
      current.length > 0 &&
      lengthOf(current) + next.end - next.start > MAX_CHUNK
    ) {
      const cut = cutAt(current, next);
      chunks.push(current.slice(0, cut));
      current = current.slice(cut);
    }
    current.push(next);
  }
  return current.length === 0 ? chunks : [...chunks, current];
}

/** Widens every range by {@link EDGE}, into silence only. */
function widened(
  chunks: readonly SampleRange[][],
  totalSamples: number,
): SampleRange[][] {
  let spoken = 0;
  return chunks.map((chunk, at) => {
    let taken = spoken;
    return chunk.map((range, i) => {
      const next = chunk[i + 1] ?? chunks[at + 1]?.[0];
      const start = Math.max(taken, range.start - EDGE);
      const end = Math.min(next?.start ?? totalSamples, range.end + EDGE);
      taken = end;
      spoken = range.end;
      return { start, end };
    });
  });
}

/**
 * What the model hears: the speech alone, in chunks cut at pauses. Given long
 * pauses Whisper invents text for them ("Продолжение следует...") and can skip
 * the words around them.
 */
export function speechChunks(
  segments: readonly SampleRange[],
  totalSamples: number,
): SampleRange[][] {
  return widened(grouped(segments), totalSamples);
}

export interface LiveSpeech {
  /** Chunks that are over: each is heard one last time. */
  settled: SampleRange[][];
  /** Where the next hearing starts. */
  settledSamples: number;
  /** The chunk that may still go on. */
  rest: SampleRange[];
}

/** The same chunks while the recording goes on: every one but the last is over, and the last too once a long pause follows it. */
export function liveSpeech(
  segments: readonly SampleRange[],
  totalSamples: number,
): LiveSpeech {
  const chunks = grouped(segments);
  const over =
    totalSamples - (segments.at(-1)?.end ?? totalSamples) >= LONG_PAUSE
      ? chunks.length
      : Math.max(0, chunks.length - 1);
  const before = chunks[over - 1]?.at(-1)?.end ?? 0;
  const next = chunks[over]?.[0]?.start ?? totalSamples;
  const all = widened(chunks, totalSamples);
  return {
    settled: all.slice(0, over),
    settledSamples: Math.max(before, next - 2 * EDGE),
    rest: all[over] ?? [],
  };
}

/** A chunk parted at its pauses into as few words as can still be heard alone. */
export function phrasesOf(chunk: readonly SampleRange[]): SampleRange[][] {
  const phrases: SampleRange[][] = [];
  for (const range of chunk) {
    const phrase = phrases.at(-1);
    if (
      phrase === undefined ||
      lengthOf(phrase) >=
        (range.start > phrase.at(-1)!.end ? FEW_WORDS : MIN_PHRASE)
    ) {
      phrases.push([range]);
    } else {
      phrase.push(range);
    }
  }
  return phrases;
}

/** What two lists of ranges share. */
export function common(
  some: readonly SampleRange[],
  others: readonly SampleRange[],
): SampleRange[] {
  return some.flatMap((one) =>
    others.flatMap((other) => {
      const start = Math.max(one.start, other.start);
      const end = Math.min(one.end, other.end);
      return start < end ? [{ start, end }] : [];
    }),
  );
}

/** Where in the recording the `sample`-th sample of a chunk is. */
export function placeIn(chunk: readonly SampleRange[], sample: number): number {
  let left = sample;
  for (const { start, end } of chunk) {
    if (left <= end - start) {
      return start + left;
    }
    left -= end - start;
  }
  return chunk.at(-1)!.end;
}

/** One chunk's samples, end to end. */
export function chunkSamples(
  pcm: Float32Array,
  chunk: readonly SampleRange[],
): Float32Array {
  const samples = new Float32Array(lengthOf(chunk));
  let at = 0;
  for (const { start, end } of chunk) {
    samples.set(pcm.subarray(start, end), at);
    at += end - start;
  }
  return samples;
}
