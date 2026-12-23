import { type SampleRange, SPEECH_SAMPLE_RATE } from '../speech.types';

/** Kept around every stretch of speech, so no word is clipped. */
const EDGE = SPEECH_SAMPLE_RATE / 4;
/** Whisper hears 30 s at a time; a chunk stays inside one hearing. */
const MAX_CHUNK = 28 * SPEECH_SAMPLE_RATE;
/** A chunk is not cut shorter than this for a longer pause. */
const MIN_CHUNK = 8 * SPEECH_SAMPLE_RATE;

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

/**
 * What the model hears: the speech alone, in chunks of at most one Whisper
 * window, cut at the longest pause. Given long pauses Whisper invents text for
 * them ("Продолжение следует...") and can skip the words around them.
 */
export function speechChunks(
  segments: readonly SampleRange[],
  totalSamples: number,
): SampleRange[][] {
  const padded: SampleRange[] = [];
  for (const segment of segments) {
    const previousEnd = padded.at(-1)?.end ?? 0;
    const start = Math.max(previousEnd, segment.start - EDGE);
    const end = Math.min(totalSamples, segment.end + EDGE);
    for (let from = start; from < end; from += MAX_CHUNK) {
      padded.push({ start: from, end: Math.min(end, from + MAX_CHUNK) });
    }
  }
  const chunks: SampleRange[][] = [];
  let current: SampleRange[] = [];
  for (const range of padded) {
    while (
      current.length > 0 &&
      lengthOf(current) + range.end - range.start > MAX_CHUNK
    ) {
      const cut = cutAt(current, range);
      chunks.push(current.slice(0, cut));
      current = current.slice(cut);
    }
    current.push(range);
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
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
