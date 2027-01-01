import { comparable, speaksOfMerge, wordsWithin } from './users-words';

const SENTENCE = /[^.!?\n]+[.!?]*\s*/g;
const CLAUSE_END = /[,;:()—–]/;
const TOKEN = /[\p{L}\p{N}']+/gu;
const NEGATIONS = new Set(
  "не нет нельзя никто никому никогда запрещаю not don't dont never no nobody cannot can't won't shouldn't".split(
    ' ',
  ),
);
/** "не спрашивая", "не дожидаясь": what is not done meanwhile, never a ban on what follows. */
const GERUND = /(?:я|сь|вши)$/u;
/** The speaker does it themselves: "волью сам", "смержу". */
const OWN_MERGE = /^(?:[св]олью|(?:с|в|за|по|под)?мерд?жу)$/u;
const RECOMMENDATION = /^(?:recommend|рекоменд|(?:по)?совет(?:у|ов))/u;
const NAMES_A_TIME =
  /\d|завтра|недел|(?<!\p{L})(?:дн[яейю]|день|сут)|понедельник|вторник|сред[уыа]|четверг|пятниц|суббот|воскресен|выходн|утр|вечер|ноч|tomorrow|week|(?<!\p{L})days?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|evening|night/u;

/** The whole sentences of `text` the quote stands in, as they were written; null when it is not there. */
export function passageAround(text: string, quote: string): string | null {
  if (wordsWithin(text, quote) === null) {
    return null;
  }
  const sentences = text.match(SENTENCE) ?? [];
  const holds = (from: number, to: number): boolean =>
    wordsWithin(sentences.slice(from, to).join(''), quote) !== null;
  const to = sentences.findIndex((_, index) => holds(0, index + 1)) + 1;
  if (to === 0) {
    return text.trim();
  }
  let from = 0;
  while (from + 1 < to && holds(from + 1, to)) {
    from += 1;
  }
  return sentences.slice(from, to).join('').trim();
}

/** Whether a statement of `passage` says the word without a "not" before it; a question says nothing. */
function states(
  passage: string,
  isWord: (token: string) => boolean,
  isOwnAct: (tokens: readonly string[], at: number) => boolean,
): boolean {
  return (passage.match(SENTENCE) ?? [])
    .filter((sentence) => !sentence.trimEnd().endsWith('?'))
    .flatMap((sentence) => sentence.split(CLAUSE_END))
    .some((clause) => {
      const tokens = comparable(clause).match(TOKEN) ?? [];
      return tokens.some(
        (token, at) =>
          isWord(token) && !isNegated(tokens, at) && !isOwnAct(tokens, at),
      );
    });
}

function isNegated(tokens: readonly string[], at: number): boolean {
  const before = tokens.slice(Math.max(0, at - 3), at);
  return (
    ['без', 'without'].includes(before.at(-1) ?? '') ||
    before.some(
      (token, index) =>
        NEGATIONS.has(token) &&
        !(token === 'не' && GERUND.test(before[index + 1] ?? '')),
    )
  );
}

/** Whether these words let others merge: said, not denied, not asked, and not what the speaker will do. */
export function allowsMerge(passage: string): boolean {
  return states(
    passage,
    (token) => speaksOfMerge(token),
    (tokens, at) =>
      OWN_MERGE.test(tokens[at]!) ||
      tokens
        .slice(Math.max(0, at - 2), at)
        .some((token) => ['i', "i'll"].includes(token)),
  );
}

/** Whether these words let others take the recommended answer. */
export function allowsRecommended(passage: string): boolean {
  return states(
    passage,
    (token) => RECOMMENDATION.test(token),
    () => false,
  );
}

export function namesATime(passage: string): boolean {
  return NAMES_A_TIME.test(comparable(passage));
}
