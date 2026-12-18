/** How long a title written from a message may be. */
const AUTO_CALL_TITLE_MAX_CHARS = 80;

const UNREADABLE_TITLE_CHARACTERS_ALL = /[\p{Cc}\p{Bidi_Control}]/gu;

/** Labels a caller opens a brief with to set the callee up, none of them what the call is about. */
const SETUP_LABELS: ReadonlySet<string> = new Set([
  'language',
  'lang',
  'ticket',
  'tracker',
  'branch',
  'worktree',
  'sha',
  'commit',
  'head',
  'base',
  'baseline',
  'pr',
  'pull request',
  'freshness',
  'depth',
  'planning',
  'ship',
  'stage',
  'slot',
  'env',
  'port',
  'url',
  'path',
  'repo',
  'язык',
  'тикет',
  'номер тикета',
  'ветка',
  'рабочее дерево',
  'коммит',
  'хэш',
  'хеш',
  'база',
  'глубина',
  'планирование',
  'стадия',
  'слот',
  'порт',
  'ссылка',
  'путь',
  'репозиторий',
]);

/** Labels whose value is setup when it is a word or two and the task when it says more. */
const CARRY_LABELS: ReadonlySet<string> = new Set([
  'issue',
  'verification',
  'checks',
  'environment',
  'проблема',
  'проверка',
  'проверки',
  'верификация',
  'окружение',
]);

/** Labels whose value is the task itself. */
const TASK_LABELS: ReadonlySet<string> = new Set([
  'work',
  'task',
  'goal',
  'request',
  'objective',
  'работа',
  'задача',
  'цель',
  'запрос',
  'задание',
]);

const LABELLED = /^([\p{L}][\p{L}\p{N} #-]{0,30}):\s*(.*)$/u;
const FENCE = /^\s*(?:```|~~~)/u;
/** Two letters in a row make a token a word, unless it carries what a number, an id, a path or a link does. */
const LETTERS = /\p{L}{2}/u;
const REFERENCE_MARK = /[\p{N}/\\#@_=~]/u;
const SENTENCE_END = /(?<=[.!?])\s+|(?<=[。！？])/u;
const OPENING = '([';
const CLOSING = ')]';

function labelOf(label: string): string {
  const words = label.toLowerCase().split(/\s+/);
  const two = words.slice(0, 2).join(' ');
  return [SETUP_LABELS, CARRY_LABELS, TASK_LABELS].some((set) => set.has(two))
    ? two
    : (words[0] ?? '');
}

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

/** What one sentence says about the task: its words, with a label's value taken for it, or nothing. */
function taskOf(sentence: string): string {
  const labelled = LABELLED.exec(sentence);
  if (labelled === null) {
    return plain(sentence);
  }
  const label = labelOf(labelled[1]!);
  if (SETUP_LABELS.has(label)) {
    return '';
  }
  if (TASK_LABELS.has(label)) {
    return plain(labelled[2]!);
  }
  if (CARRY_LABELS.has(label)) {
    const value = plain(labelled[2]!);
    return value.split(' ').length >= 3 ? value : '';
  }
  return plain(sentence);
}

/** The first sentence of a message that says what the call does, the setup lines and code blocks skipped; empty when there is none. */
function deriveCallTitle(message: string): string {
  let heading = '';
  for (const line of lines(message)) {
    if (line.code) {
      continue;
    }
    for (const sentence of line.text.split(SENTENCE_END)) {
      const text = taskOf(sentence);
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

/** What a call was titled before setup lines were skipped: the first line with text. */
function firstLineTitle(message: string): string {
  const line = lines(message)[0]?.raw ?? '';
  const chars = [...line];
  return chars.length > AUTO_CALL_TITLE_MAX_CHARS
    ? `${chars
        .slice(0, AUTO_CALL_TITLE_MAX_CHARS - 1)
        .join('')
        .trimEnd()}…`
    : line;
}

/** Whether a brief holds any text a person could read. */
export function briefHasText(message: string): boolean {
  return lines(message).length > 0;
}

/** The title a call goes out with when none was sent; empty when the brief holds only setup lines or code. */
export function callTitleFromMessage(message: string): string {
  return deriveCallTitle(message);
}

/**
 * The title to show for a stored call: the one its caller wrote, or, when the
 * stored title was written from the message — marked `titleFromMessage`, or
 * the message's first line as older calls were given it — the one
 * {@link callTitleFromMessage} writes now. Null when there is none, so the row
 * names the agent.
 */
export function readableCallTitle(
  stored: string | null,
  message: string | null,
  fromMessage = false,
): string | null {
  if (message !== null && fromMessage) {
    return deriveCallTitle(message) || null;
  }
  if (stored === null || stored === '') {
    return null;
  }
  if (message === null || stored !== firstLineTitle(message)) {
    return stored;
  }
  return deriveCallTitle(message) || null;
}

/** The title to show for a `call_started` row, read off its payload; null when it names none. */
export function callStartedTitle(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const text = (key: string): string | null =>
    typeof record[key] === 'string' ? record[key] : null;
  return readableCallTitle(
    text('title'),
    text('message'),
    record.titleFromMessage === true,
  );
}
