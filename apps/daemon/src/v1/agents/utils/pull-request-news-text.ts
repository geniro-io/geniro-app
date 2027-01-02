import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  HostRowWire,
  PullRequestChecksRow,
  PullRequestMergedRow,
} from '../chat.types';
import { randomFenceTag } from './fence-tag';
import { hiddenTextAsSpaces } from './hidden-text';

/** Failed checks named to the agent; the rest are a number. */
export const PULL_REQUEST_NEWS_MAX_CHECKS = 20;
const CHECK_NAME_MAX_CHARS = 120;
const CHECK_URL_MAX_CHARS = 500;
const BRANCH_MAX_CHARS = 200;
const SHORT_SHA_CHARS = 7;

/** A branch name that reads as one word whoever wrote it; any other is not repeated. */
const PLAIN_BRANCH = /^[\w][\w./-]{0,99}$/;

/**
 * The prompt of a turn geniro opens for a pull request's news. The news rides
 * the same turn's drain, so what was settled in the meantime is never told.
 */
export const PULL_REQUEST_WAKE_PROMPT =
  'Geniro opened this turn because of a pull request or merge request this thread opened. What happened follows below. If nothing follows, it was settled before you could read it and there is nothing to do.';

/** How the finished checks of a commit none of which failed came out. */
export interface PassedChecks {
  /** The names, as {@link checkName} gives them. */
  passed: string[];
  skipped: string[];
  /** Failed GitLab jobs that are allowed to. */
  allowedToFail: number;
  /** Jobs nobody started, which their pipeline does not wait for. */
  notStarted: number;
}

/** What a reading found out about one commit, before it is anyone's news. */
export interface PullRequestFindings {
  host: 'github' | 'gitlab';
  sha: string;
  base: string;
  failed: { name: string; url: string | null; required: boolean }[];
  conflict: boolean;
  /** Checks that have not moved for an hour while something else already failed. */
  stuck: string[];
  /** Set when every check finished and none failed: there is nothing to fix. */
  green: PassedChecks | null;
}

export interface PullRequestNews extends PullRequestFindings {
  key: string;
  delivery: string;
  label: string;
  url: string;
  try: number;
  maxTries: number | null;
}

