import type { SuggestedReplyReading } from '../suggested-replies.types';

/** The chance, in percent, from which a guess is shown. */
export const SUGGESTED_REPLY_MIN_CHANCE = 30;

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
  /^([-+•–—>]|\d{1,2}[.)])(\s|$)|~~/u,
  /^(нечего|нет) (предложить|подсказать|подсказк)|^(nothing to suggest|no suggestion)/iu,
  /^[([<{].*[)\]>}]$|^[^\s:]+:$/u,
  /["“”„«»]|(^|\s)'[^']+'(\s|$)/u,
  /[*_`/!]|^#+\s|\[[^\]]*\]\(/u,
  /redacted›/u,
  /[^\s@]+@[^\s@]+\.[^\s@]+/u,
];

const AGENT_VOICE_EN =
  /^((also|now|then|ok|okay|sure|got it)[\s,.]+)*(i['’]ll|i will|let me(?! know)|(i['’]m|i am) going to)(?![\p{L}\p{N}])/iu;

const LEAD_IN_RU = new Set(
  'я сейчас давай давайте хорошо ладно понял понятно ок окей тогда теперь сразу'.split(
    ' ',
  ),
);

/** How the verbs an agent promises work with end in the first person; any prefix may stand before one. */
const PROMISES_RU =
  'проверю смотрю делаю исправлю поправлю добавлю обновлю готовлю ставлю отправлю выполню заполню уточню изменю заменю удалю строю создам начну вернусь пущу пишу чищу найду пройду гоню закрою открою шлю соберу разберу разберусь уберу внесу несу займусь возьму объясню попробую продолжу закончу завершу решу изучу получу сообщу расскажу покажу подниму сниму читаю прочту ложу мержу солью залью выкачу постараюсь ирую изую'.split(
    ' ',
  );

const THANKS = /^(спасибо|благодарю|thanks|thank you|thx)(?![\p{L}\p{N}])/iu;

const PRAISE = new Set(
  (
    'отлично отличная отличный отличное супер круто крутая класс классная хорошо хорошая ' +
    'молодец молодцы умница прекрасно прекрасная замечательно замечательная великолепно идеально здорово ' +
    'great perfect nice awesome good excellent amazing brilliant wonderful fantastic lgtm'
  ).split(' '),
);

/** What may stand beside praise and leave it nothing but praise. */
const BESIDE_PRAISE = new Set(
  (
    'всё все это очень просто ты вы да получилось вышло сделано работа работу результат спасибо ' +
    'very so really looks look that this is it s to me job work well done stuff thanks thank you yes all'
  ).split(' '),
);

function isPraise(words: readonly string[]): boolean {
  return (
    words.some((word) => PRAISE.has(word)) &&
    words.every((word) => PRAISE.has(word) || BESIDE_PRAISE.has(word))
  );
}

/** Whether a message opens with what its speaker is about to do, as an agent's does. */
function promisesWork(text: string, words: readonly string[]): boolean {
  const verb = words.find((word) => !LEAD_IN_RU.has(word)) ?? '';
  return (
    AGENT_VOICE_EN.test(text) ||
    PROMISES_RU.some((promise) => verb.endsWith(promise))
  );
}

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
    !promisesWork(text, words.split(' ')) &&
    !isPraise(words.split(' ')) &&
    ![...UNFIT, THANKS].some((rule) => rule.test(text))
  );
}

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
