import {
  PULL_REQUEST_MERGE_METHODS,
  type PullRequestMergeMethod,
} from '../shared/contracts';
import { mergeOfferOf } from '../shared/pull-request-offer';
import type { PullRequestRef } from '../shared/pull-request-ref';
import {
  GITHUB_SIGNED_OUT,
  githubSignedOut,
  HERE,
  objectOf,
} from './pull-request-fields';
import { parseJson } from './pull-request-files';
import type { FollowedCheck } from './pull-request-follow-reader';
import {
  checksSentence,
  heldReading,
  type MergeAnswer,
  type MergeReading,
  noAnswer,
  refusedCommand,
  signedOut,
} from './pull-request-merge-reading';
import type { CliResult, ProviderContext } from './pull-requests';
import {
  climbs,
  headChecksOf,
  landingSelection,
  readPullRequestRow,
} from './pull-requests-github';

function mergeQuery(number: number): string {
  return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { viewerPermission squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed viewerDefaultMergeMethod pullRequest(number: ${number}) { ${landingSelection(number)} commits(last: 1) { nodes { commit { oid } } } latestOpinionatedReviews(first: 20) { nodes { state author { login } } } } } }`;
}

/** The rules of a base branch that a merge past the review would skip along with it. */
const ANSWERED_RULES = new Set([
  'pull_request',
  'required_status_checks',
  'deletion',
  'non_fast_forward',
  'creation',
]);

/** What a protected branch asks beside these, a merge past the review would skip unsaid. */
const ANSWERED_PROTECTION = new Set([
  'url',
  'required_pull_request_reviews',
  'required_status_checks',
  // What these allow or forbid is no condition of a merge.
  'allow_force_pushes',
  'allow_deletions',
  'allow_fork_syncing',
  'block_creations',
]);

const RULES_PER_PAGE = 100;

interface RequiredChecks {
  names: string[];
  /** The base wants the branch up to date, which GitHub's one merge state can hide behind the review. */
  strict: boolean;
}

function namesOf(rows: unknown): string[] | null {
  if (!Array.isArray(rows)) {
    return null;
  }
  const names = rows.map((row) =>
    typeof row === 'string' ? row : objectOf(row)?.context,
  );
  return names.every((name) => typeof name === 'string') ? names : null;
}

/** The checks the branch's rules require, or null where a rule asks for anything else. */
function requiredByRules(rules: unknown): RequiredChecks | null {
  if (!Array.isArray(rules) || rules.length >= RULES_PER_PAGE) {
    return null;
  }
  const required: RequiredChecks = { names: [], strict: false };
  for (const entry of rules) {
    const rule = objectOf(entry);
    if (typeof rule?.type !== 'string' || !ANSWERED_RULES.has(rule.type)) {
      return null;
    }
    if (rule.type !== 'required_status_checks') {
      continue;
    }
    const parameters = objectOf(rule.parameters);
    const names = namesOf(parameters?.required_status_checks);
    if (names === null) {
      return null;
    }
    required.names.push(...names);
    required.strict ||=
      parameters?.strict_required_status_checks_policy !== false;
  }
  return required;
}

/** {@link requiredByRules} for the older branch protection, which the rules never name. */
function requiredByProtection(protection: unknown): RequiredChecks | null {
  const row = objectOf(protection);
  if (row === null || typeof row.url !== 'string') {
    return null;
  }
  for (const [key, value] of Object.entries(row)) {
    if (!ANSWERED_PROTECTION.has(key) && objectOf(value)?.enabled !== false) {
      return null;
    }
  }
  const checks = objectOf(row.required_status_checks);
  if (checks === null) {
    return { names: [], strict: false };
  }
  const contexts = namesOf(checks.contexts);
  const listed = namesOf(checks.checks);
  return contexts === null || listed === null
    ? null
    : { names: [...contexts, ...listed], strict: checks.strict !== false };
}

function allPassed(
  names: readonly string[],
  checks: readonly FollowedCheck[],
): boolean {
  return names.every((name) => {
    const named = checks.filter((check) => check.name === name);
    return (
      named.length > 0 &&
      named.every(
        (check) => check.state === 'passed' || check.state === 'skipped',
      )
    );
  });
}

/** `gh api` with these arguments; undefined when it gave no answer. */
type ReadJson = (...args: string[]) => Promise<unknown>;

/** The protection's REST answer leaves required deployments out altogether. */
const DEPLOYMENTS_QUERY =
  'query($owner: String!, $name: String!, $branch: String!) { repository(owner: $owner, name: $name) { ref(qualifiedName: $branch) { branchProtectionRule { requiresDeployments } } } }';

async function needsNoDeployment(
  read: ReadJson,
  { owner, repo }: PullRequestRef,
  base: string,
): Promise<boolean> {
  const body = objectOf(
    await read(
      'graphql',
      '-f',
      `query=${DEPLOYMENTS_QUERY}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `name=${repo}`,
      '-f',
      `branch=refs/heads/${base}`,
    ),
  );
  const repository = objectOf(objectOf(body?.data)?.repository);
  const rule = objectOf(objectOf(repository?.ref)?.branchProtectionRule);
  return rule?.requiresDeployments === false;
}

