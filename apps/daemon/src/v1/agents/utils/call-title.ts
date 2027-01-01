/** How long a title written from a message may be. */
const AUTO_CALL_TITLE_MAX_CHARS = 80;

const UNREADABLE_TITLE_CHARACTERS_ALL = /[\p{Cc}\p{Bidi_Control}]/gu;

const FENCE = /^\s*(?:```|~~~)/u;
/** Two letters in a row make a token a word, unless it carries what a number, an id, a path or a link does. */
const LETTERS = /\p{L}{2}/u;
const REFERENCE_MARK = /[\p{N}/\\#@_=~]/u;
const SENTENCE_END = /(?<=[.!?])\s+|(?<=[。！？])/u;
const OPENING = '([';
const CLOSING = ')]';

interface MessageLine {
  /** The line as it stands, unreadable characters taken out. */
  raw: string;
  /** The line without its markdown: heading and list markers, bold and code marks. */
  text: string;
  heading: boolean;
  /** The line is inside, or is the fence of, a code block. */
  code: boolean;
}

function lines(message: string): MessageLine[] {
  let fenced = false;
  const found: MessageLine[] = [];
  for (const source of message.split(/\r?\n/)) {
    const clean = source.replace(UNREADABLE_TITLE_CHARACTERS_ALL, '');
    const fence = FENCE.test(clean);
    const code = fenced || fence;
    if (fence) {
      fenced = !fenced;
    }
    const raw = clean.trim();
    if (raw.length === 0) {
      continue;
    }
    found.push({
      raw,
      text: clean
        .replace(/^\s*(?:#+|[-*>]|\d+[.)])\s+/u, '')
        .replace(/(\*\*|__)(.+?)\1/gu, '$2')
        .replace(/`/gu, '')
        .trim(),
      heading: /^\s*#+\s/u.test(clean),
      code,
    });
  }
  return found;
}

/** A sentence as a title reads it: its words as written, references included, without the stop that ends it. Empty when no word in it is made of letters alone. */
function plain(sentence: string): string {
  const text = sentence
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[\s.!?;:,。！？]+$/u, '');
  if (
    !text
      .split(' ')
      .some((token) => LETTERS.test(token) && !REFERENCE_MARK.test(token))
  ) {
    return '';
  }
  return `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

/** Where the first bracket the text leaves open opens, or -1 when it closes every one. */
function firstOpenBracket(text: string): number {
  const open: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (OPENING.includes(text[index]!)) {
      open.push(index);
    } else if (CLOSING.includes(text[index]!)) {
      open.pop();
    }
  }
  return open[0] ?? -1;
}

/**
 * A title cut to its length at a space, never inside a word, a number, a
 * branch or a path; a cut that would fall inside brackets ends before them
 * instead, so no bracket is left open.
 */
function cut(text: string): string {
  const chars = [...text];
  if (chars.length <= AUTO_CALL_TITLE_MAX_CHARS) {
    return text;
  }
  const head = chars.slice(0, AUTO_CALL_TITLE_MAX_CHARS).join('');
  const space = head.lastIndexOf(' ');
  let kept =
    space > 0
      ? head.slice(0, space)
      : chars.slice(0, AUTO_CALL_TITLE_MAX_CHARS - 1).join('');
  const bracket = firstOpenBracket(kept);
  if (bracket > 0 && plain(kept.slice(0, bracket)) !== '') {
    kept = kept.slice(0, bracket);
  }
  const end = kept.replace(/[\s,;:—–-]+$/u, '');
  return /\p{N}$/u.test(end) && [...end].length + 2 <= AUTO_CALL_TITLE_MAX_CHARS
    ? `${end} …`
    : `${end}…`;
}

/** The title a call goes out with when its caller sent none: the first sentence of its message with a plain word in it, code blocks skipped; empty when there is none. A heading of a few words gives way to what stands under it. */
export function callTitleFromMessage(message: string): string {
  let heading = '';
  for (const line of lines(message)) {
    if (line.code) {
      continue;
    }
    for (const sentence of line.text.split(SENTENCE_END)) {
      const text = plain(sentence);
      if (text === '') {
        continue;
      }
      if (line.heading && text.split(' ').length <= 3) {
        heading ||= cut(text);
        continue;
      }
      return cut(text);
    }
  }
  return heading;
}

/** Whether a brief holds any text a person could read. */
export function briefHasText(message: string): boolean {
  return lines(message).length > 0;
}

/** What an older call was titled when its caller sent no title: the first line with text, as it stands. */
function firstLineTitle(message: string): string {
  const chars = [...(lines(message)[0]?.raw ?? '')];
  return chars.length > AUTO_CALL_TITLE_MAX_CHARS
    ? `${chars
        .slice(0, AUTO_CALL_TITLE_MAX_CHARS - 1)
        .join('')
        .trimEnd()}…`
    : chars.join('');
}

/**
 * The title to show for a `call_started` row, read off its payload: the one
 * it was stored with, or, when that is only its message's first line, the one
 * {@link callTitleFromMessage} writes now. Null when it has none.
 */
export function callStartedTitle(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const { title, message } = payload as Record<string, unknown>;
  if (typeof title !== 'string' || title === '') {
    return null;
  }
  return typeof message === 'string' && title === firstLineTitle(message)
    ? callTitleFromMessage(message) || null
    : title;
}
