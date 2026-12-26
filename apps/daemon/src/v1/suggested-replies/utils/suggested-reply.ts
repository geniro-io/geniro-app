import type { SuggestedReplyReading } from '../suggested-replies.types';

/** The chance, in percent, from which a guess is shown. */
export const SUGGESTED_REPLY_MIN_CHANCE = 40;

const MAX_CHARS = 80;
const MAX_WORDS = 12;

const ONE_WORD_REPLIES = new Set(
  (
    'yes no go continue ok okay sure proceed push merge status ' +
    'да нет давай продолжай делай ок поехали статус мержи выкатывай'
  ).split(' '),
);

const UNFIT: readonly RegExp[] = [
  /^none\b\.?$/iu,
  /^(нечего|нет) (предложить|подсказать|подсказк)|^(nothing to suggest|no suggestion)/iu,
  /^[([<{].*[)\]>}]$|^[^\s:]+:$/u,
  /["“”„«»]|(^|\s)'[^']+'(\s|$)/u,
  /[*_`/!]|^#+\s|\[[^\]]*\]\(/u,
  /redacted›/u,
  /[^\s@]+@[^\s@]+\.[^\s@]+/u,
];

const AGENT_VOICE =
  /^(i['’]ll|i will|let me(?! know)|i['’]m going to|((я|сейчас|давайте?)\s+)*(сделаю|проверю|исправлю|запущу|добавлю|напишу|посмотрю))(?![\p{L}\p{N}])/iu;

const THANKS = /^(спасибо|благодарю|thanks|thank you|thx)(?![\p{L}\p{N}])/iu;

const PRAISE =
  /^((всё|все|очень|very|so|looks|работа|job|work)\s+)*(отлично|супер|круто|класс|хорошо|молодец|great|perfect|nice|awesome|good|well done)(\s+(работа|job|work))?[\s.,]*$/iu;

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
    /^([^\r\n]+?)\s*\|\s*(\d{1,3})$/u.exec(answer.trim()) ?? [];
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
  const words = plainWords(text);
  const count = text
    .split(/\s+/u)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return (
    count > 0 &&
    count <= MAX_WORDS &&
    [...text].length <= MAX_CHARS &&
    (count > 1 || ONE_WORD_REPLIES.has(words)) &&
    words !== plainWords(lastUserMessage ?? '') &&
    ![...UNFIT, AGENT_VOICE, THANKS, PRAISE].some((rule) => rule.test(text))
  );
}

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
