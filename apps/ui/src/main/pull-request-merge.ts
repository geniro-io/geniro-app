import type {
  DaemonHandle,
  PullRequestMergeMethod,
  PullRequestMergeReading,
  PullRequestMergeRequest,
  PullRequestMergeResult,
  PullRequestRef,
} from '../shared/contracts';
import {
  pullRequestOutcomeKey,
  type PullRequestRef as ParsedPullRequestRef,
  pullRequestRefOf,
  pullRequestRepositoryKey,
} from '../shared/pull-request-ref';
import {
  ACCOUNT_UNKNOWN,
  ACCOUNT_UNKNOWN_REASON,
  pullRequestAccounts,
  type ResolvedAccount,
} from './code-account-env';
import { HERE } from './pull-request-fields';
import {
  githubMergeAnswer,
  githubMergeArgs,
  readGithubMerge,
} from './pull-request-merge-github';
import {
  gitlabMergeAnswer,
  gitlabMergeArgs,
  gitlabPathOf,
  readGitlabMerge,
} from './pull-request-merge-gitlab';
import {
  HOST_NAMES,
  type MergeAnswer,
  type MergeReading,
} from './pull-request-merge-reading';
import { mergeCliOf } from './pull-requests';

/** How long, and how often, main looks for a merge its host did not confirm. */
const CONFIRM_FOR_MS = 60_000;
const CONFIRM_EVERY_MS = 5_000;
const REPORT_TIMEOUT_MS = 10_000;

const HEAD_CHANGED = 'a new commit arrived on this branch, check it again';

