import type { TeamNoteKind } from '../chat.types';
import type { PullRequestIdentity } from './pull-request-ref';
import { pullRequestRefOf } from './pull-request-ref';

/**
 * What a team note is about, as one string: `pr:owner/repo#971` (GitLab
 * `pr:host/group/project!42`, and `pr:971` while the run's own list does not
 * say whose it is), `ticket:ABC-12`, or any other `type:name`.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/team-note-subject.ts` words the
 * same string for a person.
 */

export const TEAM_NOTE_SUBJECT_MAX_CHARS = 200;

export const TEAM_NOTE_SUBJECT_EXAMPLES = {
  pullRequest: 'pr:971',
  ticket: 'ticket:ABC-12',
  typed: ['stand:checkout-fix', 'file:docs/api.md'],
} as const;

export const SUBJECT_TYPED_FORM = 'type:name';

const { pullRequest, ticket, typed } = TEAM_NOTE_SUBJECT_EXAMPLES;

export const SUBJECT_FORMS = `"${pullRequest}" (or a pull request URL), "${ticket}", or "${SUBJECT_TYPED_FORM}" for anything else, like "${typed[0]}" or "${typed[1]}"`;

export const SUBJECT_EXAMPLES = `"${pullRequest}", "${ticket}", "${typed[0]}" or "${typed[1]}"`;

export function needsSubject(kind: TeamNoteKind): boolean {
  return kind === 'pointer';
}

