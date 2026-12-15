/**
 * A call id in words: `call-10` → `Call 10`. An id not of the broker's shape is
 * returned as it is rather than guessed at.
 */
export function callTitle(callId: string): string {
  const match = /^call-(\d+)$/.exec(callId);
  return match === null ? callId : `Call ${match[1]}`;
}

/**
 * TWIN PARSER: `callTitleFromMessage` in
 * `apps/daemon/src/v1/agents/utils/call-title.ts`, which titles a call that
 * names none from its message. Calls stored before it skipped setup lines carry
 * the message's first line as their title; this reads them as the daemon would
 * title them now. A change to the rules there must change them here, and
 * `call-title-cases.json` in the daemon's `__tests__` pins both to one list.
 */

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

/** Labels whose value names the tracker's ticket ids. */
const TICKET_LABELS: ReadonlySet<string> = new Set([
  'ticket',
  'tracker',
  'issue',
  'тикет',
  'номер тикета',
]);

/** Letters and digits that begin or end a word; `\b` sees only ASCII ones. */
const B = '(?<![\\p{L}\\p{N}_])';
const E = '(?![\\p{L}\\p{N}_])';
/** A preposition that goes with a path or a link it points at. */
const PREP_PATH = `(?:${B}(?:in|under|inside|within|at|from|of|on|из|в|во|на|при|у|от)\\s+)?`;
/** A preposition that goes with a reference that only says where something is. */
const PREP_REF = `(${B}(?:in|at|from|of|within|из|в|во|при|у|от)\\s+)?`;

const PULL_REQUEST = '\uE001';
const TICKET = '\uE002';
const ISSUE = '\uE003';
const MARKERS = /[\uE001-\uE003]/gu;
const ANY_MARKER = '[\uE001-\uE003]';

/** Tokens that look like a ticket id before a colon and are ordinary words. */
const TECHNICAL_PREFIXES: ReadonlySet<string> = new Set([
  'UTF',
  'GPT',
  'HTTP',
  'SHA',
  'MD',
  'ISO',
  'COVID',
  'TLS',
  'SSL',
  'AES',
  'RSA',
  'TCP',
  'UDP',
  'USB',
  'UTC',
  'CVE',
  'RFC',
  'IPV',
  'SSH',
  'DES',
]);

