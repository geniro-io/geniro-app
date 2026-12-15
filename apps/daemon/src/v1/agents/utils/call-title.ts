/**
 * TWIN PARSER: `readableCallTitle` in
 * `apps/ui/src/renderer/chats/call-title.ts`, which reads the title of a call
 * stored before setup lines were skipped. A change to the rules here must
 * change them there.
 */

/** How long a title written from a message may be. */
export const AUTO_CALL_TITLE_MAX_CHARS = 80;

export const UNREADABLE_TITLE_CHARACTERS_ALL = /[\p{Cc}\p{Bidi_Control}]/gu;

/** Labels a caller opens a brief with to set the callee up, none of them what the call is about. */
const SETUP_LABELS = new Set([
  'language',
  'lang',
  'ticket',
  'issue',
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
  'environment',
  'port',
  'url',
  'path',
  'repo',
  'checks',
  'verification',
]);

/** Labels whose value is the task itself. */
const TASK_LABELS = new Set(['work', 'task', 'goal', 'request', 'objective']);

const LABELLED = /^([A-Za-z][A-Za-z0-9 #-]{0,30}):\s*(.*)$/;
const REFERENCES = [
  /https?:\/\/\S+/g,
  /\b(?:PR|pull request|issue|ticket)\s*#?\d+\b/gi,
  /#\d+\b/g,
  /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g,
  /\b(?:(?:at|on|from|of)\s+)?(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g,
  /(?:\b(?:in|under|inside|at|from|of|on)\s+)?(?<![\w:])(?:~|\.{1,2})?(?:\/[\w.@+-]+)+\/?/g,
  /(?:\b(?:in|under|inside|at|from|of|on)\s+)?\b[\w-]+(?:\/[\w.-]+){2,}\b/g,
  /(?:\b(?:in|under|inside|at|from|of|on)\s+)?\b[\w-]+\/[\w-]*[-_.\d][\w.-]*\b/g,
];

function labelOf(label: string): string {
  const words = label.toLowerCase().split(/\s+/);
  const two = words.slice(0, 2).join(' ');
  return SETUP_LABELS.has(two) ? two : (words[0] ?? '');
}

function plain(text: string): string {
  let result = text;
  for (const pattern of REFERENCES) {
    result = result.replace(pattern, ' ');
  }
  result = result
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/g, '')
    .replace(/\s+(?:at|on|of|in|for|to|from|with|by|as)$/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  return result === '' ? '' : `${result[0]!.toUpperCase()}${result.slice(1)}`;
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

interface MessageLine {
  raw: string;
  text: string;
  heading: boolean;
}

function lines(message: string): MessageLine[] {
  return message
    .split(/\r?\n/)
    .map((line) => line.replace(UNREADABLE_TITLE_CHARACTERS_ALL, ''))
    .map((line) => ({
      raw: line.trim(),
      text: line.replace(/^\s*(?:#+|[-*>]|\d+[.)])\s+/, '').trim(),
      heading: /^\s*#+\s/.test(line),
    }))
    .filter((line) => line.raw.length > 0);
}

/** The first sentence of a message that says what the call does, with the setup lines and references left out; empty when there is none. */
function deriveCallTitle(message: string): string {
  let heading = '';
  for (const line of lines(message)) {
    for (const sentence of line.text.split(/(?<=[.!?])\s+/)) {
      const labelled = LABELLED.exec(sentence);
      const label = labelled === null ? null : labelOf(labelled[1]!);
      if (label !== null && SETUP_LABELS.has(label)) {
        continue;
      }
      const text = plain(
        label !== null && TASK_LABELS.has(label) ? labelled![2]! : sentence,
      );
      if ((text.match(/\p{L}/gu) ?? []).length < 3) {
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

/** The title a call goes out with when none was sent. */
export function callTitleFromMessage(message: string): string {
  return deriveCallTitle(message) || firstLineTitle(message);
}

/**
 * The title to show for a stored call: the one its caller wrote, or, when the
 * stored title is just the message's first line as older calls were given it,
 * the one {@link callTitleFromMessage} writes now.
 */
export function readableCallTitle(
  stored: string | null,
  message: string | null,
): string | null {
  if (
    stored === null ||
    message === null ||
    stored !== firstLineTitle(message)
  ) {
    return stored;
  }
  return deriveCallTitle(message) || stored;
}
