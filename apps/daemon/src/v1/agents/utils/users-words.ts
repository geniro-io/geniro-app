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

const QUOTED_LINE = /^\s*>/;
const FENCE = /^\s*(`{3,}|~{3,})/;

/** The text with its quoted lines and code blocks emptied: both repeat what somebody else wrote. */
export function withoutQuotes(text: string): string {
  let open: string | null = null;
  return text
    .split('\n')
    .map((line) => {
      const fence = FENCE.exec(line)?.[1] ?? null;
      if (open !== null) {
        if (fence?.startsWith(open)) {
          open = null;
        }
        return '>';
      }
      open = fence;
      return fence !== null || QUOTED_LINE.test(line) ? '>' : line;
    })
    .join('\n');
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

const IRREVERSIBLE = new RegExp(
  `(?<!\\p{L})(?:${[
    'merg(?:e|es|ed|ing)(?!\\p{L})',
    'с?мерж',
    'с?мердж',
    'сли(?:ть|ва|я|т|в(?!\\p{L})|л)',
    'сле(?:й|йте)(?!\\p{L})',
    'сол(?:ью|ьем|ьет)',
    'delet',
    'удал',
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
  ].join('|')})`,
  'u',
);

/** Whether a text speaks of an act that cannot be taken back. */
export function speaksOfIrreversible(...texts: (string | null)[]): boolean {
  return texts.some(
    (text) => text !== null && IRREVERSIBLE.test(comparable(text)),
  );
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
