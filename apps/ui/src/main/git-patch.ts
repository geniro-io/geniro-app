import { StringDecoder } from 'node:string_decoder';

import {
  endTextHash,
  feedTextHash,
  TEXT_HASH_START,
} from '../shared/text-hash';

/**
 * How many lines of ONE file's diff are carried. A reader draws a DOM node per
 * line, and an untracked file's body is the whole file, so without the cap one
 * press is an unbounded element count.
 */
const MAX_DIFF_LINES = 2_000;

function cutNotice(lines: number): string {
  return `… ${lines - MAX_DIFF_LINES} more lines — open the file to read the rest.`;
}

/** One body, cut to {@link MAX_DIFF_LINES} and saying so where it was cut. */
export function boundedDiff(diff: string | null): string | null {
  if (diff === null) {
    return null;
  }
  const lines = diff.split('\n');
  if (lines.length <= MAX_DIFF_LINES) {
    return diff;
  }
  return [...lines.slice(0, MAX_DIFF_LINES), '', cutNotice(lines.length)].join(
    '\n',
  );
}

/**
 * What `git diff -z --raw` lists for one changed file: its status letter, where it is now and,
 * for a rename or a copy, where it came from. `-z` leaves the paths unquoted, so a tab, a
 * quote or a newline in a name is one more character of it.
 */
export interface ChangeEntry {
  letter: string;
  path: string;
  oldPath: string | null;
}

/**
 * The entries of `git diff -z --raw` (`:<modes> <shas> <status>\0<path>\0`) or
 * `-z --name-status` (`<status>\0<path>\0`); a rename or a copy carries two paths, the
 * source first.
 */
export function parseChangeList(list: string): ChangeEntry[] {
  const fields = list.split('\0');
  const entries: ChangeEntry[] = [];
  for (let at = 0; at < fields.length;) {
    const head = fields[at++]!;
    if (head === '') {
      continue;
    }
    const letter = head.slice(head.lastIndexOf(' ') + 1);
    const moved = letter.startsWith('R') || letter.startsWith('C');
    const oldPath = moved ? (fields[at++] ?? '') : null;
    const path = fields[at++] ?? '';
    if (path !== '') {
      entries.push({ letter, path, oldPath });
    }
  }
  return entries;
}

const NAMED_ESCAPES = 'abtnvfr';

/** One character as git escapes it inside a quoted name, or null when it prints as it is. */
function escapedName(char: string): string | null {
  if (char === '"' || char === '\\') {
    return `\\${char}`;
  }
  const code = char.charCodeAt(0);
  if (code >= 7 && code <= 13) {
    return `\\${NAMED_ESCAPES[code - 7]}`;
  }
  if (code < 0x20 || code === 0x7f) {
    return `\\${code.toString(8).padStart(3, '0')}`;
  }
  return null;
}

/**
 * A path as git prints it in a patch header with `core.quotePath` off: between double quotes,
 * with a backslash escape for each quote, backslash and control character, when it holds one.
 */
function quotedName(name: string): string {
  let escaped = '';
  let quote = false;
  for (const char of name) {
    const escape = escapedName(char);
    escaped += escape ?? char;
    quote ||= escape !== null;
  }
  return quote ? `"${escaped}"` : escaped;
}

/** The header line git prints before an entry's diff, built from its real paths. */
function patchHeaderOf(entry: ChangeEntry): string {
  return `diff --git ${quotedName(`a/${entry.oldPath ?? entry.path}`)} ${quotedName(`b/${entry.path}`)}`;
}

/**
 * Split one unified diff into its per-file bodies, keyed by each body's own header line.
 *
 * The whole diff is taken in ONE call and cut up here rather than asked for a
 * file at a time: a branch's worth of work is hundreds of files, and that many
 * subprocesses is the difference between a view that opens and one that hangs.
 *
 * A body starts at a line that begins `diff --git ` and nowhere else: every line of a
 * hunk starts with a space, `+`, `-` or a backslash. The path is NOT read back from that
 * line, since a quoted name and an unquoted one holding a space cannot be told apart
 * there; the entry's own header is built instead ({@link patchHeaderOf}) and looked up.
 */
function splitPatch(patch: string): Map<string, string> {
  const bodies = new Map<string, string>();
  const marker = '\ndiff --git ';
  const text = `\n${patch}`;
  let start = text.indexOf(marker);
  while (start !== -1) {
    const next = text.indexOf(marker, start + 1);
    const body = text
      .slice(start + 1, next === -1 ? undefined : next)
      .replace(/\n$/, '');
    const eol = body.indexOf('\n');
    bodies.set(eol === -1 ? body : body.slice(0, eol), body);
    start = next;
  }
  return bodies;
}

/**
 * How many lines one file's diff adds and removes.
 *
 * Counted from the BODY rather than asked of `git diff --numstat`, and that is a
 * choice with two reasons rather than a shortcut. The body is already in hand
 * for every file — `parseRawDiff` pairs it with its entry — so this
 * costs no fourth subprocess. And numstat renders a RENAME as
 * `old.txt => new.txt` (or the `dir/{a => b}.txt` brace form), which would have
 * to be parsed back into the single path `--name-status` reports before the two
 * lists could be joined at all; counting sidesteps a match that has a wrong
 * answer available.
 *
 * It must be given the RAW body, never {@link boundedDiff}'s: that one truncates
 * at {@link MAX_DIFF_LINES}, so a capped file would report the count of the part
 * that survived and quietly under-state a large change — the figure a reader
 * most wants to be true.
 *
 * A missing body answers null, which is "not measured" rather than zero. So does a BINARY
 * one: git writes `Binary files a/x and b/x differ` (or a `GIT binary patch`) and no hunk,
 * and counting that as `+0 −0` would be a confident figure about a file that certainly
 * changed. A body with no hunk and no such line is a change of mode, a rename or an empty
 * file, which adds and removes no lines, so it counts as zero.
 *
 * Only the lines AFTER the first hunk header are content. The lines before it are the file
 * header (`---`, `+++`, mode and rename lines), and a prefix test over the whole body would
 * drop a removed `-- comment` (it reads `--- comment`) and an added `++n`.
 */