/**
 * Whether the missing review is the only thing `--admin` would skip here: it
 * skips every rule at once, and GitHub's `BLOCKED` never says which one holds.
 * Anything unread or unknown is a no.
 */
async function onlyReviewMissing(
  read: ReadJson,
  ref: PullRequestRef,
  repository: string,
  {
    base,
    headSha,
    rules,
    checks,
  }: {
    base: string;
    headSha: string;
    rules: unknown;
    checks: readonly FollowedCheck[];
  },
): Promise<boolean> {
  const branch = `${repository}/branches/${encodeURIComponent(base)}`;
  const byRules = requiredByRules(rules);
  const enabled = objectOf(objectOf(await read(branch))?.protection)?.enabled;
  if (byRules === null || typeof enabled !== 'boolean') {
    return false;
  }
  const byProtection: RequiredChecks | null = enabled
    ? requiredByProtection(await read(`${branch}/protection`))
    : { names: [], strict: false };
  if (
    byProtection === null ||
    !allPassed([...byRules.names, ...byProtection.names], checks) ||
    (enabled && !(await needsNoDeployment(read, ref, base)))
  ) {
    return false;
  }
  return (
    (!byRules.strict && !byProtection.strict) ||
    objectOf(
      await read(
        `${repository}/compare/${encodeURIComponent(base)}...${headSha}?per_page=1`,
      ),
    )?.behind_by === 0
  );
}

const METHOD_FLAGS: Record<PullRequestMergeMethod, string> = {
  squash: 'squashMergeAllowed',
  merge: 'mergeCommitAllowed',
  rebase: 'rebaseMergeAllowed',
};

/** What the repository and its branch rules leave to choose from. */
function methodsOf(
  repository: Record<string, unknown>,
  rules: unknown,
): PullRequestMergeMethod[] {
  const rows = (Array.isArray(rules) ? rules : []).map(objectOf);
  const limits = rows.flatMap((rule) => {
    const allowed = objectOf(rule?.parameters)?.allowed_merge_methods;
    return Array.isArray(allowed) ? [allowed] : [];
  });
  const linear = rows.some((rule) => rule?.type === 'required_linear_history');
  return PULL_REQUEST_MERGE_METHODS.filter(
    (method) =>
      repository[METHOD_FLAGS[method]] === true &&
      limits.every((allowed) => allowed.includes(method)) &&
      !(linear && method === 'merge'),
  );
}

function checksOf(checks: readonly FollowedCheck[], whole: boolean): string {
  const passed = checks.filter((check) => check.state === 'passed').length;
  const failed = checks.filter(
    (check) => check.state === 'optional-failed' || check.state === 'cancelled',
  );
  const count = passed === 1 ? '1 check passed' : `${passed} checks passed`;
  if (failed.length > 0) {
    return checksSentence(
      passed === 0 ? 'No check passed' : count,
      failed.map((check) => check.name),
      'check',
    );
  }
  if (!whole) {
    return 'All checks passed';
  }
  return passed > 1
    ? `All ${count}`
    : passed === 1
      ? count
      : checks.length > 0
        ? 'CI was skipped'
        : 'No CI ran';
}

function approversOf(reviews: unknown): string[] {
  const nodes = objectOf(reviews)?.nodes;
  return (Array.isArray(nodes) ? nodes : []).flatMap((node) => {
    const review = objectOf(node);
    const login = objectOf(review?.author)?.login;
    return review?.state === 'APPROVED' && typeof login === 'string'
      ? [login]
      : [];
  });
}

