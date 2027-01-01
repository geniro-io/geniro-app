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
