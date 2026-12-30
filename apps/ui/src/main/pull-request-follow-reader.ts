import { z } from 'zod';

import type { PullRequestRef as ParsedPullRequestRef } from '../shared/pull-request-ref';
import {
  ACCOUNT_UNKNOWN,
  ACCOUNT_UNKNOWN_REASON,
  type AccountEnv,
  pullRequestAccounts,
  type ResolvedAccount,
} from './code-account-env';
import { type FollowTarget, followTargetOf } from './pull-requests';

export type FollowedCheckState =
  | 'passed'
  | 'failed'
  | 'optional-failed'
  | 'running'
  | 'cancelled'
  | 'skipped'
  | 'waits';

export interface FollowedCheck {
  id: string;
  name: string;
  url: string | null;
  required: boolean;
  state: FollowedCheckState;
}

/**
 * One reading of a followed pull request, with no text of any comment in it.
 *
 * TWIN PARSER: `PullRequestReadingSchema` in the daemon's `v1/agents/chat.types.ts`.
 */
export interface PullRequestReading {
  host: 'github' | 'gitlab';
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  author: string;
  viewer: string;
  createdAt: string;
  updatedAt: string;
  headSha: string;
  base: string;
  checks: {
    finished: boolean;
    complete: boolean;
    run: string | null;
    list: FollowedCheck[];
    waitsForPress: boolean;
    cancelled: boolean;
  };
  conflict: boolean | null;
}

/**
 * Why a pull request could not be read. `host` counts against its host,
 * `rate-limit` puts the host on hold, `unavailable` says nothing about either.
 */
export type FollowFailure =
  'pull-request' | 'host' | 'rate-limit' | 'unavailable';

export type FollowedAnswer =
  | { reading: PullRequestReading }
  | { reading: null; why: string; failure: FollowFailure };

/** Where a host's API lives, or why it is not to be asked. */
export type FollowLogin =
  { subfolder: string } | { why: string; failure: FollowFailure };

export const RATE_LIMIT_WAIT_MS = 15 * 60_000;
export const FAILING_WAIT_MS = 5 * 60_000;
const FAILURES_BEFORE_WAIT = 2;
const LOGIN_FRESH_MS = 60_000;

const NAME_MAX = 500;
const ID_MAX = 200;
const URL_MAX = 2_000;
const BASE_MAX = 500;
const LIST_MAX = 5_000;
const SHA_MAX = 100;
const WHY_MAX = 500;

const dateTime = z.iso.datetime({ offset: true });

/**
 * The reading within the daemon's own bounds, or null when it cannot be: one
 * refused field would cost every reading posted beside it.
 */
function bounded(reading: PullRequestReading): PullRequestReading | null {
  if (
    !dateTime.safeParse(reading.createdAt).success ||
    !dateTime.safeParse(reading.updatedAt).success ||
    reading.headSha === '' ||
    reading.headSha.length > SHA_MAX
  ) {
    return null;
  }
  return {
    ...reading,
    base: reading.base.slice(0, BASE_MAX),
    checks: {
      ...reading.checks,
      list: reading.checks.list.slice(0, LIST_MAX).map((check) => ({
        ...check,
        id: check.id.slice(0, ID_MAX),
        name: check.name.slice(0, NAME_MAX),
        url:
          check.url !== null && check.url.length <= URL_MAX ? check.url : null,
      })),
    },
  };
}

export interface FollowReaderDeps {
  target?: (
    kind: ParsedPullRequestRef['kind'],
    account: AccountEnv,
  ) => FollowTarget;
  account?: (url: string) => Promise<ResolvedAccount>;
  now?: () => number;
}

/** What is put on hold: a host, or one chosen account of it, which leaves the others going. */
function holdKey(host: string, account: AccountEnv): string {
  return account === null ? host : `${host}\n${account.GH_CONFIG_DIR ?? ''}`;
}

