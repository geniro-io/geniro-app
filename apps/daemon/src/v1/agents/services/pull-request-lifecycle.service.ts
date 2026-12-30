import { homedir } from 'node:os';

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import {
  GH_COMMAND_RUNNER,
  type GhCommandRunner,
  GLAB_COMMAND_RUNNER,
  type GlabCommandRunner,
  type PullRequestLifecycleRead,
  type PullRequestLifecycleUnavailable,
} from '../chat.types';
import { codeAccountEnv } from '../utils/code-account-env';
import { asArray, asRecord, asString } from '../utils/json-util';
import type { ManagedCommandResult } from '../utils/managed-command';
import { pullRequestOutcomeKey } from '../utils/pull-request-capture';
import {
  LIFECYCLE_PAGE,
  MERGE_REQUEST_LIFECYCLE_QUERY,
  mergeRequestNodeOf,
  parseMergeRequestLifecycle,
  parsePullRequestLifecycle,
  PULL_REQUEST_LIFECYCLE_QUERY,
  pullRequestNodeOf,
} from '../utils/pull-request-lifecycle';
import {
  type PullRequestIdentity,
  type PullRequestRef,
  pullRequestRefOf,
} from '../utils/pull-request-ref';
import { CodeAccountService, LOGIN_UNKNOWN } from './code-account.service';

/** One `gh api` call is a round trip to GitHub; a large timeline answers in seconds. */
export const GH_QUERY_TIMEOUT_MS = 30_000;

/** How long an open pull request's reading is served without asking GitHub again. */
export const OPEN_LIFECYCLE_TTL_MS = 10 * 60_000;

/** How long a "gh is missing or signed out" answer stands, so a read of many does not ask for each. */
const UNAVAILABLE_TTL_MS = 60_000;

export const LIFECYCLE_READ_CONCURRENCY = 8;

/** A call is not started with less of the read's time than this left: it could not finish. */
export const MIN_GH_TIMEOUT_MS = 5_000;

/** At most this many pages of a branch's Actions runs, LIFECYCLE_PAGE each. */
const ACTIONS_RUN_PAGES = 3;

const MAX_CACHED = 500;

const MAX_GH_OUTPUT_CHARS = 4 * 1024 * 1024;

const ACTIONS_RUN_FIELDS =
  '{total_count, workflow_runs: [.workflow_runs[] | {created_at, head_sha, event, conclusion, name, path, pull_requests: [.pull_requests[] | {number}]}]}';

export type PullRequestAddress = PullRequestIdentity;

interface Cached {
  read: PullRequestLifecycleRead;
  at: number;
}

function unavailable(
  reason: PullRequestLifecycleUnavailable,
): PullRequestLifecycleRead {
  return { unavailable: reason };
}

type GlabHosts =
  | { hosts: Map<string, { subfolder: string }> }
  | { unavailable: PullRequestLifecycleUnavailable };

/** A self-hosted GitLab under a subfolder names projects without it. */
function withoutSubfolder(path: string, subfolder: string): string {
  const prefix = subfolder.replace(/^\/+|\/+$/g, '');
  return prefix !== '' && path.startsWith(`${prefix}/`)
    ? path.slice(prefix.length + 1)
    : path;
}

