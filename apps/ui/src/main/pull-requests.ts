import { homedir } from 'node:os';

import {
  type GitChange,
  MAX_PULL_REQUEST_REPOSITORIES,
  type PullRequestAccess,
  type PullRequestChanges,
  type PullRequestCommits,
  type PullRequestInfo,
  type PullRequestRef,
  type PullRequestRefResult,
  type PullRequestUnread,
} from '../shared/contracts';
import {
  type PullRequestHostKind,
  type PullRequestRef as ParsedPullRequestRef,
  pullRequestRefOf,
} from '../shared/pull-request-ref';
import { runCli } from './cli-run';
import {
  ACCOUNT_UNKNOWN,
  accountBinary,
  type AccountEnv,
  pullRequestAccounts,
  type ResolvedAccount,
  withAccount,
} from './code-account-env';
import { neutralEnv } from './probe-env';
import { COMMITS_UNREAD, type ProviderCommits } from './pull-request-commits';
import type { FollowedAnswer, FollowLogin } from './pull-request-follow-reader';
import { GITHUB_PROVIDER } from './pull-requests-github';
import { GITLAB_PROVIDER } from './pull-requests-gitlab';
import { resolveBinary } from './resolve-binary';

/** A `gh` or `glab` call is a round trip to the host, not a local ref read. */
const CLI_TIMEOUT_MS = 15_000;

/** A merge the host is still working on is not a failed one. */
const MERGE_TIMEOUT_MS = 60_000;

/** A page of a pull request's patches is far larger than any reading of its state. */
const FILES_MAX_BUFFER = 16 * 1024 * 1024;

const FILES_UNREAD = 'The files of this pull request could not be read.';

export interface CliResult {
  stdout: string;
  stderr: string;
  /** Absent for a command that succeeded; `cut-off` when it was still running at its timeout. */
  ended?: 'failed' | 'cut-off';
}

export interface ProviderContext {
  /**
   * Run the provider's CLI from the user's HOME rather than any checkout: no
   * folder here is the right one, and every query names its repository itself.
   * Never throws; a failed run still carries whatever it printed.
   */
  run: (args: readonly string[]) => Promise<CliResult>;
}

export interface ProviderAnswer {
  pullRequest: PullRequestInfo | null;
  access?: PullRequestAccess;
  unread?: Exclude<PullRequestUnread, 'pending' | 'too-many'>;
}

export interface ProviderChanges {
  changes: GitChange[];
  truncated: boolean;
  unavailableReason: string | null;
  access?: PullRequestAccess;
}

export interface PullRequestProvider {
  kind: PullRequestHostKind;
  /** What to say when this provider's CLI is not on the machine. */
  missing: (ref: ParsedPullRequestRef) => PullRequestAccess;
  /** One answer per ref, in the order given. */
  read: (
    refs: readonly ParsedPullRequestRef[],
    context: ProviderContext,
  ) => Promise<ProviderAnswer[]>;
  readChanges: (
    refs: readonly ParsedPullRequestRef[],
    context: ProviderContext,
  ) => Promise<ProviderChanges[]>;
  readCommits: (
    refs: readonly ParsedPullRequestRef[],
    context: ProviderContext,
  ) => Promise<ProviderCommits[]>;
  /** Asked before {@link readFollowed} where the CLI would query a host it is not signed in to. */
  followLogin?: (
    host: string,
    context: ProviderContext,
  ) => Promise<FollowLogin>;
  readFollowed: (
    ref: ParsedPullRequestRef,
    context: ProviderContext,
    subfolder: string,
  ) => Promise<FollowedAnswer>;
}

const PROVIDERS: readonly { cli: string; provider: PullRequestProvider }[] = [
  { cli: 'gh', provider: GITHUB_PROVIDER },
  { cli: 'glab', provider: GITLAB_PROVIDER },
];