/**
 * Reads followed pull requests through the user's own `gh` and `glab`, and keeps
 * a host that refuses or fails on hold, each on its own.
 */
export class PullRequestFollowReader {
  private readonly heldUntil = new Map<string, number>();
  private readonly failures = new Map<string, number>();
  private readonly logins = new Map<
    string,
    { at: number; login: Promise<FollowLogin> }
  >();

  constructor(private readonly deps: FollowReaderDeps = {}) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  isHeld(host: string): boolean {
    return (this.heldUntil.get(host) ?? 0) > this.now();
  }

  /** What one pull request reads as now, or null while its host is on hold. */
  async read(ref: ParsedPullRequestRef): Promise<FollowedAnswer | null> {
    const resolved = await this.accountOf(ref);
    if (resolved === ACCOUNT_UNKNOWN) {
      return {
        reading: null,
        why: ACCOUNT_UNKNOWN_REASON,
        failure: 'unavailable',
      };
    }
    const account = resolved.env;
    const held = holdKey(ref.host, account);
    if (this.isHeld(held)) {
      return null;
    }
    const answer = await this.ask(ref, account).catch(
      (error: unknown): FollowedAnswer => ({
        reading: null,
        why: (error instanceof Error ? error.message : String(error)).slice(
          0,
          WHY_MAX,
        ),
        failure: 'host',
      }),
    );
    this.settle(held, answer);
    if (answer.reading === null) {
      return answer;
    }
    const reading = bounded(answer.reading);
    return reading === null
      ? {
          reading: null,
          why: 'the host answered with a pull request that cannot be read',
          failure: 'pull-request',
        }
      : { reading };
  }

  /** Followed as the account it was opened under: read by another it would count as somebody else's. */
  private async accountOf(ref: ParsedPullRequestRef): Promise<ResolvedAccount> {
    if (ref.kind !== 'github') {
      return { login: null, env: null };
    }
    const ask =
      this.deps.account ??
      (async (url) => (await pullRequestAccounts('author', [url]))[0]);
    return (await ask(ref.url)) ?? ACCOUNT_UNKNOWN;
  }

  private async ask(
    ref: ParsedPullRequestRef,
    account: AccountEnv,
  ): Promise<FollowedAnswer> {
    const target = (this.deps.target ?? followTargetOf)(ref.kind, account);
    if ('missing' in target) {
      return {
        reading: null,
        why: `${target.missing} is not installed`,
        failure: 'unavailable',
      };
    }
    const login = await this.loginOf(target, ref.host);
    return 'subfolder' in login
      ? target.provider.readFollowed(ref, { run: target.run }, login.subfolder)
      : { reading: null, ...login };
  }

  private async loginOf(
    { provider, run }: Extract<FollowTarget, { provider: unknown }>,
    host: string,
  ): Promise<FollowLogin> {
    if (provider.followLogin === undefined) {
      return { subfolder: '' };
    }
    const cached = this.logins.get(host);
    if (cached !== undefined && this.now() - cached.at < LOGIN_FRESH_MS) {
      return cached.login;
    }
    const login = provider.followLogin(host, { run });
    this.logins.set(host, { at: this.now(), login });
    const answer = await login;
    if ('failure' in answer && answer.failure === 'host') {
      this.logins.delete(host);
    }
    return answer;
  }

  private settle(host: string, answer: FollowedAnswer): void {
    if (answer.reading !== null || answer.failure === 'pull-request') {
      this.failures.delete(host);
    } else if (answer.failure === 'rate-limit') {
      this.heldUntil.set(host, this.now() + RATE_LIMIT_WAIT_MS);
    } else if (answer.failure === 'host') {
      const failed = (this.failures.get(host) ?? 0) + 1;
      if (failed >= FAILURES_BEFORE_WAIT) {
        this.failures.delete(host);
        this.heldUntil.set(host, this.now() + FAILING_WAIT_MS);
      } else {
        this.failures.set(host, failed);
      }
    }
  }
}