function jsonOf(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

/** Why `gh` (or `glab`) gave no pull request, from its own words. */
export function failureOf(
  result: ManagedCommandResult,
  cli: 'gh' | 'glab' = 'gh',
): PullRequestLifecycleUnavailable {
  if (result.spawnError !== undefined) {
    return cli === 'glab' ? 'glab-missing' : 'gh-missing';
  }
  if (result.timedOut) {
    return 'timed-out';
  }
  const said = `${result.stderr}\n${result.stdout}`.toLowerCase();
  if (cli === 'glab') {
    if (/glab auth login|\b401\b|not signed in|no token/.test(said)) {
      return 'glab-signed-out';
    }
    if (/404 project not found|\b404\b|not found/.test(said)) {
      return 'not-found';
    }
    return 'unreadable';
  }
  if (
    /gh auth login|not logged in|bad credentials|http 401|requires authentication/.test(
      said,
    )
  ) {
    return 'gh-signed-out';
  }
  if (/could not resolve to a|not found|http 404/.test(said)) {
    return 'not-found';
  }
  return 'unreadable';
}

/** A read that ran out of its time before it could ask, or while it asked. */
class ReadBudgetSpent extends Error {}

/**
 * A pull request's life on GitHub, read through the user's own `gh` for an
 * analysis of the runs that recorded it
 * (`.claude/rules/network-constraints.md`, item 1): one GraphQL query for its timeline, review threads and
 * changes-requested reviews, and its branch's Actions runs, which keep every
 * push a later rebase rewrote away. Never stored: kept in memory per pull
 * request with the head sha it was read at — a merged or closed one for the
 * daemon's life, an open one for {@link OPEN_LIFECYCLE_TTL_MS}. Never throws:
 * every failure is `unavailable` with its reason.
 */
@Injectable()
export class PullRequestLifecycleService {
  private readonly logger = new Logger(PullRequestLifecycleService.name);
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<
    string,
    Promise<PullRequestLifecycleRead>
  >();

  private glabHosts: { at: number; hosts: Promise<GlabHosts> } | null = null;

  constructor(
    @Inject(GH_COMMAND_RUNNER) private readonly run: GhCommandRunner,
    @Inject(GLAB_COMMAND_RUNNER) private readonly runGlab: GlabCommandRunner,
    /** Whose GitHub account reads it. Optional for the positional specs. */
    @Optional() private readonly codeAccounts?: CodeAccountService,
  ) {}

  private now(): number {
    return Date.now();
  }

  /**
   * Each pull request's reading, at most {@link LIFECYCLE_READ_CONCURRENCY}
   * asked at once, no `gh` call outlasting `deadline` (the instant the whole
   * read must be over, set by whoever started the read): a pull request not
   * read by then answers `read-budget-spent` unless a reading is cached.
   */
  async readMany(
    refs: readonly PullRequestAddress[],
    deadline: number,
  ): Promise<Map<string, PullRequestLifecycleRead>> {
    const unique = new Map<string, PullRequestAddress>();
    for (const ref of refs) {
      unique.set(pullRequestOutcomeKey(ref), ref);
    }
    const queue = [...unique.entries()];
    const reads = new Map<string, PullRequestLifecycleRead>();
    const worker = async (): Promise<void> => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [key, ref] = next;
        reads.set(key, await this.read(ref, deadline));
      }
    };
    await Promise.all(
      Array.from({ length: LIFECYCLE_READ_CONCURRENCY }, worker),
    );
    return reads;
  }

  /** `deadline`, when given, bounds every `gh` call of a read it starts and ends it as `read-budget-spent` when it passes; a read already running is joined up to that same deadline. */
  async read(
    ref: PullRequestAddress,
    deadline = Infinity,
  ): Promise<PullRequestLifecycleRead> {
    let login: string | null | typeof LOGIN_UNKNOWN;
    try {
      login =
        (await this.codeAccounts?.loginOfPullRequest(
          pullRequestRefOf(ref),
          'project',
        )) ?? null;
    } catch {
      login = LOGIN_UNKNOWN;
    }
    if (login === LOGIN_UNKNOWN) {
      return unavailable('unreadable');
    }
    // What one account may not see, another may.
    const key = `${pullRequestOutcomeKey(ref)}\n${login ?? ''}`;
    const cached = this.fresh(key);
    if (cached !== null) {
      return cached;
    }
    const running = this.inFlight.get(key);
    if (running !== undefined) {
      return this.joined(running, deadline);
    }
    if (deadline - this.now() < MIN_GH_TIMEOUT_MS) {
      return unavailable('read-budget-spent');
    }
    const reading = this.fetch(ref, login, deadline)
      .catch((error: unknown) => {
        if (error instanceof ReadBudgetSpent) {
          return unavailable('read-budget-spent');
        }
        this.logger.warn(
          `pull request ${key} could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
        return unavailable('unreadable');
      })
      .then((read) => {
        this.remember(key, read);
        return read;
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, reading);
    return reading;
  }

  /** A read already running, as a caller with `deadline` sees it: `read-budget-spent` once that passes first. */
  private joined(
    running: Promise<PullRequestLifecycleRead>,
    deadline: number,
  ): Promise<PullRequestLifecycleRead> {
    if (deadline === Infinity) {
      return running;
    }
    const left = deadline - this.now();
    if (left <= 0) {
      return Promise.resolve(unavailable('read-budget-spent'));
    }
    return new Promise((resolve) => {
      const timer = setTimeout(
        () => resolve(unavailable('read-budget-spent')),
        left,
      );
      void running.then((read) => {
        clearTimeout(timer);
        resolve(read);
      });
    });
  }

  private fresh(key: string): PullRequestLifecycleRead | null {
    const cached = this.cache.get(key);
    if (cached === undefined) {
      return null;
    }
    const age = this.now() - cached.at;
    const read = cached.read;
    const stands =
      'lifecycle' in read
        ? read.lifecycle.state !== 'open' || age < OPEN_LIFECYCLE_TTL_MS
        : read.unavailable === 'not-found'
          ? age < OPEN_LIFECYCLE_TTL_MS
          : age < UNAVAILABLE_TTL_MS;
    return stands ? read : null;
  }

  private remember(key: string, read: PullRequestLifecycleRead): void {
    if (
      'unavailable' in read &&
      (read.unavailable === 'timed-out' ||
        read.unavailable === 'unreadable' ||
        read.unavailable === 'read-budget-spent')
    ) {
      return;
    }
    this.cache.delete(key);
    this.cache.set(key, { read, at: this.now() });
    for (const oldest of this.cache.keys()) {
      if (this.cache.size <= MAX_CACHED) {
        break;
      }
      this.cache.delete(oldest);
    }
  }

  private async gh(
    login: string | null,
    args: string[],
    label: string,
    deadline: number,
  ): Promise<ManagedCommandResult> {
    const env = codeAccountEnv(
      (await this.codeAccounts?.ofLogin(login)) ?? null,
    );
    return this.runCli(
      (command) => this.run({ ...command, env }),
      args,
      label,
      deadline,
    );
  }

  private async runCli(
    run: GhCommandRunner,
    args: string[],
    label: string,
    deadline: number,
  ): Promise<ManagedCommandResult> {
    const left = deadline - this.now();
    if (left < MIN_GH_TIMEOUT_MS) {
      throw new ReadBudgetSpent();
    }
    const result = await run({
      label,
      args,
      timeoutMs: Math.min(GH_QUERY_TIMEOUT_MS, left),
      cwd: homedir(),
      maxOutputChars: MAX_GH_OUTPUT_CHARS,
      endGroupOnExit: true,
    });
    if (result.timedOut && left < GH_QUERY_TIMEOUT_MS) {
      throw new ReadBudgetSpent();
    }
    return result;
  }

  private async fetch(
    address: PullRequestAddress,
    login: string | null,
    deadline: number,
  ): Promise<PullRequestLifecycleRead> {
    const ref = pullRequestRefOf(address);
    if (ref.kind === 'gitlab') {
      return this.fetchMergeRequest(ref, deadline);
    }
    const result = await this.gh(
      login,
      [
        'api',
        'graphql',
        '-f',
        `query=${PULL_REQUEST_LIFECYCLE_QUERY}`,
        '-f',
        `owner=${ref.owner}`,
        '-f',
        `name=${ref.repo}`,
        '-F',
        `number=${ref.number}`,
      ],
      'pr-lifecycle:graphql',
      deadline,
    );
    const answer = jsonOf(result.stdout);
    const node = pullRequestNodeOf(answer);
    if (node === null) {
      return unavailable(failureOf(result));
    }
    const headRef =
      typeof node.headRefName === 'string' ? node.headRefName : '';
    const actionsPages =
      headRef === ''
        ? null
        : await this.actionsRuns(ref, login, headRef, deadline);
    const lifecycle = parsePullRequestLifecycle(
      answer,
      actionsPages,
      ref.number,
    );
    return lifecycle === null ? unavailable('unreadable') : { lifecycle };
  }

  private async fetchMergeRequest(
    ref: PullRequestRef,
    deadline: number,
  ): Promise<PullRequestLifecycleRead> {
    const hosts = await this.signedInGlabHosts(deadline);
    if ('unavailable' in hosts) {
      return unavailable(hosts.unavailable);
    }
    const signedIn = hosts.hosts.get(ref.host);
    if (signedIn === undefined) {
      return unavailable('glab-signed-out');
    }
    const result = await this.runCli(
      this.runGlab,
      [
        'api',
        '--hostname',
        ref.host,
        'graphql',
        '-f',
        `query=${MERGE_REQUEST_LIFECYCLE_QUERY}`,
        '-f',
        `path=${withoutSubfolder(ref.path, signedIn.subfolder)}`,
        '-f',
        `iid=${ref.number}`,
      ],
      'mr-lifecycle:graphql',
      deadline,
    );
    const answer = jsonOf(result.stdout);
    const node = mergeRequestNodeOf(answer);
    if (!('found' in node)) {
      return unavailable(
        node.missing ? 'not-found' : failureOf(result, 'glab'),
      );
    }
    const lifecycle = parseMergeRequestLifecycle(answer);
    return lifecycle === null ? unavailable('unreadable') : { lifecycle };
  }

  /** The hosts `glab` is signed in to, asked once a minute however many merge requests are read. */
  private signedInGlabHosts(deadline: number): Promise<GlabHosts> {
    if (
      this.glabHosts !== null &&
      this.now() - this.glabHosts.at < UNAVAILABLE_TTL_MS
    ) {
      return this.glabHosts.hosts;
    }
    const hosts = this.readGlabHosts(deadline);
    const entry = { at: this.now(), hosts };
    this.glabHosts = entry;
    const forget = (): void => {
      if (this.glabHosts === entry) {
        this.glabHosts = null;
      }
    };
    hosts.then((read) => {
      if (
        'unavailable' in read &&
        (read.unavailable === 'timed-out' || read.unavailable === 'unreadable')
      ) {
        forget();
      }
    }, forget);
    return hosts;
  }

  private async readGlabHosts(deadline: number): Promise<GlabHosts> {
    const result = await this.runCli(
      this.runGlab,
      ['auth', 'status', '--all', '--output', 'json'],
      'mr-lifecycle:auth',
      deadline,
    );
    const answer = asRecord(jsonOf(result.stdout));
    if (!Array.isArray(answer?.hosts)) {
      const reason = failureOf(result, 'glab');
      return { unavailable: reason === 'not-found' ? 'unreadable' : reason };
    }
    const listed = asArray(answer.hosts);
    const hosts = new Map<string, { subfolder: string }>();
    for (const entry of listed) {
      const host = asRecord(entry);
      const name = asString(host?.host);
      if (host?.state === 'success' && name !== null) {
        hosts.set(name.toLowerCase(), {
          subfolder: asString(host.subfolder) ?? '',
        });
      }
    }
    return { hosts };
  }

  /** The branch's Actions runs page by page, or null when they could not be listed. */
  private async actionsRuns(
    ref: PullRequestAddress,
    login: string | null,
    branch: string,
    deadline: number,
  ): Promise<unknown[] | null> {
    const pages: unknown[] = [];
    for (let page = 1; page <= ACTIONS_RUN_PAGES; page += 1) {
      const result = await this.gh(
        login,
        [
          'api',
          `repos/${ref.owner}/${ref.repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=${LIFECYCLE_PAGE}&page=${page}`,
          '--jq',
          ACTIONS_RUN_FIELDS,
        ],
        'pr-lifecycle:actions',
        deadline,
      );
      const listing = result.code === 0 ? jsonOf(result.stdout) : null;
      const runs =
        typeof listing === 'object' && listing !== null
          ? (listing as { workflow_runs?: unknown }).workflow_runs
          : undefined;
      if (!Array.isArray(runs)) {
        return page === 1 ? null : pages;
      }
      pages.push(listing);
      if (runs.length < LIFECYCLE_PAGE) {
        break;
      }
    }
    return pages;
  }
}
