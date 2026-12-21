import type {
  ChatRunTextMatch,
  PullRequestDoneMark,
  RunPullRequestOutcomes,
} from '../chat.types';
import { textNamesPullRequest } from './pull-request-capture';
import {
  type PullRequestIdentity,
  pullRequestLabel,
  pullRequestRefOf,
} from './pull-request-ref';

/**
 * The FTS5 query for the rows that may report a pull request done: a team's
 * delivery blocks, which name their pull request (`DONE CHECK` with its
 * `PR: #N <url>` line, `DELIVERY REPORT`).
 */
export const DONE_MARK_QUERY = '"DONE CHECK" OR "DELIVERY REPORT"';

/** At most this many matching rows are read per run. */
export const MAX_DONE_MARK_ROWS = 500;

/**
 * Headings and labels under which a report names pull requests other than its
 * own: its overlaps, dependencies, history and lists of open pull requests.
 */
const NEIGHBOUR_SCOPE =
  /overlap|пересечени|dependen|depends on|зависим|stack(?:ed)? (?:parent|base)|history|истори|open (?:prs|pull requests|merge requests)|открыт\S* (?:pr|пул)|neighbou?r|соседн/i;

const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;
const TABLE_ROW = /^\s*\|([^|]*)\|/;
const BLANK = /^\s*$/;

/** A line's leading label, a bold run or the words before its first colon, and what follows it. */
function labelOf(text: string): { label: string; rest: string } | null {
  const trimmed = text.trim();
  const labelled =
    /^(?:\*\*|__)(.+?)(?:\*\*|__)\s*[:：]?(.*)$/.exec(trimmed) ??
    /^([^:：*_|#]{1,60})[:：](.*)$/.exec(trimmed);
  return labelled === null
    ? null
    : { label: labelled[1] ?? '', rest: (labelled[2] ?? '').trim() };
}

/** A label that says the line names the report's own pull request. */
const TARGET_LABEL =
  /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\*\*|__)?\s*(?:(?:(?:draft|черновой|черновик|драфт)\s+)?(?:pr|pull request|mr|merge request|revision|ревизия)(?:\s+link|\s+ссылка)?(?:\s*\([^)\n]*\))?|draft|черновик|драфт)\s*(?:[:：]|(?:\*\*|__)\s*[:：])/i;

function indentOf(line: string): number {
  return /^\s*/.exec(line)?.[0].length ?? 0;
}

/**
 * The row's lines with every neighbour scope taken out: a section under an
 * overlaps or dependencies heading, a list item with such a label and the
 * lines nested under it, a paragraph led by such a label (with the block right
 * after it when the label stands alone), and a table row whose first cell is one.
 */
function ownLines(text: string): { line: string; lead: boolean }[] {
  const lines = text.split('\n');
  const kept: { line: string; lead: boolean }[] = [];
  const leadStart = lines.findIndex((line) => !BLANK.test(line));
  const leadEnd = lines.findIndex(
    (line, at) => at > leadStart && BLANK.test(line),
  );
  const isLead = (at: number): boolean =>
    at >= leadStart && (leadEnd === -1 || at < leadEnd);
  let headingLevel: number | null = null;
  let itemIndent: number | null = null;
  let paragraph: { alone: boolean; content: boolean } | null = null;
  for (const [at, line] of lines.entries()) {
    const keep = (): void => {
      kept.push({ line, lead: isLead(at) });
    };
    const heading = HEADING.exec(line);
    if (heading !== null) {
      itemIndent = null;
      paragraph = null;
      const level = (heading[1] ?? '').length;
      if (headingLevel !== null && level > headingLevel) {
        continue;
      }
      headingLevel = NEIGHBOUR_SCOPE.test(heading[2] ?? '') ? level : null;
      if (headingLevel === null) {
        keep();
      }
      continue;
    }
    if (headingLevel !== null) {
      continue;
    }
    if (itemIndent !== null) {
      if (BLANK.test(line) || indentOf(line) > itemIndent) {
        continue;
      }
      itemIndent = null;
    }
    if (paragraph !== null) {
      const listed = LIST_ITEM.test(line);
      if (BLANK.test(line)) {
        if (paragraph.content) {
          paragraph = null;
        }
        continue;
      }
      if ((paragraph.alone || !listed) && (listed || labelOf(line) === null)) {
        paragraph.content = true;
        continue;
      }
      paragraph = null;
    }
    const item = LIST_ITEM.exec(line);
    if (item !== null) {
      const label = labelOf(item[2] ?? '');
      if (label !== null && NEIGHBOUR_SCOPE.test(label.label)) {
        itemIndent = (item[1] ?? '').length;
        continue;
      }
      keep();
      continue;
    }
    const cell = TABLE_ROW.exec(line);
    if (cell !== null && NEIGHBOUR_SCOPE.test(cell[1] ?? '')) {
      continue;
    }
    const label = labelOf(line);
    if (label !== null && NEIGHBOUR_SCOPE.test(label.label)) {
      paragraph = { alone: label.rest === '', content: label.rest !== '' };
      continue;
    }
    keep();
  }
  return kept;
}

