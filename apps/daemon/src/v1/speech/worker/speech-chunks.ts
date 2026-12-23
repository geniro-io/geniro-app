import {
  type SampleRange,
  SPEECH_LANGUAGES,
  SPEECH_SAMPLE_RATE,
} from '../speech.types';

/** Kept around every stretch of speech, so no word is clipped. */
const EDGE = SPEECH_SAMPLE_RATE / 4;
/** Whisper hears 30 s at a time, and speech that goes on is heard again and again: a chunk stays well inside. */
const MAX_CHUNK = 18 * SPEECH_SAMPLE_RATE;
/** Less than this gives Whisper too little to go on. */
const MIN_CHUNK = 6 * SPEECH_SAMPLE_RATE;
/** A pause this long ends a chunk that holds enough. */
const PAUSE = 0.7 * SPEECH_SAMPLE_RATE;
/** A pause this long ends any chunk: what follows is often another thought. */
const LONG_PAUSE = 1.5 * SPEECH_SAMPLE_RATE;

const lengthOf = (ranges: readonly SampleRange[]): number =>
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

function grouped(segments: readonly SampleRange[]): SampleRange[][] {
  const chunks: SampleRange[][] = [];
  let current: SampleRange[] = [];
  for (const next of segments.flatMap(pieces)) {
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

/** The phrases of a chunk, parted by its pauses. */
export function phrasesOf(chunk: readonly SampleRange[]): SampleRange[][] {
  const phrases: SampleRange[][] = [];
  chunk.forEach((range, i) => {
    const before = chunk[i - 1];
    if (before !== undefined && range.start - before.end < PAUSE - 2 * EDGE) {
      phrases.at(-1)!.push(range);
    } else {
      phrases.push([range]);
    }
  });
  return phrases;
}

/** Whether a phrase, its edges included, is long enough to tell a language by. */
export const tellsLanguage = (phrase: readonly SampleRange[]): boolean =>
  lengthOf(phrase) >= 1.2 * SPEECH_SAMPLE_RATE;

/**
 * Groups phrases said one after another in one language. A phrase whose
 * language is not told, or is one dictation does not offer, goes with the one
 * before it.
 */
export function byLanguage<Phrase extends { language: string | null }>(
  phrases: readonly Phrase[],
): Phrase[][] {
  const runs: { phrases: Phrase[]; language: string | null }[] = [];
  for (const phrase of phrases) {
    const { language } = phrase;
    const told = SPEECH_LANGUAGES.some((offered) => offered === language)
      ? language
      : null;
    const last = runs.at(-1);
    if (
      last !== undefined &&
      (told === null || last.language === null || last.language === told)
    ) {
      last.phrases.push(phrase);
      last.language ??= told;
    } else {
      runs.push({ phrases: [phrase], language: told });
    }
  }
  return runs.map((run) => run.phrases);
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
