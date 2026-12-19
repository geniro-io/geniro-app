/** Emphasis markers only count at word edges, so `src/**\/*.ts` and `__init__` survive. */
const OPEN_EDGE = String.raw`(^|[\s(\[{"'«—])`;
// Punctuation closes emphasis only when the sentence goes on after it — the
// `.` in `__init__.py` is a file extension, not the end of a phrase.
const CLOSE_EDGE = String.raw`(?=$|[\s)\]}"'»—…]|[.,;:!?](?:[\s)\]}"'»—…]|$))`;
const PAIRED_EMPHASIS = [
  new RegExp(
    String.raw`${OPEN_EDGE}(\*\*|__)(?=\S)(.+?)(?<=\S)\2${CLOSE_EDGE}`,
    'g',
  ),
  new RegExp(
    String.raw`${OPEN_EDGE}(\*|_)(?=\S)([^*_\n]+?)(?<=\S)\2${CLOSE_EDGE}`,
    'g',
  ),
];

/** Unwrap one emphasis match — except `__x__` around a bare identifier, a dunder name. */
function unwrap(
  match: string,
  edge: string,
  marker: string,
  content: string,
): string {
  return marker === '__' && /^\w+$/.test(content) ? match : edge + content;
}

const CODE_SPAN = '`[^`\\n]+`';
const LINK_DESTINATION = String.raw`(?:<[^>\n]*>|[^()\n]*(?:\([^()\n]*\)[^()\n]*)*)`;
// A code span is matched first, so a link inside one stays as written and a label may hold one.
const LINK = new RegExp(
  `(${CODE_SPAN})|!?\\[((?:${CODE_SPAN}|[^\\]\\n\`])*)\\]\\((${LINK_DESTINATION})\\)`,
  'g',
);
const BARE_ADDRESS = /<((?:https?|mailto):[^>\s]+)>/g;
const CUT_LINK = /!?\[([^\]\n]*)\]\([^)\n]*$/;

function destinationName(destination: string): string {
  const address =
    /^<([^>]*)>/.exec(destination)?.[1] ??
    destination.trim().split(/\s+/)[0] ??
    '';
  if (/^[a-z][a-z\d+.-]*:/i.test(address)) {
    return address;
  }
  const last = address.split('/').filter(Boolean).at(-1) ?? address;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function unwrapLinks(line: string): string {
  return line.replace(
    LINK,
    (match, code: string | undefined, label: string, destination: string) =>
      code !== undefined
        ? match
        : label === ''
          ? destinationName(destination)
          : label,
  );
}

/**
 * A line cut into text and code spans: a run of backticks opens a span that
 * the next run of the same length closes, and a run nothing closes is text.
 */
function codeSpans(line: string): { code: boolean; text: string }[] {
  const parts: { code: boolean; text: string }[] = [];
  const runs = [...line.matchAll(/`+/g)];
  let from = 0;
  for (let at = 0; at < runs.length; at += 1) {
    const opening = runs[at]!;
    const closing = runs.findIndex(
      (run, index) => index > at && run[0].length === opening[0].length,
    );
    if (closing === -1) {
      continue;
    }
    const start = opening.index;
    const end = runs[closing]!.index;
    const inner = line.slice(start + opening[0].length, end);
    parts.push({ code: false, text: line.slice(from, start) });
    parts.push({
      code: true,
      text: /^ .*[^ ].* $/.test(inner) ? inner.slice(1, -1) : inner,
    });
    from = end + opening[0].length;
    at = closing;
  }
  parts.push({ code: false, text: line.slice(from) });
  return parts;
}

/** One line's markers removed, with inline code left exactly as written. */
function plainLine(line: string): string {
  return codeSpans(
    unwrapLinks(
      line.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s{0,3}>\s?/, ''),
    ),
  )
    .map(({ code, text }) =>
      code
        ? text
        : PAIRED_EMPHASIS.reduce(
            (plain, pattern) => plain.replace(pattern, unwrap),
            text.replace(BARE_ADDRESS, '$1'),
          ),
    )
    .join('');
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * The marker of a line that opens a fence, or closes the `open` one; null for
 * any other line. As in CommonMark: indented at most three spaces, a backtick
 * fence's info string holds no backtick, and a closing fence is at least as
 * long as its opening one with nothing after it.
 */
function fenceMarker(line: string, open: string | null): string | null {
  const [, marker = '', rest = ''] = FENCE.exec(line) ?? [];
  if (marker === '') {
    return null;
  }
  if (open === null) {
    return marker[0] === '`' && rest.includes('`') ? null : marker;
  }
  return marker[0] === open[0] &&
    marker.length >= open.length &&
    rest.trim() === ''
    ? marker
    : null;
}

/**
 * Agent-written markdown as plain text — its MARKERS removed, its words and
 * line breaks kept. For single-line and clamped places where a markdown
 * renderer does not belong (a call's brief, its latest words), where
 * `**DO NOT PARK A QUESTION.**` otherwise reaches the screen with its
 * asterisks. Emphasis is only removed where it is PAIRED at word edges, and
 * never inside a code span, so paths, globs and identifiers survive intact.
 * A code fence's own lines go, opening and closing; the lines it holds stay
 * exactly as written.
 */
export function plainMarkdownText(markdown: string): string {
  let open: string | null = null;
  const lines: string[] = [];
  for (const line of markdown.split('\n')) {
    const marker = fenceMarker(line, open);
    if (marker !== null) {
      open = open === null ? marker : null;
    } else {
      lines.push(open === null ? plainLine(line) : line);
    }
  }
  return lines.join('\n');
}

/**
 * Agent-written markdown as ONE line of plain text — the sidebar's preview.
 *
 * The row printed the message raw and let CSS collapse it, so a reply opening
 * with a bolded heading and a bullet list read `**Google Docs read:** -
 * **Read:** Sag…`, and one showing a picture read `![the app i…`. Markers go,
 * list bullets go, code fences go, and the lines are joined with a space.
 */
export function plainPreview(markdown: string): string {
  return plainMarkdownText(markdown.replace(CUT_LINK, '$1'))
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
    .filter((line) => line.length > 0 && !/^(?:[-*_]\s*){3,}$/.test(line))
    .join(' ');
}

/** A brief split for a heading: its first line, and whatever follows it. */
export interface BriefParts {
  /** The first non-blank line — what the heading states. */
  title: string;
  /** The lines after it, blank ends trimmed; empty when the brief is one line. */
  rest: string[];
}

export function briefParts(markdown: string): BriefParts {
  const lines = plainMarkdownText(markdown)
    .split('\n')
    .map((line) => line.trim());
  const first = lines.findIndex((line) => line.length > 0);
  if (first === -1) {
    return { title: '', rest: [] };
  }
  const rest = lines.slice(first + 1);
  while (rest.length > 0 && rest[0] === '') {
    rest.shift();
  }
  while (rest.length > 0 && rest.at(-1) === '') {
    rest.pop();
  }
  return { title: lines[first]!, rest };
}

/**
 * The line as a web link when it is NOTHING but one — a ticket URL a caller
 * pasted on its own line, which wrapped across three lines of a 280px panel.
 */
export function bareUrl(line: string): URL | null {
  if (!/^https?:\/\/\S+$/.test(line)) {
    return null;
  }
  try {
    return new URL(line);
  } catch {
    return null;
  }
}
