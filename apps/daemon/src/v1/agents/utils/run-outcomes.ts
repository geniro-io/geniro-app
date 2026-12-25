import {
  type PullRequestOutcome,
  type RunOutcomeAcceptance,
  RunOutcomeAcceptanceSchema,
} from '../chat.types';
import {
  parsePullRequestUrl as parseRef,
  type PullRequestIdentity,
  pullRequestOutcomeKey,
  storedRefFields,
} from './pull-request-ref';

export type { PullRequestIdentity };

/**
 * A pull request or merge request URL as an agent writes it into `record_outcome`:
 * the page itself, optionally followed by a sub-page, a query or a fragment
 * (`…/pull/12/files`, `…/-/merge_requests/12/diffs`, `…#note_1`). The page's own
 * URL is then read by the shared ref parser, so the two agree on identity.
 */
const SUB_PAGE = /^(.*?\/(?:pull|merge_requests)\/\d+)(?:[/?#].*)?$/;

/** The pull request or merge request a URL names, or null when it is neither; a GitLab one carries its `kind`, `host`, `path` and canonical `url`. */
export function parsePullRequestUrl(url: string): PullRequestIdentity | null {
  const page = SUB_PAGE.exec(url.trim())?.[1];
  const ref = page === undefined ? null : parseRef(page);
  if (ref === null) {
    return null;
  }
  const { owner, repo, number } = ref;
  return ref.kind === 'gitlab'
    ? { owner, repo, number, url: ref.url, ...storedRefFields(ref) }
    : { owner, repo, number };
}

/**
 * `Run.runOutcomes`: the newest outcome per pull request, keyed by
 * `pullRequestOutcomeKey`. Defensive like `readRunPullRequests` — a projection seam
 * reached with hand-built rows — so an unreadable column or entry reads as no
 * outcome rather than throwing inside a listing.
 */
export function readRunOutcomes(
  raw: string | null | undefined,
): Map<string, PullRequestOutcome> {
  const outcomes = new Map<string, PullRequestOutcome>();
  if (raw === null || raw === undefined || raw.length === 0) {
    return outcomes;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return outcomes;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return outcomes;
  }
  for (const [key, entry] of Object.entries(parsed)) {
    const outcome = readOutcome(entry);
    if (outcome !== null) {
      outcomes.set(key, outcome);
    }
  }
  return outcomes;
}

function readOutcome(entry: unknown): PullRequestOutcome | null {
  if (entry === null || typeof entry !== 'object') {
    return null;
  }
  const row = entry as Record<string, unknown>;
  const acceptance = RunOutcomeAcceptanceSchema.safeParse(row.acceptance);
  if (
    !Number.isInteger(row.seq) ||
    typeof row.draft !== 'boolean' ||
    !(row.reviewRounds === null || Number.isInteger(row.reviewRounds)) ||
    !Number.isInteger(row.questionsAsked) ||
    !acceptance.success
  ) {
    return null;
  }
  return {
    seq: row.seq as number,
    draft: row.draft,
    reviewRounds: row.reviewRounds as number | null,
    acceptance: acceptance.data,
    questionsAsked: row.questionsAsked as number,
  };
}

/**
 * The column with `outcome` recorded for `pullRequest`, unless the column
 * already holds a newer one for it (a higher seq): rows are written in seq
 * order per run, but a re-derivation must never move an outcome backwards.
 */
export function withRunOutcome(
  raw: string | null | undefined,
  pullRequest: PullRequestIdentity,
  outcome: PullRequestOutcome,
): string {
  const outcomes = readRunOutcomes(raw);
  const key = pullRequestOutcomeKey(pullRequest);
  const existing = outcomes.get(key);
  if (existing === undefined || existing.seq < outcome.seq) {
    outcomes.set(key, outcome);
  }
  return JSON.stringify(Object.fromEntries(outcomes));
}

/** What one pull request's recorded outcomes say over time, not only at the newest. */
export interface OutcomeHistoryFigures {
  /** How many times it went to `changes_requested`: each arrival from another acceptance, a first outcome that already asks for changes included. */
  changesRequestedRounds: number;
  /** From its first outcome to its first `accepted`; null while it has none. */
  msToAccepted: number | null;
}

export function outcomeHistoryFigures(
  outcomes: readonly {
    seq: number;
    at: Date;
    acceptance: RunOutcomeAcceptance;
  }[],
): OutcomeHistoryFigures {
  const ordered = [...outcomes].sort((a, b) => a.seq - b.seq);
  let changesRequestedRounds = 0;
  let previous: RunOutcomeAcceptance | null = null;
  for (const outcome of ordered) {
    if (
      outcome.acceptance === 'changes_requested' &&
      previous !== 'changes_requested'
    ) {
      changesRequestedRounds += 1;
    }
    previous = outcome.acceptance;
  }
  const first = ordered[0];
  const accepted = ordered.find((outcome) => outcome.acceptance === 'accepted');
  return {
    changesRequestedRounds,
    msToAccepted:
      first === undefined || accepted === undefined
        ? null
        : Math.max(0, accepted.at.getTime() - first.at.getTime()),
  };
}
