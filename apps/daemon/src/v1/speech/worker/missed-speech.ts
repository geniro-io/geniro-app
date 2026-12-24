import { type SampleRange, SPEECH_SAMPLE_RATE } from '../speech.types';
import { common, lengthOf } from './speech-chunks';

/** One stretch of a recording as Whisper put it into words. */
export interface HeardStretch extends SampleRange {
  text: string;
}

export interface Heard {
  text: string;
  language: string | null;
  stretches: HeardStretch[];
}

/** Letters a second of speech, for a voice not known yet. */
const USUAL_PACE = 14;
/** Speech missing from the words shows as this much of the voice's own rate, or less. */
const SHARE_OF_PACE = 0.72;
/** So little is no way of speaking. */
const HALF_OF_PACE = 0.5;
/** Shorter speech says little about a rate. */
const TELLING = 1.5 * SPEECH_SAMPLE_RATE;
/** Less speech than this is a word at most. */
const A_WORD = 0.8 * SPEECH_SAMPLE_RATE;
/** How many chunks back the voice's rate is remembered. */
const REMEMBERED = 24;
const PROOFS_OF_SLOW = 3;
/** Nobody says more letters a second: Whisper made the text up. */
const TOO_FAST = 30;
const ENOUGH_LETTERS = 10;
/** How far off a sentence's border Whisper's own times can be. */
export const TIME_ERROR = 0.2 * SPEECH_SAMPLE_RATE;
/** Two hearings of the same words differ by this share of the letters at most. */
const SLIP = 0.15;
/** A cut takes off a word or two, never more. */
const CUT_OFF = 14;

export const lettersIn = (text: string): number =>
  text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

const cyrillicIn = (text: string): number =>
  text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
const latinIn = (text: string): number =>
  text.match(/\p{Script=Latin}/gu)?.length ?? 0;

const rateOf = (text: string, speech: readonly SampleRange[]): number =>
  (lettersIn(text) * SPEECH_SAMPLE_RATE) / Math.max(1, lengthOf(speech));

/** The value a share of the values lie below. */
function quantile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(share * (sorted.length - 1))]!;
}

/**
 * How fast the voice speaks, which says when a chunk's words are too few for
 * its speech. People differ twofold, so a fixed number would miss what a fast
 * one lost, and hear everything of a slow one over again.
 */
export class Pace {
  private rates: number[] = [];
  /** Chunks that had few words and, heard again in parts, no more: a slow voice shows itself so. */
  private proofs = 0;

  add(text: string, speech: readonly SampleRange[]): void {
    if (lengthOf(speech) >= TELLING && lettersIn(text) > 0) {
      this.rates = [...this.rates, rateOf(text, speech)].slice(-REMEMBERED);
    }
  }

  /** Another recording, maybe another voice: this one has to prove slow by itself. */
  newRecording(): void {
    this.proofs = 0;
  }

  /** A chunk with few words was heard again in parts, and brought no more. */
  provenSlow(): void {
    this.proofs += 1;
  }

  /** Whether the words are few for the speech, so it is worth hearing again. */
  isFew(text: string, speech: readonly SampleRange[]): boolean {
    return this.isUnder(SHARE_OF_PACE, text, speech);
  }

  /** Whether the words are so few that some of the speech surely got none. */
  isMissing(text: string, speech: readonly SampleRange[]): boolean {
    return this.isUnder(HALF_OF_PACE, text, speech);
  }

  private isUnder(
    share: number,
    text: string,
    speech: readonly SampleRange[],
  ): boolean {
    if (lengthOf(speech) < TELLING) {
      return false;
    }
    const pace = this.rates.length === 0 ? 0 : quantile(this.rates, 0.75);
    const usual = this.proofs < PROOFS_OF_SLOW ? USUAL_PACE : 0;
    return rateOf(text, speech) < share * Math.max(pace, usual);
  }
}

/** The speech between the stretches that got words. */
export function gapsIn(
  { stretches }: Heard,
  speech: readonly SampleRange[],
): SampleRange[] {
  const gaps: SampleRange[] = [];
  let from = speech[0]?.start ?? 0;
  const end = speech.at(-1)?.end ?? 0;
  for (const stretch of [...stretches, { start: end, end }]) {
    const gap = { start: from, end: stretch.start };
    if (lengthOf(common(speech, [gap])) >= A_WORD) {
      gaps.push(gap);
    }
    from = Math.max(from, stretch.end);
  }
  return gaps;
}

