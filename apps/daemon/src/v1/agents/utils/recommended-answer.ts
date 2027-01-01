import type { CardQuestion } from '../adapters/adapter.types';
import type { Permit } from '../chat.types';
import { combinedAnswer } from './card-questions';
import { allowsMerge } from './permission-words';
import {
  comparable,
  isBareAssent,
  isRecommended,
  speaksOfIrreversible,
  speaksOfMerge,
  speaksOfOtherIrreversible,
  withoutRecommendedMark,
} from './users-words';

const SENTENCES = /[^.!?\n]+[.!?]*/g;
/** An option of this many words or fewer leans on its question to say what it does. */
const SHORT_OPTION_WORDS = 4;

export interface RecommendedAnswer {
  /** The card's answer as one submission. */
  answer: string;
  /** What a permission must allow for it. */
  needs: Permit[];
}

/**
 * The answer a card's agent recommends, and what the user must have allowed for
 * it to go out without them; null when the card is theirs to answer: a question
 * without exactly one recommended option, or one whose answer deletes,
 * publishes, sends, pays or otherwise does for good what no permission covers.
 */
export function recommendedAnswer(
  questions: readonly CardQuestion[],
): RecommendedAnswer | null {
  const labels: string[] = [];
  const needs = new Set<Permit>();
  for (const question of questions) {
    const [option, second] = question.options.filter(({ label }) =>
      isRecommended(label),
    );
    if (option === undefined || second !== undefined) {
      return null;
    }
    const label = withoutRecommendedMark(option.label);
    const said = [label, option.description];
    const asked = askedBy(question, said);
    if (speaksOfOtherIrreversible(...said, ...asked)) {
      return null;
    }
    const merges = speaksOfMerge(...said, ...asked);
    if (merges) {
      needs.add('merge');
    }
    if (!merges || !agreesToMerge(label, option.description)) {
      needs.add('recommended');
    }
    labels.push(option.label);
  }
  return labels.length === 0
    ? null
    : { answer: combinedAnswer(labels, questions), needs: [...needs] };
}

/** What the question says its answer is about: what it asks, and all of it when the option names no act itself. */
function askedBy(
  { header, question }: CardQuestion,
  said: readonly (string | null)[],
): (string | null)[] {
  const words = comparable(said.join(' ')).match(/[\p{L}\p{N}]+/gu) ?? [];
  return !speaksOfIrreversible(...said) && words.length <= SHORT_OPTION_WORDS
    ? [header, question]
    : [
        header,
        ...(question.match(SENTENCES) ?? []).filter((sentence) =>
          sentence.endsWith('?'),
        ),
      ];
}

function agreesToMerge(label: string, description: string | null): boolean {
  return (
    allowsMerge(label) ||
    (isBareAssent(label) &&
      (description === null || !speaksOfMerge(description)
        ? isYes(label)
        : allowsMerge(description)))
  );
}

function isYes(label: string): boolean {
  return /^(?:да|ага|yes|yep|ok|okay|ок|окей)(?!\p{L})/u.test(
    comparable(label),
  );
}