function cliRunner(
  binary: string,
  account: AccountEnv,
  maxBuffer = 1024 * 1024,
  timeout = CLI_TIMEOUT_MS,
): ProviderContext['run'] {
  return (args) =>
    runCli(binary, args, {
      cwd: homedir(),
      env: withAccount(neutralEnv(), account),
      timeout,
      maxBuffer,
    });
}

export type FollowTarget =
  | { provider: PullRequestProvider; run: ProviderContext['run'] }
  | { missing: string };

export function followTargetOf(
  kind: PullRequestHostKind,
  account: AccountEnv,
): FollowTarget {
  const entry = PROVIDERS.find(({ provider }) => provider.kind === kind);
  const binary = entry === undefined ? null : resolveBinary(entry.cli);
  return entry === undefined || binary === null
    ? { missing: entry?.cli ?? kind }
    : {
        provider: entry.provider,
        run: cliRunner(accountBinary(binary, account), account),
      };
}

/** `run` reads and `write` carries the one merge command, which a host may take longer over. */
export function mergeCliOf(
  kind: PullRequestHostKind,
  account: AccountEnv,
): Record<'run' | 'write', ProviderContext['run']> | { missing: string } {
  const cli = PROVIDERS.find(({ provider }) => provider.kind === kind)?.cli;
  const found = cli === undefined ? null : resolveBinary(cli);
  if (found === null) {
    return { missing: cli ?? kind };
  }
  const binary = accountBinary(found, account);
  return {
    run: cliRunner(binary, account),
    write: cliRunner(binary, account, undefined, MERGE_TIMEOUT_MS),
  };
}

/** The refs a resolve will actually ask about: a usable number, in the first {@link MAX_PULL_REQUEST_REPOSITORIES} repositories. */
function admittedRefs(
  parsed: readonly ParsedPullRequestRef[],
): ('asked' | 'unusable' | 'too-many')[] {
  const repositories = new Set<string>();
  return parsed.map((ref) => {
    if (!Number.isSafeInteger(ref.number) || ref.number <= 0) {
      return 'unusable';
    }
    const key = `${ref.kind}:${ref.host}/${ref.path}`;
    if (
      !repositories.has(key) &&
      repositories.size >= MAX_PULL_REQUEST_REPOSITORIES
    ) {
      return 'too-many';
    }
    repositories.add(key);
    return 'asked';
  });
}

type Outcome<Answer> =
  | { missing: PullRequestAccess }
  | { answer: Answer; login: string | null }
  | 'too-many'
  | 'account-unknown'
  | null;

function missingOf(outcome: Outcome<unknown> | undefined): {
  access?: PullRequestAccess;
} {
  return typeof outcome === 'object' && outcome !== null && 'missing' in outcome
    ? { access: outcome.missing }
    : {};
}

interface AccountGroup {
  login: string | null;
  account: AccountEnv;
  places: number[];
}