const LABELLED = /^([\p{L}][\p{L}\p{N} #-]{0,30}):\s*(.*)$/u;
const TICKET_ID = /([A-Z][A-Z0-9]{1,9})-\d+/g;
const FENCE = /^\s*(?:```|~~~)/u;

const PATHS = [
  `${PREP_PATH}https?:\\/\\/\\S+`,
  `${PREP_PATH}${B}(?:fix|feat|feature|chore|refactor|hotfix|bugfix)\\/[\\w./-]+`,
  `${PREP_PATH}(?<![\\p{L}\\p{N}_:])(?:~|\\.{1,2})?(?:\\/[\\w.@+-]+)+\\/?`,
  `${PREP_PATH}(?<![\\w])\\.[\\w-]+(?:\\/[\\w.-]+)+`,
  `${PREP_PATH}${B}[\\w-]+(?:\\/[\\w.-]+){2,}`,
  `${PREP_PATH}${B}[\\w-]+\\/[\\w-]+(?:\\.[A-Za-z0-9]+)+${E}`,
].map((source) => new RegExp(source, 'giu'));

const COMMIT = new RegExp(
  `(?:(?:${B}(?:at|on|from|of|в|на|из)\\s+))?${B}(?=[0-9a-f]*\\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}${E}`,
  'gu',
);
const PULL_REQUEST_REF = new RegExp(
  `${PREP_REF}${B}(?:PR|pull request)\\s*#?\\d+${E}`,
  'giu',
);
const TICKET_REF = new RegExp(
  `${PREP_REF}${B}(issue|ticket|тикет|задач[аиуе])\\s*#?\\d+${E}`,
  'giu',
);
const TICKET_WORD_ID = new RegExp(
  `${PREP_REF}${B}(?:issue|ticket|task|card|тикет|задача|карточка)\\s+[A-Z][A-Z0-9]{1,9}-\\d+${E}`,
  'giu',
);
const BARE_NUMBER = new RegExp(`${PREP_REF}#\\d+${E}`, 'giu');
const ID_BEFORE_COLON = new RegExp(
  `${PREP_REF}${B}([A-Z][A-Z0-9]{1,9})-\\d+(?=\\s*[:—–]\\s)`,
  'gu',
);

const DANGLING_END =
  /\s+(?:at|on|of|in|for|to|from|with|by|as|and|or|в|на|из|для|к|по|с|о|об|от|за|при|у|и|или)$/iu;
const LEADING_CONNECTOR = /^(?:and|or|then|и|а|но|или)\s+/iu;

function labelOf(label: string): string {
  const words = label.toLowerCase().split(/\s+/);
  const two = words.slice(0, 2).join(' ');
  return [SETUP_LABELS, CARRY_LABELS, TASK_LABELS, TICKET_LABELS].some((set) =>
    set.has(two),
  )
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
    const clean = source
      .replace(UNREADABLE_TITLE_CHARACTERS_ALL, '')
      .replace(MARKERS, '');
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

/** The ticket prefixes the brief itself names: in a ticket label's value or in a branch or path. */
function namedPrefixes(all: readonly MessageLine[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const line of all) {
    if (line.code) {
      continue;
    }
    const labelled = LABELLED.exec(line.text);
    if (labelled !== null && TICKET_LABELS.has(labelOf(labelled[1]!))) {
      for (const match of line.text.matchAll(TICKET_ID)) {
        names.add(match[1]!);
      }
    }
    for (const token of line.text.split(/\s+/u)) {
      if (!token.includes('/')) {
        continue;
      }
      for (const match of token.matchAll(
        /(?:^|[/_-])([A-Za-z][A-Za-z0-9]{1,9})-\d+/gu,
      )) {
        names.add(match[1]!.toUpperCase());
      }
    }
  }
  return names;
}

function nouns(text: string): Record<string, string> {
  return /\p{Script=Cyrillic}/u.test(text)
    ? { [PULL_REQUEST]: 'PR', [TICKET]: 'тикет', [ISSUE]: 'issue' }
    : {
        [PULL_REQUEST]: 'a pull request',
        [TICKET]: 'a ticket',
        [ISSUE]: 'an issue',
      };
}

/**
 * A sentence with its references taken out: links, paths, commit hashes, and
 * the pull requests and tickets the brief points at, which read as their plain
 * noun where they are the object and are dropped where they are not. Empty
 * when too little of it is words.
 */
function plain(sentence: string, named: ReadonlySet<string>): string {
  let text = sentence.replace(MARKERS, '');
  const point = (marker: string) => (_match: string, preposition?: string) =>
    preposition === undefined || preposition === '' ? marker : '';
  text = text
    .replace(
      ID_BEFORE_COLON,
      (match, preposition: string | undefined, prefix: string) =>
        TECHNICAL_PREFIXES.has(prefix) ? match : preposition ? '' : TICKET,
    )
    .replace(PULL_REQUEST_REF, point(PULL_REQUEST))
    .replace(
      TICKET_REF,
      (_match, preposition: string | undefined, word: string) =>
        preposition ? '' : /^issue$/iu.test(word) ? ISSUE : TICKET,
    )
    .replace(TICKET_WORD_ID, point(TICKET));
  if (named.size > 0) {
    const ids = new RegExp(
      `${PREP_REF}${B}(?:${[...named].join('|')})-\\d+${E}`,
      'gu',
    );
    text = text.replace(ids, point(TICKET));
  }
  text = text.replace(BARE_NUMBER, point(TICKET)).replace(COMMIT, ' ');
  for (const pattern of PATHS) {
    text = text.replace(pattern, ' ');
  }
  text = text
    .replace(
      new RegExp(`(${ANY_MARKER})(?:\\s*(?:,|and|&|or|и|или)\\s*\\1)+`, 'giu'),
      '$1',
    )
    .replace(/(?<![\p{L}])(and|or|и|или)\s+\1(?![\p{L}])/giu, '$1');
  if ((text.replace(MARKERS, '').match(/\p{L}/gu) ?? []).length < 3) {
    return '';
  }
  const words = nouns(text);
  text = text.replace(MARKERS, (marker, offset: number, whole: string) =>
    marker === PULL_REQUEST ||
    /^\s*[.!?]*\s*$|^\s*,|^\s+(?:and|or|и|или)(?:\s|$)/iu.test(
      whole.slice(offset + 1),
    )
      ? (words[marker] ?? '')
      : '',
  );
  for (let pass = 0; pass < 3; pass += 1) {
    text = text
      .replace(/\(\s*\)/gu, ' ')
      .replace(/\s+/gu, ' ')
      .replace(/\s+([,.;:!?])/gu, '$1')
      .replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/gu, '')
      .replace(/[.!?]+$/u, '')
      .replace(DANGLING_END, '')
      .replace(LEADING_CONNECTOR, '')
      .trim();
  }
  return text === '' ? '' : `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

function cut(text: string): string {
  const chars = [...text];
  if (chars.length <= AUTO_CALL_TITLE_MAX_CHARS) {
    return text;
  }
  const head = chars.slice(0, AUTO_CALL_TITLE_MAX_CHARS - 1).join('');
  const space = head.lastIndexOf(' ');
  return `${(space >= AUTO_CALL_TITLE_MAX_CHARS / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}

/** What one sentence says about the task: its words, with a label's value taken for it, or nothing. */
function taskOf(sentence: string, named: ReadonlySet<string>): string {
  const labelled = LABELLED.exec(sentence);
  if (labelled === null) {
    return plain(sentence, named);
  }
  const label = labelOf(labelled[1]!);
  if (SETUP_LABELS.has(label)) {
    return '';
  }
  if (TASK_LABELS.has(label)) {
    return plain(labelled[2]!, named);
  }
  if (CARRY_LABELS.has(label)) {
    const value = plain(labelled[2]!, named);
    return value.split(' ').length >= 3 ? value : '';
  }
  return plain(sentence, named);
}

/** The first sentence of a message that says what the call does, with the setup lines and references left out; empty when there is none. */
function deriveCallTitle(message: string): string {
  const all = lines(message);
  const named = namedPrefixes(all);
  let heading = '';
  for (const line of all) {
    if (line.code) {
      continue;
    }
    for (const sentence of line.text.split(/(?<=[.!?])\s+/u)) {
      const text = taskOf(sentence, named);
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

/**
 * The title to show for a stored call: the one its caller wrote, or, when the
 * stored title is just the message's first line as older calls were given it,
 * the one {@link callTitleFromMessage} writes now. Null when there is none, so
 * the row names the agent.
 */
export function readableCallTitle(
  stored: string | null,
  message: string | null,
): string | null {
  if (stored === null || stored === '') {
    return null;
  }
  if (message === null || stored !== firstLineTitle(message)) {
    return stored;
  }
  return deriveCallTitle(message) || null;
}