export interface PullRequestMergerDeps {
  handle: () => DaemonHandle | null;
  /** The cards this merge may end are looked at now rather than at the watcher's next pass. */
  onMerged: () => void;
  lastMethod: (repository: string) => PullRequestMergeMethod | null;
  rememberMethod: (repository: string, method: PullRequestMergeMethod) => void;
  log: (message: string) => void;
  cli?: typeof mergeCliOf;
  account?: (url: string) => Promise<ResolvedAccount>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

/** What a merge did to the commits, as the thread's row says it. */
type Landed = {
  how: 'squashed' | 'merged' | 'rebased';
  base: string;
  skippedReview: boolean;
};

const refused = (
  reason: Extract<PullRequestMergeResult, { status: 'refused' }>['reason'],
  text: string,
): PullRequestMergeResult => ({ status: 'refused', reason, text });

const MERGE_ACCOUNT_UNKNOWN =
  'Geniro can’t tell which GitHub account to merge it with. Its projects may use different ones, or its thread is gone. Try again, or merge it on GitHub.';

function sentence(clause: string): string {
  return `${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;
}

/**
 * The app's only write to a host: it merges a pull request the user confirmed
 * in the merge dialog, at the commit that dialog showed, through the user's own
 * `gh` or `glab`. What it answers is what the host says afterwards, never the
 * command's exit code.
 */
export class PullRequestMerger {
  /** One merge a pull request: a second press, from any device, gets the first one's answer. */
  private readonly running = new Map<string, Promise<PullRequestMergeResult>>();
  /** Merges their hosts did not confirm yet, which are not to be sent a second time. */
  private readonly awaited = new Set<string>();

  constructor(private readonly deps: PullRequestMergerDeps) {}

  async read(ref: PullRequestRef): Promise<PullRequestMergeReading> {
    const parsed = pullRequestRefOf(ref);
    const key = pullRequestOutcomeKey(parsed);
    if (this.running.has(key) || this.awaited.has(key)) {
      return { unavailable: 'Geniro is already merging it.' };
    }
    const account = await this.accountOf(parsed.kind, ref.url);
    if (account === ACCOUNT_UNKNOWN) {
      return { unavailable: MERGE_ACCOUNT_UNKNOWN };
    }
    const cli = (this.deps.cli ?? mergeCliOf)(parsed.kind, account.env);
    if ('missing' in cli) {
      return { unavailable: `${cli.missing} is not installed on ${HERE}.` };
    }
    const reading = await this.look(parsed, cli.run);
    switch (reading.state) {
      case 'ready':
        return { ...reading.facts, account: account.login };
      case 'merged':
        return { unavailable: 'It is already merged.' };
      case 'merging':
        return {
          unavailable: `${HOST_NAMES[parsed.kind]} is merging it right now.`,
        };
      default:
        return { unavailable: sentence(reading.why) };
    }
  }

  async merge(
    request: PullRequestMergeRequest,
  ): Promise<PullRequestMergeResult> {
    const ref = pullRequestRefOf(request.ref);
    const key = pullRequestOutcomeKey(ref);
    const under = this.running.get(key);
    if (under !== undefined) {
      return under;
    }
    if (this.awaited.has(key)) {
      return { status: 'unknown' };
    }
    const attempt = this.attempt(ref, request).finally(() =>
      this.running.delete(key),
    );
    this.running.set(key, attempt);
    return attempt;
  }

  private async attempt(
    ref: ParsedPullRequestRef,
    request: PullRequestMergeRequest,
  ): Promise<PullRequestMergeResult> {
    const { headSha, base, choice, skipReview } = request;
    if (skipReview && ref.kind !== 'github') {
      return refused('blocked', 'GitLab lets nobody merge past a review');
    }
    const account = await this.accountOf(ref.kind, request.ref.url);
    if (account === ACCOUNT_UNKNOWN) {
      return refused('failed', ACCOUNT_UNKNOWN_REASON);
    }
    if (account.login !== request.account) {
      return refused(
        'blocked',
        account.login === null
          ? 'its project’s GitHub account changed, check it again'
          : `its project uses ${account.login} now, check it again`,
      );
    }
    const cli = (this.deps.cli ?? mergeCliOf)(ref.kind, account.env);
    if ('missing' in cli) {
      return refused('failed', `${cli.missing} is not installed on ${HERE}`);
    }
    const before = await this.look(ref, cli.run);
    if (before.state === 'merged') {
      return { status: 'merged' };
    }
    if (before.state === 'merging') {
      return { status: 'unknown' };
    }
    if (before.state !== 'ready') {
      return before.state === 'held' &&
        before.headSha !== null &&
        before.headSha !== headSha
        ? refused('head-changed', HEAD_CHANGED)
        : refused(before.reason, before.why);
    }
    const { facts } = before;
    if (facts.headSha !== headSha) {
      return refused('head-changed', HEAD_CHANGED);
    }
    if (facts.base !== base) {
      return refused('blocked', 'its target branch changed, check it again');
    }
    if (facts.skipReview !== skipReview) {
      return refused(
        'blocked',
        facts.skipReview
          ? 'it needs an approving review now, check it again'
          : 'it no longer needs a review, check it again',
      );
    }
    let args: string[];
    let landed: Landed;
    if (ref.kind === 'github') {
      const method = facts.methods.find(
        (allowed) => 'method' in choice && allowed === choice.method,
      );
      if (method === undefined) {
        return refused(
          'blocked',
          'this branch no longer allows that way of merging',
        );
      }
      args = githubMergeArgs(ref, { method, headSha, skipReview });
      landed = {
        how: (
          { squash: 'squashed', merge: 'merged', rebase: 'rebased' } as const
        )[method],
        base: facts.base,
        skippedReview: skipReview,
      };
    } else {
      const target = await gitlabPathOf(ref, cli.run);
      const wanted = 'squash' in choice && choice.squash;
      if (!('path' in target) || facts.project === null) {
        return refused('failed', 'GitLab did not answer');
      }
      const set = facts.project.squash;
      if (set && !wanted) {
        return refused(
          'blocked',
          'its commits would be squashed now, check it again',
        );
      }
      if (wanted && !set && !facts.project.mayTurnSquashOn) {
        return refused('blocked', 'this project no longer allows squashing');
      }
      args = gitlabMergeArgs(ref, target.path, {
        headSha,
        squash: wanted && !set,
      });
      landed = {
        how: wanted ? 'squashed' : 'merged',
        base: facts.base,
        skippedReview: false,
      };
    }
    const result = await cli.write(args);
    const answer = (
      ref.kind === 'github' ? githubMergeAnswer : gitlabMergeAnswer
    )(result);
    const after = await this.look(ref, cli.run);
    if (after.state === 'merged') {
      this.report(request, landed);
      return { status: 'merged' };
    }
    if (answer.kind !== 'refused' || after.state === 'merging') {
      void this.confirm(ref, cli.run, request, landed);
      return { status: 'unknown' };
    }
    return refusalOf(answer, after, headSha);
  }

  /** A merge is made as the account the projects of the threads that opened it use now, or not at all. */
  private async accountOf(
    kind: ParsedPullRequestRef['kind'],
    url: string,
  ): Promise<ResolvedAccount> {
    if (kind !== 'github') {
      return { login: null, env: null };
    }
    const ask =
      this.deps.account ??
      (async (asked) => (await pullRequestAccounts('merge', [asked]))[0]);
    return (await ask(url)) ?? ACCOUNT_UNKNOWN;
  }

  private look(
    ref: ParsedPullRequestRef,
    run: Parameters<typeof readGithubMerge>[1],
  ): Promise<MergeReading> {
    const now = (this.deps.now ?? Date.now)();
    return ref.kind === 'github'
      ? readGithubMerge(
          ref,
          run,
          now,
          this.deps.lastMethod(pullRequestRepositoryKey(ref)),
        )
      : readGitlabMerge(ref, run, now);
  }

  /** A merge the host did not confirm at once is told of the moment it does. */
  private async confirm(
    ref: ParsedPullRequestRef,
    run: Parameters<typeof readGithubMerge>[1],
    request: PullRequestMergeRequest,
    landed: Landed,
  ): Promise<void> {
    const key = pullRequestOutcomeKey(ref);
    this.awaited.add(key);
    for (let at = 0; at < CONFIRM_FOR_MS; at += CONFIRM_EVERY_MS) {
      await (this.deps.wait ?? unrefWait)(CONFIRM_EVERY_MS);
      if ((await this.look(ref, run)).state === 'merged') {
        this.report(request, landed);
        break;
      }
    }
    this.awaited.delete(key);
  }

  private report(
    { runId, ref, choice }: PullRequestMergeRequest,
    landed: Landed,
  ): void {
    this.deps.onMerged();
    if ('method' in choice) {
      this.deps.rememberMethod(
        pullRequestRepositoryKey(pullRequestRefOf(ref)),
        choice.method,
      );
    }
    void this.tellDaemon({ runId, url: ref.url, ...landed }).catch(
      (error: unknown) =>
        this.deps.log(
          `the merge of ${ref.url} was not written into its thread: ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
  }

  private async tellDaemon(body: unknown): Promise<void> {
    const handle = this.deps.handle();
    if (handle === null) {
      throw new Error('no daemon is running');
    }
    const answer = await fetch(
      `http://${handle.host}:${handle.port}/v1/pull-requests/follows/merged`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${handle.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
      },
    );
    if (!answer.ok) {
      throw new Error(`the daemon answered ${answer.status}`);
    }
  }
}

function unrefWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}

function refusalOf(
  answer: Extract<MergeAnswer, { kind: 'refused' }>,
  after: MergeReading,
  headSha: string,
): PullRequestMergeResult {
  const now =
    after.state === 'ready'
      ? after.facts.headSha
      : after.state === 'held'
        ? after.headSha
        : null;
  if (answer.reason === 'head-changed' || (now !== null && now !== headSha)) {
    return refused('head-changed', HEAD_CHANGED);
  }
  if (answer.reason !== 'failed' && answer.text !== null) {
    return refused(answer.reason, answer.text);
  }
  return after.state === 'held'
    ? refused(after.reason, after.why)
    : refused('failed', answer.text ?? 'it can’t be merged right now');
}