export function countDiffLines(diff: string | null): {
  added: number | null;
  removed: number | null;
} {
  if (diff === null || /^(Binary files |GIT binary patch$)/m.test(diff)) {
    return { added: null, removed: null };
  }
  const firstHunk = diff.search(/^@@/m);
  if (firstHunk === -1) {
    return { added: 0, removed: 0 };
  }
  let added = 0;
  let removed = 0;
  for (const line of diff.slice(firstHunk).split('\n')) {
    if (line.startsWith('+')) {
      added += 1;
    } else if (line.startsWith('-')) {
      removed += 1;
    }
  }
  return { added, removed };
}

type FileBody = ChangeEntry & { body: string | null };

/**
 * `-z --raw -p` prints one record per file, a second NUL, then the patch (its lines still end
 * in newlines and its headers still quote a name that needs it). Each entry takes the body
 * whose header is its own; one with none, or whose header differs from the one built for it,
 * has no body, which reads as "not measured" and never as another file's lines.
 */
export function parseRawDiff(output: string): FileBody[] {
  const boundary = output.indexOf('\0\0');
  const bodies = splitPatch(boundary === -1 ? '' : output.slice(boundary + 2));
  const list = boundary === -1 ? output : output.slice(0, boundary);
  return parseChangeList(list).map((entry) => ({
    ...entry,
    body: bodies.get(patchHeaderOf(entry)) ?? null,
  }));
}

/** What the list says of one file's diff, whose text is asked for only when it is drawn. */
export interface DiffFigures {
  added: number | null;
  removed: number | null;
  /** The {@link boundedDiff} text's hash. */
  hash: string;
  lines: number;
}

class FileFigures {
  private hash = TEXT_HASH_START;
  private lines = 0;
  private added = 0;
  private removed = 0;
  private hunks = false;
  private binary = false;

  line(text: string): void {
    this.lines += 1;
    if (this.lines <= MAX_DIFF_LINES) {
      this.hash = feedTextHash(
        this.lines === 1 ? this.hash : feedTextHash(this.hash, '\n'),
        text,
      );
    }
    if (this.hunks) {
      if (text.startsWith('+')) {
        this.added += 1;
      } else if (text.startsWith('-')) {
        this.removed += 1;
      }
    } else if (text.startsWith('@@')) {
      this.hunks = true;
    } else if (
      text.startsWith('Binary files ') ||
      text === 'GIT binary patch'
    ) {
      this.binary = true;
    }
  }

  /** The rest of a line too long to arrive at once. */
  more(text: string): void {
    if (this.lines <= MAX_DIFF_LINES) {
      this.hash = feedTextHash(this.hash, text);
    }
  }

  end(): DiffFigures {
    const cut = this.lines > MAX_DIFF_LINES;
    return {
      added: this.binary ? null : this.added,
      removed: this.binary ? null : this.removed,
      hash: endTextHash(
        cut
          ? feedTextHash(this.hash, `\n\n${cutNotice(this.lines)}`)
          : this.hash,
      ),
      lines: Math.min(this.lines, MAX_DIFF_LINES),
    };
  }
}

/** How much of one line is held to read what it is; a header names two paths. */
const LINE_START_MAX = 64 * 1024;

/**
 * Reads the output of `git diff -z --raw -p` as it arrives, a few milliseconds
 * at a time, keeping each file's figures and none of its text: the whole patch
 * of a large branch is megabytes that would hold up the Electron process.
 */
export class PatchFigures {
  private readonly decoder = new StringDecoder('utf8');
  private list: string | null = null;
  private head = '';
  private start = '';
  private inLine = false;
  private file: FileFigures | null = null;
  private readonly files = new Map<string, FileFigures>();

  push(chunk: Buffer): void {
    this.read(this.decoder.write(chunk));
  }

  end(): (ChangeEntry & { figures: DiffFigures | null })[] {
    this.read(this.decoder.end());
    if (this.start !== '') {
      this.begin(this.start);
    }
    return parseChangeList(this.list ?? this.head).map((entry) => ({
      ...entry,
      figures: this.files.get(patchHeaderOf(entry))?.end() ?? null,
    }));
  }

  private read(text: string): void {
    if (this.list !== null) {
      this.lines(text);
      return;
    }
    this.head += text;
    const boundary = this.head.indexOf('\0\0');
    if (boundary !== -1) {
      this.list = this.head.slice(0, boundary);
      this.lines(this.head.slice(boundary + 2));
      this.head = '';
    }
  }

  private lines(text: string): void {
    for (let at = 0; at < text.length;) {
      const eol = text.indexOf('\n', at);
      const part = text.slice(at, eol === -1 ? undefined : eol);
      if (this.inLine) {
        this.file?.more(part);
      } else {
        this.start += part;
        if (eol === -1 && this.start.length < LINE_START_MAX) {
          return;
        }
        this.begin(this.start);
        this.start = '';
      }
      this.inLine = eol === -1;
      if (eol === -1) {
        return;
      }
      at = eol + 1;
    }
  }

  private begin(line: string): void {
    if (line.startsWith('diff --git ')) {
      this.file = new FileFigures();
      this.files.set(line, this.file);
    }
    this.file?.line(line);
  }
}
