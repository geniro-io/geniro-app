/** Text as it is compared: one case, one kind of space and quote, `ё` as `е`. */
export function comparable(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const QUOTED_LINE = /^\s*>(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const INDENTED = /^(?: {4}| {0,3}\t)/;
/** A line that starts a block of its own, so it goes on no quote above it. */
const OWN_BLOCK =
  /^\s*(?:#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s|([-*_])(?:\s*\1){2,}\s*$)/;
const CODE_SPAN =
  /(?<![`\\])(`+)(?!`)(?:(?!\n[^\S\n]*\n)[\s\S])*?(?<!`)\1(?!`)/g;

/** The text with its quotes and code emptied, read as Markdown draws them: both repeat what somebody else wrote. */
export function withoutQuotes(text: string): string {
  let fence: string | null = null;
  let above: 'quote' | 'code' | 'blank' | 'words' = 'blank';
  return text
    .split('\n')
    .map((line) => {
      const marks = FENCE.exec(line)?.[1] ?? null;
      if (fence !== null) {
        if (marks?.startsWith(fence)) {
          fence = null;
        }
        return '>';
      }
      if (line.trim() === '') {
        above = above === 'code' ? 'code' : 'blank';
        return line;
      }
      const quoted = QUOTED_LINE.exec(line);
      if (quoted !== null) {
        above = quoted[1]?.trim() === '' ? 'blank' : 'quote';
        return '>';
      }
      if (marks !== null) {
        fence = marks;
        above = 'blank';
        return '>';
      }
      if (above !== 'words' && above !== 'quote' && INDENTED.test(line)) {
        above = 'code';
        return '>';
      }
      if (above === 'quote' && !OWN_BLOCK.test(line)) {
        return '>';
      }
      above = 'words';
      return line;
    })
    .join('\n')
    .replace(CODE_SPAN, '>');
}

const EDGE_MARKS = /^["'.,!?;:\s]+|["'.,!?;:\s]+$/g;
const WORD = /[\p{L}\p{N}_]/u;

/** Where `words` stand whole in `text`, or null. */
export function wordsWithin(
  text: string,
  words: string,
): { from: number; to: number } | null {
  const source = comparable(text);
  const quote = comparable(words).replace(EDGE_MARKS, '');
  if (quote === '') {
    return null;
  }
  for (
    let from = source.indexOf(quote);
    from !== -1;
    from = source.indexOf(quote, from + 1)
  ) {
    const to = from + quote.length;
    const whole =
      !(WORD.test(source[from - 1] ?? '') && WORD.test(quote[0]!)) &&
      !(WORD.test(source[to] ?? '') && WORD.test(quote.at(-1)!));
    if (whole) {
      return { from, to };
    }
  }
  return null;
}

const MERGE = wordsOf([
  'merg(?:e|es|ed|ing)(?!\\p{L})',
  '(?:с|в|за|по|под)?мерд?ж',
  'сли(?:ть|ва|я|т|в(?!\\p{L})|л)',
  'вли(?:ть|ва|т|в(?!\\p{L})|л)',
  '[св]ле(?:й|йте)(?!\\p{L})',
  '[св]оль(?:ю|ем|ет|еш|ют)',
]);

const OTHER_IRREVERSIBLE = wordsOf([
  'delet',
  'eras(?:e|es|ed|ing)(?!\\p{L})',
  'wip(?:e|es|ed|ing)(?!\\p{L})',
  'purg(?:e|es|ed|ing)(?!\\p{L})',
  'drop(?:s|ped|ping)?(?![\\p{L}-])',
  'destroy',
  'truncat',
  'удал(?!ос|ас|ис(?!\\p{L})|ся)',
  'уничтож',
  '(?:о|вы)?чист(?:ить|им|ите?)(?!\\p{L})',
  'стер(?:е|л|т|ет)',
  'стир',
  'сотр(?:и|у|ет|ем)',
  'releas',
  'выпус',
  'выпущ',
  '(?:за)?рели[зж]',
  'deploy',
  '(?:за|пере)?депло',
  'выкат',
  'выкач',
  'prod(?!\\p{L})',
  'production',
  'прод(?:а|е|у|ом|акшн\\p{L}*|акшен\\p{L}*|уктив\\p{L}*)?(?!\\p{L})',
  'publish',
  '(?:о|за)?публик',
  'sen(?:d|ds|ding|t)(?!\\p{L})',
  'отправ',
  'pa(?:y|ys|id|ying|yment|yments)(?!\\p{L})',
  '(?:о|за)?пла(?:т|ч)',
  'forc(?:e|es|ed|ing)(?!\\p{L})',
  '(?:за)?форс',
  'reset',
  'сброс',
  'сбрас',
  'buy(?!\\p{L})',
  'purchas',
  'купи',
  'покуп',
  'on your behalf',
  'in your name',
  'от (?:вашего|твоего) имени',
  '\\$ ?\\d{2}',
]);

function wordsOf(stems: readonly string[]): RegExp {
  return new RegExp(`(?<!\\p{L})(?:${stems.join('|')})`, 'u');
}

function anySays(words: RegExp, texts: readonly (string | null)[]): boolean {
  return texts.some((text) => text !== null && words.test(comparable(text)));
}

export function speaksOfMerge(...texts: (string | null)[]): boolean {
  return anySays(MERGE, texts);
}

/** Whether a text speaks of an act, other than a merge, that cannot be taken back. */
export function speaksOfOtherIrreversible(
  ...texts: (string | null)[]
): boolean {
  return anySays(OTHER_IRREVERSIBLE, texts);
}

/** Whether a text speaks of an act that cannot be taken back. */
export function speaksOfIrreversible(...texts: (string | null)[]): boolean {
  return speaksOfMerge(...texts) || speaksOfOtherIrreversible(...texts);
}

const RECOMMENDED_MARK =
  /\(\s*(?:recommended|рекоменд[^)]*|совет(?:ую[^)]*|уем)?)\s*\)/i;

/** Whether an option's label is marked as the one its agent recommends. */
export function isRecommended(label: string): boolean {
  return RECOMMENDED_MARK.test(label);
}

export function withoutRecommendedMark(label: string): string {
  return label.replace(RECOMMENDED_MARK, ' ').trim();
}

const ASSENT = new Set(
  (
    'yes yep yeah yup ok okay sure agreed agree fine right correct go ahead do it please the take pick recommended first second one no nope ' +
    'да ага угу ок окей хорошо ладно давай давайте согласен согласна подтверждаю конечно верно делай делайте пожалуйста бери возьми рекомендованный рекомендованное первый первое второй второе нет'
  ).split(' '),
);

/** Whether the words only agree, refuse or point, naming nothing that says which question they answer. */
export function isBareAssent(words: string): boolean {
  const tokens = comparable(words).match(/[\p{L}\p{N}+]+/gu) ?? [];
  return tokens.every(
    (token) => ASSENT.has(token) || /^(?:[\p{N}+]+|\p{L})$/u.test(token),
  );
}

/** The words a list's places are named by, English and Russian, first to tenth. */
const ORDINALS = [
  'first|1st|перв\\p{L}*',
  'second|2nd|втор\\p{L}*',
  'third|3rd|трет\\p{L}*',
  'fourth|4th|четверт\\p{L}*',
  'fifth|5th|пят(?!ниц)\\p{L}*',
  'sixth|6th|шест\\p{L}*',
  'seventh|7th|седьм\\p{L}*',
  'eighth|8th|восьм\\p{L}*',
  'ninth|9th|девят\\p{L}*',
  'tenth|10th|десят\\p{L}*',
].map(
  (words) =>
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'u'),
);

/** Whether the words point at this place of a numbered list: by its number, a range over it or an ordinal. */
export function namesNumber(words: string, number: number): boolean {
  const text = comparable(words);
  const ranges = [
    ...text.matchAll(
      /(?<![\p{L}\p{N}])(\d+)\s*[-–—]\s*(\d+)(?![\p{L}\p{N}])/gu,
    ),
  ];
  return (
    (ORDINALS[number - 1]?.test(text) ?? false) ||
    (text.match(/(?<![\p{L}\p{N}])\d+/gu) ?? []).some(
      (digits) => Number(digits) === number,
    ) ||
    ranges.some(
      ([, from, to]) => Number(from) <= number && number <= Number(to),
    )
  );
}