/** Whether a text can have been said in this much speech. */
export const isSayable = (
  text: string,
  speech: readonly SampleRange[],
): boolean => rateOf(text, speech) <= TOO_FAST;

/**
 * Whether the parts of a chunk, each heard alone, hold what the whole left out
 * or translated: a phrase in the other language, and the rest still. Whisper
 * makes things up for scraps of sound ("Thank you."), so more of the same is no
 * proof.
 */
export function holdsMore(parts: string, whole: string): boolean {
  const [kept, other] =
    cyrillicIn(whole) >= latinIn(whole)
      ? [cyrillicIn, latinIn]
      : [latinIn, cyrillicIn];
  const keeps = kept(parts) / Math.max(1, kept(whole));
  return (
    other(parts) - other(whole) >= ENOUGH_LETTERS &&
    (keeps >= 0.7 ||
      (keeps >= 0.3 && lettersIn(parts) >= 0.8 * lettersIn(whole)))
  );
}

const wordsIn = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** How many letters have to change to make one text the other. */
function distance(some: string, other: string): number {
  let row = Array.from({ length: other.length + 1 }, (_, j) => j);
  for (let i = 1; i <= some.length; i += 1) {
    const above = row;
    row = [i];
    for (let j = 1; j <= other.length; j += 1) {
      row.push(
        Math.min(
          above[j - 1]! + (some[i - 1] === other[j - 1] ? 0 : 1),
          above[j]! + 1,
          row[j - 1]! + 1,
        ),
      );
    }
  }
  return row.at(-1)!;
}

/** Whether the parts say again what the whole said once: Whisper leaves out a sentence said twice. */
export function repeatsIt(parts: string, whole: string): boolean {
  const known = new Set(wordsIn(whole));
  const words = wordsIn(parts);
  return (
    lettersIn(parts) - lettersIn(whole) >= ENOUGH_LETTERS &&
    words.filter((word) => known.has(word)).length >= 0.8 * words.length
  );
}

/** Told to write in one language, Whisper makes up words of another. */
const isIn = (language: string | null, text: string): boolean =>
  language === 'ru'
    ? cyrillicIn(text) > latinIn(text)
    : latinIn(text) >= cyrillicIn(text);

/** The letters one text has before or after the other, or none when they are not the same words. */
function lettersMore(fuller: string, text: string): number {
  const [long, short] = [fuller, text].map((one) => wordsIn(one).join(''));
  const more = long!.length - short!.length;
  const differ =
    more <= 0
      ? 0
      : Math.min(
          distance(long!.slice(more), short!),
          distance(long!.slice(0, -more), short!),
        );
  return more > 0 && differ <= SLIP * short!.length ? more : 0;
}

/**
 * The same words as another hearing of the same moment put them, when that one
 * holds a word or a sound more: a part begins and ends in the middle of speech,
 * and what the cut took off is lost to it alone ("включи" for "Отключи").
 */
export function fullerOf(
  text: string,
  part: readonly SampleRange[],
  hearings: readonly Heard[],
): string {
  let best = text;
  for (const { stretches, language } of hearings) {
    for (const stretch of stretches) {
      const isHere =
        stretch.start > part[0]!.start - TIME_ERROR &&
        stretch.end < part.at(-1)!.end + TIME_ERROR;
      if (isHere && isIn(language, stretch.text)) {
        const more = lettersMore(stretch.text, best);
        if (more > 0 && more <= CUT_OFF) {
          best = stretch.text.trim();
        }
      }
    }
  }
  return best;
}

/** The quietest moment between two samples, where a cut harms the least. */
export function quietestIn(
  samples: Float32Array,
  from: number,
  to: number,
): number {
  const window = 0.03 * SPEECH_SAMPLE_RATE;
  let best = from;
  let bestEnergy = Infinity;
  for (let at = from; at + window <= to; at += window / 6) {
    let energy = 0;
    for (let i = at; i < at + window; i += 1) {
      energy += samples[i]! ** 2;
    }
    if (energy < bestEnergy) {
      bestEnergy = energy;
      best = at + window / 2;
    }
  }
  return best;
}