export async function readGithubMerge(
  ref: PullRequestRef,
  run: ProviderContext['run'],
  now: number,
  lastMethod: PullRequestMergeMethod | null,
): Promise<MergeReading> {
  if (climbs(ref.owner) || climbs(ref.repo)) {
    return noAnswer('github');
  }
  const result = await run([
    'api',
    'graphql',
    '-f',
    `query=${mergeQuery(ref.number)}`,
    '-f',
    `owner=${ref.owner}`,
    '-f',
    `name=${ref.repo}`,
  ]);
  if (githubSignedOut(result)) {
    return signedOut('gh');
  }
  const body = objectOf(parseJson(result.stdout));
  const repository = objectOf(objectOf(body?.data)?.repository);
  const row = objectOf(repository?.pullRequest);
  const info = readPullRequestRow(row, repository?.viewerPermission);
  // A field GitHub refused comes back null, as if there were nothing in it.
  if (
    repository === null ||
    row === null ||
    info === null ||
    body?.errors !== undefined
  ) {
    return noAnswer('github');
  }
  const offer = mergeOfferOf(info, now);
  const { headRefOid: headSha, baseRefName: base } = info;
  if (offer === null) {
    return heldReading(info, 'github', now);
  }
  if (headSha === undefined || base === undefined) {
    return noAnswer('github');
  }
  const commits = objectOf(row.commits)?.nodes;
  const checked = objectOf(
    objectOf(Array.isArray(commits) ? (commits[0] as unknown) : null)?.commit,
  )?.oid;
  if (checked !== headSha) {
    return noAnswer('github');
  }
  const path = `repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const read: ReadJson = async (...args) => {
    const answer = await run(['api', ...args]);
    return answer.ended === undefined ? parseJson(answer.stdout) : undefined;
  };
  const rules = await read(
    `${path}/rules/branches/${encodeURIComponent(base)}?per_page=${RULES_PER_PAGE}`,
  );
  const { list, whole } = headChecksOf(row.commits);
  if (
    offer === 'skip-review' &&
    !(await onlyReviewMissing(read, ref, path, {
      base,
      headSha,
      rules,
      checks: list,
    }))
  ) {
    return {
      state: 'held',
      headSha,
      reason: 'blocked',
      why: 'another rule on GitHub also blocks this merge',
    };
  }
  const methods = methodsOf(repository, rules);
  const [first] = methods;
  if (first === undefined) {
    return {
      state: 'held',
      headSha,
      reason: 'blocked',
      why: 'GitHub allows no way of merging into this branch',
    };
  }
  const preferred = [
    lastMethod,
    String(repository.viewerDefaultMergeMethod).toLowerCase(),
  ];
  return {
    state: 'ready',
    facts: {
      headSha,
      title: info.title,
      head: info.headRefName,
      base,
      checks: checksOf(list, whole),
      optionalFailed: info.landing?.checks === 'optional-failed',
      approvedBy: approversOf(row.latestOpinionatedReviews),
      skipReview: offer === 'skip-review',
      methods,
      method:
        preferred.flatMap((wanted) =>
          methods.filter((method) => method === wanted),
        )[0] ?? first,
      project: null,
    },
  };
}

export function githubMergeArgs(
  ref: PullRequestRef,
  {
    method,
    headSha,
    skipReview,
  }: { method: PullRequestMergeMethod; headSha: string; skipReview: boolean },
): string[] {
  return [
    'pr',
    'merge',
    String(ref.number),
    '-R',
    `${ref.owner}/${ref.repo}`,
    `--${method}`,
    '--match-head-commit',
    headSha,
    ...(skipReview ? ['--admin'] : []),
  ];
}

/** GitHub answered with a no, as opposed to an answer that was lost on the way. */
const SAID_NO = /^GraphQL: |is not mergeable|\(HTTP 4\d\d\)|^HTTP 4\d\d/mu;
const SERVER_TROUBLE = /something went wrong|HTTP 5\d\d|timed? ?out/iu;

export function githubMergeAnswer({ stderr, ended }: CliResult): MergeAnswer {
  if (ended === undefined) {
    return { kind: 'sent' };
  }
  if (GITHUB_SIGNED_OUT.test(stderr)) {
    return {
      kind: 'refused',
      reason: 'signed-out',
      text: `gh is not signed in on ${HERE}`,
    };
  }
  if (
    ended === 'cut-off' ||
    SERVER_TROUBLE.test(stderr) ||
    !SAID_NO.test(stderr)
  ) {
    return { kind: 'silent' };
  }
  if (/head branch was modified/iu.test(stderr)) {
    return { kind: 'refused', reason: 'head-changed', text: null };
  }
  const [line = ''] = stderr.trim().split('\n');
  return {
    kind: 'refused',
    reason: 'failed',
    text: refusedCommand(
      line
        .replace(/^X Pull request \S+ is not mergeable: /u, '')
        .replace(/^GraphQL: /u, '')
        .replace(/ \(\w+\)$/u, '')
        .replace(/\.$/u, ''),
    ),
  };
}