const PULL_REQUEST_SUBJECT = /^pr:(?:(.+)([#!]))?(\d{1,9})$/;
const PULL_REQUEST_WORDS =
  /^(?:(?:pr|pull|mr|pull[- ]request|merge[- ]request)[\s:]*)?[#!]?(\d{1,9})$/i;
const QUALIFIED_PULL_REQUEST =
  /^(?:(?:pr|pull|mr|pull[- ]request|merge[- ]request)[\s:]*)?([\w.:-]+(?:\/[\w.-]+)+)([#!])(\d{1,9})$/i;
const PULL_REQUEST_URL =
  /https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d{1,9})|https?:\/\/([\w.-]+(?::\d{1,5})?\/[\w./-]+?)\/-\/merge_requests\/(\d{1,9})/i;
const TICKET =
  /^(?:(?:ticket|issue|card|task)[\s:]+)?([a-z][a-z0-9]{1,9}-\d{1,9})$/i;
const TYPED = /^([a-z][a-z-]{0,19}):(?!\/\/)\s*(\S.*)$/i;

/** Every way a text names a pull request; `#971` alone only counts for one the run knows. */
const PULL_REQUESTS_IN_TEXT = [
  new RegExp(PULL_REQUEST_URL.source, 'gi'),
  /(?<![\w./-])([\w.-]+\/[\w.-]+)#(\d{1,9})(?!\w)/g,
  /\b(?:PRs?|MRs?|pull requests?|merge requests?)[\s:]*[#!]?(\d{1,9})(?!\w)/gi,
] as const;
const BARE_NUMBER = /(?<![\w/&#])#(\d{1,9})(?!\w)/g;
const TICKETS_IN_TEXT = /(?<![\w-])([A-Z][A-Z0-9]{1,9})-(\d{1,9})(?![\w]|-\d)/g;

/** Standards and model names that are shaped like a ticket key and never are one. */
const NOT_A_TICKET: ReadonlySet<string> = new Set([
  'AES',
  'CVE',
  'GPT',
  'HTTP',
  'ISO',
  'RFC',
  'RSA',
  'SHA',
  'TLS',
  'UTF',
  'WCAG',
]);

interface PullRequestSubject {
  /** `owner/repo` or `host/group/project`, lower-cased; null when nobody said. */
  repo: string | null;
  sign: string;
  number: number;
}

function pullRequestSubject(subject: string): PullRequestSubject | null {
  const match = PULL_REQUEST_SUBJECT.exec(subject);
  return match === null
    ? null
    : {
        repo: match[1]?.toLowerCase() ?? null,
        sign: match[2] ?? '#',
        number: Number(match[3]),
      };
}

/** A pull request in the stored form of a subject. */
export function subjectOfPullRequest(row: PullRequestIdentity): string {
  const ref = pullRequestRefOf(row);
  return ref.kind === 'gitlab'
    ? `pr:${ref.host}/${ref.path}!${ref.number}`.toLowerCase()
    : `pr:${ref.path}#${ref.number}`.toLowerCase();
}

/**
 * The pull requests with this number the run knows of, its own and those its
 * notes already name with a repository: whose `#971` a bare number is.
 */
function known(
  number: number,
  pullRequests: readonly PullRequestIdentity[],
  noteSubjects: Iterable<string> = [],
): string[] {
  const named = [...noteSubjects].filter((subject) => {
    const read = pullRequestSubject(subject);
    return read !== null && read.repo !== null && read.number === number;
  });
  return [
    ...new Set([
      ...pullRequests
        .filter((row) => row.number === number)
        .map(subjectOfPullRequest),
      ...named.map((subject) => subject.toLowerCase()),
    ]),
  ];
}

/**
 * The pull request a stored subject names, or null when it names something
 * else. A number with no repository is the one the run knows, and null when
 * its pull requests and notes hold that number in no repository or in two.
 */
export function pullRequestOfSubject(
  subject: string,
  pullRequests: readonly PullRequestIdentity[],
  notes: readonly { subject: string | null }[],
): PullRequestIdentity | null {
  const named = pullRequestSubject(subject);
  if (named === null) {
    return null;
  }
  if (named.repo === null) {
    const owners = known(
      named.number,
      pullRequests,
      notes.flatMap((note) => (note.subject === null ? [] : [note.subject])),
    );
    return owners.length === 1
      ? pullRequestOfSubject(owners[0]!, pullRequests, notes)
      : null;
  }
  const own = pullRequests.find(
    (row) => subjectOfPullRequest(row) === subject.toLowerCase(),
  );
  if (own !== undefined) {
    return own;
  }
  const cut = named.repo.lastIndexOf('/');
  const ref = {
    owner: named.repo.slice(0, cut),
    repo: named.repo.slice(cut + 1),
    number: named.number,
  };
  if (named.sign === '#') {
    return ref;
  }
  const host = named.repo.slice(0, named.repo.indexOf('/'));
  const path = named.repo.slice(host.length + 1);
  return {
    ...ref,
    owner: path.slice(0, path.lastIndexOf('/')),
    kind: 'gitlab',
    host,
    path,
  };
}

/**
 * The subject a `team_note` call names, in its one stored form, or what is
 * wrong with it. A bare pull request number takes its repository from the
 * run's own list and the subjects its notes already name, and is refused when
 * those hold it in two.
 */
export function readTeamNoteSubject(
  raw: string,
  pullRequests: readonly PullRequestIdentity[],
  noteSubjects: Iterable<string> = [],
): { subject: string } | { error: string } {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (text.length === 0) {
    return { error: `subject is empty — write ${SUBJECT_FORMS}` };
  }
  if (text.length > TEAM_NOTE_SUBJECT_MAX_CHARS) {
    return {
      error: `subject is over ${TEAM_NOTE_SUBJECT_MAX_CHARS} characters — name the thing, not the note: ${SUBJECT_FORMS}`,
    };
  }
  const url = PULL_REQUEST_URL.exec(text);
  if (url !== null) {
    return {
      subject:
        url[1] === undefined
          ? `pr:${url[3]}!${Number(url[4])}`.toLowerCase()
          : `pr:${url[1]}#${Number(url[2])}`.toLowerCase(),
    };
  }
  const bare = PULL_REQUEST_WORDS.exec(text);
  if (bare !== null) {
    const number = Number(bare[1]);
    const owners = known(number, pullRequests, noteSubjects);
    return owners.length > 1
      ? {
          error: `pull request ${number} is in more than one repository of this run — say which: ${owners.map((subject) => JSON.stringify(subject)).join(' or ')}`,
        }
      : { subject: owners[0] ?? `pr:${number}` };
  }
  const qualified = QUALIFIED_PULL_REQUEST.exec(text);
  if (qualified !== null) {
    return {
      subject:
        `pr:${qualified[1]}${qualified[2]}${Number(qualified[3])}`.toLowerCase(),
    };
  }
  const ticket = TICKET.exec(text);
  if (ticket !== null) {
    return { subject: `ticket:${ticket[1]!.toUpperCase()}` };
  }
  if (/^https?:\/\//i.test(text)) {
    return { subject: `page:${text}` };
  }
  const typed = TYPED.exec(text);
  return typed === null || /^(?:pr|pull|mr)$/i.test(typed[1]!)
    ? {
        error: `subject ${JSON.stringify(text)} does not say what kind of thing it is — write ${SUBJECT_FORMS}`,
      }
    : { subject: `${typed[1]!.toLowerCase()}:${typed[2]}` };
}

/** Whether two stored subjects are one thing: a number with no repository is the same pull request in any. */
export function sameTeamNoteSubject(a: string, b: string): boolean {
  if (a.toLowerCase() === b.toLowerCase()) {
    return true;
  }
  const left = pullRequestSubject(a);
  const right = pullRequestSubject(b);
  return (
    left !== null &&
    right !== null &&
    left.number === right.number &&
    (left.repo === null ||
      right.repo === null ||
      (left.repo === right.repo && left.sign === right.sign))
  );
}

/**
 * Whether a newer pointer about `newer` is about the same thing as one that
 * stands about `standing`: as {@link sameTeamNoteSubject}, except that a
 * number one of them gives no repository for matches only while the run knows
 * that number in no second repository.
 */
export function replacesSubject(
  newer: string,
  standing: string,
  pullRequests: readonly PullRequestIdentity[],
  noteSubjects: Iterable<string>,
): boolean {
  if (newer.toLowerCase() === standing.toLowerCase()) {
    return true;
  }
  const read = pullRequestSubject(newer);
  return (
    sameTeamNoteSubject(newer, standing) &&
    (read === null ||
      known(read.number, pullRequests, [...noteSubjects, newer, standing])
        .length < 2)
  );
}

/**
 * The pull requests and tickets a text names by number, in the stored form and
 * in the order it names them. Literal mentions only, never a guess.
 */
export function subjectsNamedIn(
  text: string,
  pullRequests: readonly PullRequestIdentity[],
): string[] {
  const named = new Set<string>();
  for (const pattern of PULL_REQUESTS_IN_TEXT) {
    for (const match of text.matchAll(pattern)) {
      const read = readTeamNoteSubject(match[0], pullRequests);
      if ('subject' in read) {
        named.add(read.subject);
      } else {
        for (const owner of known(
          Number(/\d+$/.exec(match[0])?.[0]),
          pullRequests,
        )) {
          named.add(owner);
        }
      }
    }
  }
  for (const match of text.matchAll(BARE_NUMBER)) {
    for (const owner of known(Number(match[1]), pullRequests)) {
      named.add(owner);
    }
  }
  for (const match of text.matchAll(TICKETS_IN_TEXT)) {
    if (!NOT_A_TICKET.has(match[1]!)) {
      named.add(`ticket:${match[0]}`);
    }
  }
  return [...named];
}

/** Whether a text says the name of a subject that is neither a pull request nor a ticket. */
function namesSubject(text: string, subject: string): boolean {
  const name = subject.slice(subject.indexOf(':') + 1).toLowerCase();
  if (name.length < 4) {
    return text.toLowerCase().includes(subject.toLowerCase());
  }
  const lower = text.toLowerCase();
  for (
    let at = lower.indexOf(name);
    at !== -1;
    at = lower.indexOf(name, at + 1)
  ) {
    const around = `${lower[at - 1] ?? ' '}${lower[at + name.length] ?? ' '}`;
    if (!/[\p{L}\p{N}_-]/u.test(around)) {
      return true;
    }
  }
  return false;
}

/** Those of `subjects` a note is about: the one it names as its own, and each its text names by number. */
export function subjectsOfNote(
  note: { subject: string | null; text: string },
  subjects: readonly string[],
  pullRequests: readonly PullRequestIdentity[],
): string[] {
  if (subjects.length === 0) {
    return [];
  }
  const said = subjectsNamedIn(note.text, pullRequests);
  if (note.subject !== null) {
    said.push(note.subject);
  }
  return subjects.filter((subject) =>
    said.some((one) => sameTeamNoteSubject(one, subject)),
  );
}

/**
 * What a call's brief is about: the pull requests and tickets it names, and
 * every other subject of `notes` whose name it says.
 */
export function taskSubjects(
  brief: string,
  notes: readonly { subject: string | null }[],
  pullRequests: readonly PullRequestIdentity[],
): string[] {
  const named = new Set(subjectsNamedIn(brief, pullRequests));
  for (const { subject } of notes) {
    if (
      subject !== null &&
      !subject.startsWith('pr:') &&
      !subject.startsWith('ticket:') &&
      !named.has(subject) &&
      namesSubject(brief, subject)
    ) {
      named.add(subject);
    }
  }
  return [...named];
}
