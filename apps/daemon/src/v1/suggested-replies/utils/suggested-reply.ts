import type { SuggestedReplyReading } from '../suggested-replies.types';

/** The chance, in percent, from which a guess is shown. */
export const SUGGESTED_REPLY_MIN_CHANCE = 30;

const MAX_CHARS = 80;
const MAX_WORDS = 12;

/** What the prompt asks for in place of a guess. */
const NO_GUESS = 'NONE';

/** Shapes a message typed by a person does not take: a list item, a label, a quotation, markup, a hidden secret, an address. */
const UNFIT: readonly RegExp[] = [
  /^([-+•–—>]|\d{1,2}[.)])(\s|$)|~~/u,
  /^[([<{].*[)\]>}]$|^[^\s:]+:$/u,
  /["“”„«»]|(^|\s)'[^']+'(\s|$)/u,
  /[*_`/!]|^#+\s|\[[^\]]*\]\(/u,
  /redacted›/u,
  /[^\s@]+@[^\s@]+\.[^\s@]+/u,
];

/**
 * Reads the one line the model was asked for, "message | chance". Anything
 * else, or a message that is not one a person could send as it stands, is no
 * suggestion.
 */
export function readSuggestedReply(
  answer: string,
  lastUserMessage: string | null,
): SuggestedReplyReading {
  const [, message, number] =
    /^([^\p{Zl}\p{Zp}\p{Cc}]+?) *\| *(\d{1,3})$/u.exec(answer.trim()) ?? [];
  const chance = Number(number);
  if (message === undefined || number === undefined || chance > 100) {
    return { status: 'none', reason: 'nothing', chance: null };
  }
  const text = message.trim();
  if (!canBeSent(text, lastUserMessage)) {
    return { status: 'none', reason: 'nothing', chance };
  }
  return chance < SUGGESTED_REPLY_MIN_CHANCE
    ? { status: 'none', reason: 'low_chance', chance }
    : { status: 'ready', text, chance };
}

function canBeSent(text: string, lastUserMessage: string | null): boolean {
  const count = text
    .split(/\s+/u)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return (
    text !== NO_GUESS &&
    count > 0 &&
    count <= MAX_WORDS &&
    [...text].length <= MAX_CHARS &&
    plainWords(text) !== plainWords(lastUserMessage ?? '') &&
    !UNFIT.some((rule) => rule.test(text))
  );
}

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
