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
 * title them now. A change to the rules there must change them here.
 */
const AUTO_CALL_TITLE_MAX_CHARS = 80;
const UNREADABLE_TITLE_CHARACTERS = /[\p{Cc}\p{Bidi_Control}]/gu;

const SETUP_LABELS: ReadonlySet<string> = new Set([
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

const TASK_LABELS: ReadonlySet<string> = new Set([
  'work',
  'task',
  'goal',
  'request',
  'objective',
]);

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
    .map((line) => line.replace(UNREADABLE_TITLE_CHARACTERS, ''))
    .map((line) => ({
      raw: line.trim(),
      text: line.replace(/^\s*(?:#+|[-*>]|\d+[.)])\s+/, '').trim(),
      heading: /^\s*#+\s/.test(line),
    }))
    .filter((line) => line.raw.length > 0);
}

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
 * The title to draw for a call: the one its caller wrote, or, when the stored
 * title is just the message's first line as older calls were given it, the one
 * the daemon would write from the message now.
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