/** A row's text names the pull request by its address, a `gh pr` or `glab mr` command, or `#N` (`!N` on GitLab) alone. */
function namesPullRequest(text: string, ref: PullRequestIdentity): boolean {
  const label = pullRequestLabel(ref);
  return (
    textNamesPullRequest(text, ref) ||
    new RegExp(`(?:^|[^\\w/&])${label}(?!\\d)`).test(text)
  );
}

/** The numbers of every pull request (merge request on GitLab) the text names. */
function namedNumbers(text: string, ref: PullRequestIdentity): Set<number> {
  const gitlab = pullRequestRefOf(ref).kind === 'gitlab';
  const pattern = gitlab
    ? /(?:^|[^\w/&])!(\d+)(?!\d)|\/-\/merge_requests\/(\d+)/g
    : /(?:^|[^\w/&])#(\d+)(?!\d)|\/pulls?\/(\d+)/g;
  const numbers = new Set<number>();
  for (const match of text.matchAll(pattern)) {
    numbers.add(Number(match[1] ?? match[2]));
  }
  return numbers;
}

/**
 * Whether a delivery block is this pull request's own report. Overlaps,
 * dependencies, history and open-PR lists never count. The block's own pull
 * request is the one a line of its opening paragraph, a heading, or a `PR:`,
 * `Draft:` or `Revision:` line names alone — several reports in one message
 * each name theirs on a line of their own; a line naming several pull requests
 * names no own one, so a block whose such lines all name several marks none.
 * A block with no such line is the pull request's only when it names no other.
 */
function reportsOn(text: string, ref: PullRequestIdentity): boolean {
  const lines = ownLines(text);
  const named = lines
    .filter(
      ({ line, lead }) => lead || HEADING.test(line) || TARGET_LABEL.test(line),
    )
    .map(({ line }) => ({ line, count: namedNumbers(line, ref).size }))
    .filter(({ count }) => count > 0);
  if (named.length > 0) {
    return named.some(
      ({ line, count }) => count === 1 && namesPullRequest(line, ref),
    );
  }
  const own = lines.map(({ line }) => line).join('\n');
  if (!namesPullRequest(own, ref)) {
    return false;
  }
  return [...namedNumbers(own, ref)].every((number) => number === ref.number);
}

function sourceOf(text: string): PullRequestDoneMark['source'] | null {
  if (text.includes('DONE CHECK')) {
    return 'done_check';
  }
  if (text.includes('DELIVERY REPORT')) {
    return 'delivery_report';
  }
  return null;
}

/**
 * Every row of the run that says this pull request was done, oldest first: its
 * first recorded outcome, and each delivery block that reports on it. The
 * heading must be written in capitals, as the blocks write it, so prose about
 * "a done check" is no mark.
 */
export function doneMarksOf(
  ref: PullRequestIdentity,
  outcomes: RunPullRequestOutcomes | undefined,
  rows: readonly ChatRunTextMatch[],
): PullRequestDoneMark[] {
  const marks: PullRequestDoneMark[] = [];
  const first = outcomes?.outcomes.at(-1);
  if (first !== undefined) {
    marks.push({
      seq: first.seq,
      at: first.at,
      source: 'record_outcome',
      memberId: first.nodeId,
    });
  }
  for (const row of rows) {
    const source = sourceOf(row.text);
    if (source === null || !reportsOn(row.text, ref)) {
      continue;
    }
    marks.push({
      seq: row.seq,
      at: new Date(row.created_at).toISOString(),
      source,
      memberId: row.member_id,
    });
  }
  return marks.sort((a, b) => a.seq - b.seq);
}