/** A name or an address someone else wrote, as one visible line. */
function external(text: string, max: number): string {
  const line = redactSecrets(hiddenTextAsSpaces(text))
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** A check's name as the agent reads it, and as one commit's checks are compared with the next one's. */
export const checkName = (name: string): string =>
  external(name, CHECK_NAME_MAX_CHARS);

/** A skipped matrix job or called workflow is one check; run, it is `name (…)` or `name / …`. */
const ranAs = (skipped: string, ran: string): boolean =>
  ran === skipped ||
  ran.startsWith(`${skipped} (`) ||
  ran.startsWith(`${skipped} / `);

interface GreenTold {
  greenSha: string | null;
  greenSkipped: readonly string[];
}

/** Whether the agent is still to hear of these passed checks: once for a commit, and once more when one skipped then has passed. */
export function greenIsNews(
  told: GreenTold,
  { sha, green }: PullRequestFindings,
): boolean {
  return (
    green !== null &&
    (told.greenSha !== sha ||
      told.greenSkipped.some((name) =>
        green.passed.some((ran) => ranAs(name, ran)),
      ))
  );
}

/** The skipped checks this message leaves to be told of; none after a commit's second. */
export function skippedToTell(
  told: GreenTold,
  { sha, green }: PullRequestFindings,
): string[] {
  return green === null || told.greenSha === sha
    ? []
    : green.skipped.filter(
        (name) => !green.passed.some((ran) => ranAs(name, ran)),
      );
}

function listed(names: readonly string[], more: number): string[] {
  return more > 0 ? [...names, `- and ${more} more`] : [...names];
}

function firstLine(news: PullRequestNews): string {
  const what =
    news.host === 'gitlab'
      ? `merge request ${news.label}`
      : `pull request ${news.label}`;
  const when =
    news.stuck.length > 0
      ? 'while some checks have not moved for an hour'
      : news.host === 'gitlab'
        ? 'after its pipeline finished'
        : 'after all its checks finished';
  return `Geniro checked ${what} ${when} (commit ${news.sha.slice(0, SHORT_SHA_CHARS)}).`;
}

function greenText(news: PullRequestNews, checks: PassedChecks): string {
  const counts = [
    [checks.passed.length, 'passed'],
    [checks.skipped.length, 'skipped'],
    [checks.allowedToFail, 'failed but allowed to'],
    [checks.notStarted, 'left for a person to start'],
  ]
    .filter(([count]) => count !== 0)
    .map((part) => part.join(' '));
  return [
    firstLine(news),
    `${checks.allowedToFail === 0 ? 'None failed' : 'None that counts failed'}: ${counts.join(', ')}.`,
    'This is about the checks of that commit alone. It does not say the pull request can be merged: conflicts, reviews and the rules of the project are separate. Do not merge because of this message.\nGo on with what waited for the checks. If nothing did, there is nothing to do.',
  ].join('\n\n');
}

/**
 * One pull request's news as its agent reads it. Names and addresses come from
 * whoever wrote the workflow, so they stay inside a fence nobody can name in
 * advance; the text of a review comment is never part of it.
 */
export function pullRequestNewsText(news: PullRequestNews): string {
  if (news.green !== null) {
    return greenText(news, news.green);
  }
  const tag = randomFenceTag('checks');
  const shown = news.failed.slice(0, PULL_REQUEST_NEWS_MAX_CHECKS);
  const stuck = news.stuck.slice(0, PULL_REQUEST_NEWS_MAX_CHECKS);
  const parts: string[][] = [[firstLine(news)]];
  if (shown.length > 0) {
    parts.push([
      news.host === 'gitlab' ? 'Failed jobs:' : 'Failed checks:',
      `<${tag}>`,
      ...listed(
        shown.map((check) =>
          [
            `- ${checkName(check.name)}`,
            news.host === 'github' && check.required ? '(required)' : '',
            check.url === null ? '' : external(check.url, CHECK_URL_MAX_CHARS),
          ]
            .filter((part) => part !== '')
            .join(' '),
        ),
        news.failed.length - shown.length,
      ),
      `</${tag}>`,
    ]);
  }
  if (stuck.length > 0) {
    parts.push([
      'Still running for over an hour:',
      `<${tag}>`,
      ...listed(
        stuck.map((name) => `- ${checkName(name)}`),
        news.stuck.length - stuck.length,
      ),
      `</${tag}>`,
    ]);
  }
  if (news.conflict) {
    parts.push([
      `Conflict with ${PLAIN_BRANCH.test(news.base) ? news.base : 'the base branch'}: yes.`,
    ]);
  }
  const sha = news.sha.slice(0, SHORT_SHA_CHARS);
  parts.push([
    'Find the cause, fix it and push to the same branch. Do not merge.',
    `If ${sha} is not in your branch, someone else pushed it: fetch it and build on it, never overwrite it.`,
    ...(news.maxTries === null
      ? []
      : [
          `This is try ${news.try} of ${news.maxTries}. After the third Geniro calls the user.`,
        ]),
  ]);
  return parts.map((lines) => lines.join('\n')).join('\n\n');
}

function checksRowOf(news: PullRequestNews): PullRequestChecksRow {
  return {
    key: news.key,
    delivery: news.delivery,
    label: news.label,
    url: news.url,
    failed: news.failed
      .slice(0, PULL_REQUEST_NEWS_MAX_CHECKS)
      .map((check) => checkName(check.name)),
    conflict: news.conflict,
    ...(news.green === null ? {} : { passed: true }),
    try: news.try,
    maxTries: news.maxTries,
    text: pullRequestNewsText(news),
  };
}

function headline(row: PullRequestChecksRow): string {
  const what =
    row.passed === true
      ? 'Checks passed'
      : row.failed.length === 0
        ? 'Conflict'
        : row.conflict
          ? 'CI failed and conflict'
          : 'CI failed';
  return `${what} on ${row.label}`;
}

/** What a turn is told and the row that records it, word for word the same text. */
export function pullRequestNewsDelivery(news: readonly PullRequestNews[]): {
  prompt: string;
  row: HostRowWire;
} {
  const rows = news.map(checksRowOf);
  return {
    prompt: rows.map((row) => row.text).join('\n\n'),
    row: {
      severity: 'info',
      message: rows.map(headline).join('. '),
      woke: false,
      pullRequestChecks: rows,
    },
  };
}

/** The row that opens a turn started for news; the news itself follows in its own row. */
export function pullRequestWakeRow(): HostRowWire {
  return {
    severity: 'info',
    message: 'Pull request checks',
    woke: true,
    pullRequestWake: true,
  };
}

/** The row of a merge the user pressed; no turn is opened for it. */
export function pullRequestMergedRow(
  merged: PullRequestMergedRow,
): HostRowWire {
  const row = { ...merged, base: external(merged.base, BRANCH_MAX_CHARS) };
  return {
    severity: 'info',
    message: `Merged ${row.label} into ${row.base}`,
    woke: false,
    pullRequestMerged: row,
  };
}