/** The places of `accounts` that share one account, each group asked in a call of its own. */
function byAccount(
  places: readonly number[],
  accounts: readonly ResolvedAccount[],
): AccountGroup[] {
  const groups = new Map<string, AccountGroup>();
  places.forEach((place, index) => {
    const resolved = accounts[index] ?? ACCOUNT_UNKNOWN;
    if (resolved === ACCOUNT_UNKNOWN) {
      return;
    }
    const { login, env: account } = resolved;
    const key = JSON.stringify(account);
    const group = groups.get(key) ?? { login, account, places: [] };
    group.places.push(place);
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** A login that is missing is the chosen account's, whoever else is signed in. */
function namingAccount<Answer extends { access?: PullRequestAccess }>(
  answer: Answer,
  login: string | null,
): Answer {
  return login === null || answer.access?.reason !== 'signed-out'
    ? answer
    : { ...answer, access: { ...answer.access, account: login } };
}

async function askProviders<Answer extends { access?: PullRequestAccess }>(
  refs: readonly PullRequestRef[],
  maxBuffer: number | undefined,
  ask: (
    provider: PullRequestProvider,
    refs: readonly ParsedPullRequestRef[],
    context: ProviderContext,
  ) => Promise<Answer[]>,
): Promise<Outcome<Answer>[]> {
  const outcomes: Outcome<Answer>[] = refs.map(() => null);
  const parsed = refs.map((ref) => pullRequestRefOf(ref));
  const admitted = admittedRefs(parsed);
  // SEQUENTIAL across the two hosts, as across repositories within one.
  for (const { cli, provider } of PROVIDERS) {
    const indices = parsed.flatMap((ref, at) =>
      ref.kind === provider.kind ? [at] : [],
    );
    if (indices.length === 0) {
      continue;
    }
    const binary = resolveBinary(cli);
    if (binary === null) {
      for (const at of indices) {
        outcomes[at] = {
          missing: provider.missing(parsed[at] as ParsedPullRequestRef),
        };
      }
      continue;
    }
    for (const at of indices) {
      if (admitted[at] === 'too-many') {
        outcomes[at] = 'too-many';
      }
    }
    const live = indices.filter((at) => admitted[at] === 'asked');
    if (live.length === 0) {
      continue;
    }
    const accounts: ResolvedAccount[] =
      provider.kind === 'github'
        ? await pullRequestAccounts(
            'project',
            live.map((at) => refs[at]?.url ?? ''),
          )
        : live.map(() => ({ login: null, env: null }));
    live.forEach((at, index) => {
      if (accounts[index] === ACCOUNT_UNKNOWN) {
        outcomes[at] = 'account-unknown';
      }
    });
    for (const { login, account, places } of byAccount(live, accounts)) {
      const answers = await ask(
        provider,
        places.map((at) => parsed[at] as ParsedPullRequestRef),
        {
          run: cliRunner(accountBinary(binary, account), account, maxBuffer),
        },
      ).catch((): Answer[] => []);
      places.forEach((at, index) => {
        const answer = answers[index];
        if (answer !== undefined) {
          outcomes[at] = { answer: namingAccount(answer, login), login };
        }
      });
    }
  }
  return outcomes;
}

interface Sweep {
  running: Promise<PullRequestRefResult[]>;
  /** One more after it, which everyone who asked meanwhile shares. */
  next?: Promise<Sweep>;
}

/** By the pull requests asked about. */
const sweeps = new Map<string, Sweep>();

function startSweep(key: string, refs: readonly PullRequestRef[]): Sweep {
  const sweep: Sweep = { running: sweepPullRequests(refs) };
  sweeps.set(key, sweep);
  const done = (): void => {
    if (sweep.next === undefined) {
      sweeps.delete(key);
    }
  };
  void sweep.running.then(done, done);
  return sweep;
}

/**
 * What a sweep read. One a host left unanswered in part gives way to the sweep
 * after it, if someone asked for that meanwhile: every screen then shows the
 * same, newer reading.
 */
async function readingOf(sweep: Sweep): Promise<PullRequestRefResult[]> {
  const results = await sweep.running;
  return sweep.next !== undefined &&
    results.some(({ unread }) => unread === 'failed')
    ? (await sweep.next).running
    : results;
}

/**
 * Live state for pull requests and merge requests a THREAD opened, addressed by
 * URL rather than by branch.
 *
 * This is the other half of `apps/daemon/.../pull-request-capture.ts`: the
 * daemon knows WHICH ones belong to a thread (it read them out of the agent's
 * own output), and only the host knows what they currently are. Keeping the two
 * apart is deliberate — a title and a state stored at capture time would be a
 * stale second answer beside this one.
 *
 * Addressing by host, path and number is what makes a MULTI-REPOSITORY thread
 * work at all: nothing here has to know where the agent was standing when it
 * ran `gh pr create` — which is unknowable in the general case, since the agent
 * `cd`s inside its own shell commands.
 *
 * GitHub goes through the user's `gh` login and GitLab through their `glab`
 * login; geniro holds neither's token. Each repository is ONE query naming
 * exactly the ones asked about, so a pull request is answered however old it is
 * and however many other threads on screen share its repository.
 *
 * Never throws, on the rule the whole file follows: an absent binary, a
 * logged-out CLI and a repository this account cannot see are all "no answer"
 * about that pull request. The REF still comes back — the thread did open it,
 * and a row that links to it while saying nothing about its state is better
 * than a row that vanishes — and `access` says what is missing when that is the
 * reason.
 *
 * The same pull requests are never asked about twice at once. A request made
 * meanwhile waits for a reading of its own, not for the one under way, which may
 * have passed the pull request that was merged since.
 */
export function readPullRequestsByRef(
  refs: readonly PullRequestRef[],
): Promise<PullRequestRefResult[]> {
  const key = JSON.stringify(refs);
  const held = sweeps.get(key);
  if (held === undefined) {
    return readingOf(startSweep(key, refs));
  }
  const again = (): Sweep => startSweep(key, refs);
  held.next ??= held.running.then(again, again);
  return held.next.then(readingOf);
}

async function sweepPullRequests(
  refs: readonly PullRequestRef[],
): Promise<PullRequestRefResult[]> {
  const outcomes = await askProviders(
    refs,
    undefined,
    (provider, live, context) => provider.read(live, context),
  );
  return refs.map((ref, at): PullRequestRefResult => {
    const outcome = outcomes[at];
    if (outcome === null || outcome === undefined) {
      return { ref, pullRequest: null };
    }
    if (outcome === 'too-many') {
      return { ref, pullRequest: null, unread: 'too-many' };
    }
    if (outcome === 'account-unknown') {
      return { ref, pullRequest: null, unread: 'failed' };
    }
    if ('missing' in outcome) {
      return { ref, pullRequest: null, access: outcome.missing };
    }
    const { pullRequest, access, unread } = outcome.answer;
    if (pullRequest !== null) {
      return {
        ref,
        pullRequest:
          outcome.login === null
            ? pullRequest
            : { ...pullRequest, account: outcome.login },
      };
    }
    return access === undefined
      ? { ref, pullRequest, unread: unread ?? 'failed' }
      : { ref, pullRequest, access };
  });
}

/** One list per ref through its CLI, or `unread` with why that CLI was not asked. */
async function readLists<Answer extends { access?: PullRequestAccess }>(
  refs: readonly PullRequestRef[],
  ask: (
    provider: PullRequestProvider,
    refs: readonly ParsedPullRequestRef[],
    context: ProviderContext,
  ) => Promise<Answer[]>,
  unread: Answer,
): Promise<(Answer & { ref: PullRequestRef })[]> {
  const outcomes = await askProviders(refs, FILES_MAX_BUFFER, ask);
  return refs.map((ref, at) => {
    const outcome = outcomes[at];
    return typeof outcome === 'object' &&
      outcome !== null &&
      'answer' in outcome
      ? { ref, ...outcome.answer }
      : { ref, ...unread, ...missingOf(outcome) };
  });
}

export function readPullRequestChanges(
  refs: readonly PullRequestRef[],
): Promise<PullRequestChanges[]> {
  return readLists<ProviderChanges>(
    refs,
    (provider, live, context) => provider.readChanges(live, context),
    { changes: [], truncated: false, unavailableReason: FILES_UNREAD },
  );
}

/** A hosted pull request's commits, through the same CLIs and checks as its files. */
export function readPullRequestCommits(
  refs: readonly PullRequestRef[],
): Promise<PullRequestCommits[]> {
  return readLists<ProviderCommits>(
    refs,
    (provider, live, context) => provider.readCommits(live, context),
    { commits: [], truncated: false, unavailableReason: COMMITS_UNREAD },
  );
}
