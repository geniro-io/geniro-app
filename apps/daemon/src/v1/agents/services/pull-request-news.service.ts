import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { fixStateOf } from '../../pull-requests/utils/fix-state';
import type { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';
import type { Run } from '../../runs/entity/run.entity';
import {
  type HostRowWire,
  PULL_REQUEST_MAX_TRIES,
  type PullRequestFixConfig,
  type PullRequestFixState,
  type PullRequestFollowView,
  type RunPullRequestFix,
} from '../chat.types';
import { PullRequestFollowDao } from '../dao/pull-request-follow.dao';
import { RunDao } from '../dao/run.dao';
import { readStringList } from '../utils/json-util';
import { KeyedChain } from '../utils/keyed-chain';
import { readRunPullRequests } from '../utils/pull-request-capture';
import { chatFixOf, type FixChoice } from '../utils/pull-request-fix';
import {
  checkName,
  greenIsNews,
  type PullRequestFindings,
  type PullRequestNews,
  pullRequestNewsDelivery,
} from '../utils/pull-request-news-text';
import {
  parsePullRequestUrl,
  pullRequestLabel,
  pullRequestOutcomeKey,
} from '../utils/pull-request-ref';
import { AgentEventBus } from './agent-events.bus';
import { ApprovalRegistry } from './approval-registry';
import { NotifyBroker } from './notify.broker';

/** Long ago: when a pull request geniro keeps no record of was opened. */
const UNKNOWN_TIME = new Date(0).toISOString();

const WRITES = 'follows';

export interface PendingNews {
  key: string;
  found: PullRequestFindings;
}

/** What one turn carries: the words for its prompt, the row that records them, and whose news it is. */
export interface TakenPullRequestNews {
  prompt: string;
  row: HostRowWire;
  told: {
    followId: string;
    key: string;
    sha: string;
    names: string[];
    green: boolean;
  }[];
}

type FixedRun = Pick<
  Run,
  'id' | 'pullRequests' | 'pullRequestFix' | 'pullRequestFixAt'
>;

export function chatChoiceOf(
  run: Pick<Run, 'pullRequestFix' | 'pullRequestFixAt'>,
): FixChoice {
  return {
    choice: run.pullRequestFix ?? null,
    at: run.pullRequestFixAt ?? null,
  };
}

export function toldNamesOf(
  follow: Pick<PullRequestFollow, 'toldNames'>,
): string[] {
  return readStringList(follow.toldNames);
}

/** What a person's act puts back: the count, and every call geniro held back or already made. */
export const PERSON_ACTED = {
  tries: 0,
  toldNames: null,
  startFailures: 0,
  dismissedKey: null,
  unattendedKey: null,
} satisfies Partial<PullRequestFollow>;

/**
 * What geniro owes a thread about the pull requests it opened, and how a turn
 * takes it: the durable record says which news is owed, this service holds its
 * text in memory only, and a turn's prompt picks it up as it does the messages
 * of other threads. Deciding what is news, and opening a turn for it, is
 * `PullRequestFollowService`'s; this one sits in `v1/agents` because every turn
 * drains it here. Writes are serialized.
 */
@Injectable()
export class PullRequestNewsService {
  private readonly logger = new Logger(PullRequestNewsService.name);
  private readonly writes = new KeyedChain();
  private config: PullRequestFixConfig | null = null;
  private homeOf: (runId: string) => PullRequestFixConfig | null = () => null;
  private readonly configListeners = new Set<() => void>();
  private readonly homeListeners = new Set<() => void>();
  private readonly pending = new Map<string, PendingNews>();
  private opened: Promise<Map<string, Set<string>>> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly follows: PullRequestFollowDao,
    private readonly runDao: RunDao,
    private readonly bus: AgentEventBus,
    private readonly notify: NotifyBroker,
    approvals: ApprovalRegistry,
  ) {
    approvals.onAnswered((runId) => void this.personActed(runId));
  }

  write<T>(work: () => Promise<T>): Promise<T> {
    return this.writes.run(WRITES, work);
  }

  /** The general switch as Electron main last pushed it; null until it did, and nothing is sent. */
  fixConfig(): PullRequestFixConfig | null {
    return this.config;
  }

  setFixConfig(config: PullRequestFixConfig): void {
    this.config = config;
    for (const listener of this.configListeners) {
      listener();
    }
  }

  onFixConfig(listener: () => void): () => void {
    this.configListeners.add(listener);
    return () => {
      this.configListeners.delete(listener);
    };
  }

  /** A chat of a Mac goes by that Mac's switch, not by this Geniro's. */
  useHomes(homeOf: (runId: string) => PullRequestFixConfig | null): void {
    this.homeOf = homeOf;
  }

  homesSwitched(): void {
    for (const listener of this.homeListeners) {
      listener();
    }
  }

  onHomesSwitched(listener: () => void): void {
    this.homeListeners.add(listener);
  }

  /** The general switch a chat goes by. */
  fixConfigOf(runId: string): PullRequestFixConfig | null {
    return this.homeOf(runId) ?? this.config;
  }

  /** What a thread's own switch shows; before the first push the general one reads as on, its default. */
  chatFix(
    run: Pick<Run, 'id' | 'pullRequestFix' | 'pullRequestFixAt'>,
  ): RunPullRequestFix {
    return chatFixOf(
      chatChoiceOf(run),
      this.fixConfigOf(run.id) ?? { autoFix: true, offSince: null },
    );
  }

  fixOf(
    follow: Pick<PullRequestFollow, 'fix' | 'fixAt' | 'openedAt'> | null,
    run: Pick<Run, 'id' | 'pullRequestFix' | 'pullRequestFixAt'>,
  ): PullRequestFixState {
    return fixStateOf(
      {
        choice: follow?.fix ?? null,
        at: follow?.fixAt ?? null,
        openedAt: follow?.openedAt ?? UNKNOWN_TIME,
      },
      chatChoiceOf(run),
      this.fixConfigOf(run.id) ?? {
        autoFix: true,
        offSince: null,
        followSince: UNKNOWN_TIME,
      },
    );
  }

  hold(followId: string, news: PendingNews | null): void {
    if (news === null) {
      this.pending.delete(followId);
    } else {
      this.pending.set(followId, news);
    }
  }

  /**
   * What one turn takes. Marked owed under a delivery id first, so a daemon
   * that stops before {@link markTold} finds by that id whether the row was
   * written.
   */
  async takeForTurn(runId: string): Promise<TakenPullRequestNews | null> {
    if (this.config === null || this.pending.size === 0) {
      return null;
    }
    return this.write(async () => {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      const news: PullRequestNews[] = [];
      const told: TakenPullRequestNews['told'] = [];
      for (const follow of run === null
        ? []
        : await this.follows.receivedBy(runId, em)) {
        const pending = this.pending.get(follow.id);
        const ref = parsePullRequestUrl(follow.url);
        if (
          run === null ||
          pending === undefined ||
          ref === null ||
          !this.mayBeTold(follow, run, pending)
        ) {
          continue;
        }
        const delivery = follow.delivery ?? randomUUID();
        const { key, found } = pending;
        const green = found.green !== null;
        await this.follows.patch(
          follow.id,
          {
            phase: 'owed',
            delivery,
            ...(found.green === null || follow.greenSha === found.sha
              ? {}
              : {
                  greenPassed:
                    found.green.skipped > 0 ? found.green.passed : null,
                }),
          },
          em,
        );
        news.push({
          ...found,
          key,
          delivery,
          label: pullRequestLabel(ref),
          url: follow.url,
          try: green ? 0 : follow.tries + 1,
          maxTries:
            !green && this.fixOf(follow, run).on
              ? PULL_REQUEST_MAX_TRIES
              : null,
        });
        told.push({
          followId: follow.id,
          key,
          sha: found.sha,
          names: found.failed.map((check) => checkName(check.name)),
          green,
        });
      }
      return news.length === 0
        ? null
        : { ...pullRequestNewsDelivery(news), told };
    });
  }

  private mayBeTold(
    follow: PullRequestFollow,
    run: FixedRun,
    pending: PendingNews,
  ): boolean {
    if (pending.found.sha !== follow.headSha) {
      return false;
    }
    if (pending.found.green !== null) {
      return this.fixOf(follow, run).on && greenIsNews(follow, pending.found);
    }
    if (follow.sendNow) {
      return follow.phase === 'owed' || follow.phase === 'waiting';
    }
    return (
      this.fixOf(follow, run).on &&
      pending.key !== follow.toldKey &&
      follow.tries < PULL_REQUEST_MAX_TRIES &&
      (follow.phase === 'owed' ||
        (follow.phase === 'waiting' && follow.waitsFor !== 'agent_watches'))
    );
  }

  /** The agent has it: trouble is a try, whatever comes of it. Called once its row is written. */
  async markTold(runId: string, taken: TakenPullRequestNews): Promise<void> {
    await this.write(async () => {
      const em = this.em.fork();
      const now = new Date().toISOString();
      const records = new Map(
        (
          await this.follows.byIds(
            taken.told.map((entry) => entry.followId),
            em,
          )
        ).map((follow) => [follow.id, follow]),
      );
      for (const { followId, key, sha, names, green } of taken.told) {
        const follow = records.get(followId);
        if (follow === undefined) {
          continue;
        }
        this.pending.delete(followId);
        await this.follows.patch(
          followId,
          green
            ? greenPatch(follow, sha)
            : toldPatch(follow.tries, { key, sha, names, at: now }),
          em,
        );
      }
    });
    await this.announce(runId);
  }

  /**
   * A person did something in this thread, so the count of every pull request
   * it opened starts again and geniro's own flags about them come down. Called
   * only where the user acted, never for an autopilot, a schedule, another
   * agent or geniro itself. Never throws: it stands inside the user's own send.
   */
  async personActed(runId: string): Promise<void> {
    try {
      const touched = await this.write(async () => {
        const em = this.em.fork();
        const run = await this.runDao.getById(runId, em);
        const follows =
          run === null ? [] : await this.follows.byKeys(prKeysOf(run), em);
        const open = follows.filter((follow) => follow.phase !== 'ended');
        const now = new Date().toISOString();
        for (const follow of open) {
          await this.follows.patch(
            follow.id,
            {
              ...PERSON_ACTED,
              personAt: now,
              nextReadAt: now,
              flagSeq: null,
              flagKey: null,
              ...(follow.phase === 'needs_user'
                ? {
                    phase: this.pending.has(follow.id) ? 'waiting' : 'watching',
                    needsUser: null,
                  }
                : {}),
            },
            em,
          );
        }
        return open;
      });
      for (const follow of touched) {
        await this.lowerFlag(follow);
      }
      if (touched.length > 0) {
        await this.announceAll(touched.map((follow) => follow.prKey));
      }
    } catch (err) {
      this.logger.error(
        `run ${runId} could not start its pull requests' tries again: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async lowerFlag(
    follow: Pick<PullRequestFollow, 'runId' | 'flagSeq'>,
  ): Promise<void> {
    if (follow.flagSeq !== null) {
      await this.notify.clear(follow.runId, follow.flagSeq, 'resolved');
    }
  }

  /** Every pull request the run opened, as its screens draw what geniro does about it. */
  async viewsOf(run: FixedRun): Promise<PullRequestFollowView[]> {
    const opened = readRunPullRequests(run.pullRequests);
    const records = new Map(
      (await this.follows.byKeys(prKeysOf(run))).map((follow) => [
        follow.prKey,
        follow,
      ]),
    );
    return opened.map((pullRequest) => {
      const follow = records.get(pullRequestOutcomeKey(pullRequest)) ?? null;
      // A press reads as on its way until a reading says what it waits for.
      const pressed = follow?.sendNow === true && follow.waitsFor === null;
      return {
        id: follow?.id ?? null,
        url: pullRequest.url,
        headSha: follow?.headSha ?? null,
        toldSha: follow?.toldSha ?? null,
        phase: pressed ? 'owed' : (follow?.phase ?? 'watching'),
        waitsFor: follow?.waitsFor ?? null,
        needsUser: follow?.needsUser ?? null,
        problem: follow?.problem ?? null,
        tries: follow?.tries ?? 0,
        maxTries: PULL_REQUEST_MAX_TRIES,
        fix: this.fixOf(follow, run),
        elsewhere: follow !== null && follow.runId !== run.id,
      };
    });
  }

  /** Tell every client what this thread's pull requests stand at, unless it is shelved. */
  async announce(runId: string): Promise<void> {
    const [run] = await this.runDao.pullRequestReceivers(
      [runId],
      this.em.fork(),
    );
    if (run === undefined || run.archivedAt !== null) {
      return;
    }
    this.bus.publishRunStatus({
      runId,
      status: null,
      pullRequestFollows: await this.viewsOf(run),
      pullRequestFix: this.chatFix(run),
    });
  }

  /** {@link announce} for every thread that opened one of these pull requests. */
  async announceAll(prKeys: Iterable<string>): Promise<void> {
    const openers = await this.openers();
    const runIds = new Set(
      [...new Set(prKeys)].flatMap((key) => [...(openers.get(key) ?? [])]),
    );
    for (const runId of runIds) {
      await this.announce(runId);
    }
  }

  /**
   * Which threads opened each pull request, read once and then kept by
   * {@link noteOpened} and {@link forgetRun}: the runs' rows are too large to
   * search for one.
   */
  openers(): Promise<Map<string, Set<string>>> {
    this.opened ??= this.runDao.pullRequestsOfAll(this.em.fork()).then(
      (runs) => {
        const openers = new Map<string, Set<string>>();
        for (const run of runs) {
          for (const key of prKeysOf(run)) {
            openers.set(key, (openers.get(key) ?? new Set()).add(run.id));
          }
        }
        return openers;
      },
      (err: unknown) => {
        this.opened = null;
        throw err;
      },
    );
    return this.opened;
  }

  async noteOpened(runId: string, prKey: string): Promise<void> {
    const openers = await this.openers();
    openers.set(prKey, (openers.get(prKey) ?? new Set()).add(runId));
  }

  /** The keys of the pull requests a deleted run opened, which no longer name it. */
  async forgetRun(runId: string): Promise<string[]> {
    const openers = await this.openers();
    const keys = [...openers].flatMap(([key, runIds]) =>
      runIds.delete(runId) ? [key] : [],
    );
    for (const key of keys) {
      if (openers.get(key)?.size === 0) {
        openers.delete(key);
      }
    }
    return keys;
  }
}

export function prKeysOf(run: Pick<Run, 'pullRequests'>): string[] {
  return readRunPullRequests(run.pullRequests).map(pullRequestOutcomeKey);
}

/** What the record says once the agent was told that a commit's checks passed. */
export function greenPatch(
  before: Pick<PullRequestFollow, 'greenSha'>,
  sha: string,
): Partial<PullRequestFollow> {
  return {
    phase: 'watching',
    delivery: null,
    sendNow: false,
    startFailures: 0,
    greenSha: sha,
    ...(before.greenSha === sha ? { greenPassed: null } : {}),
  };
}

/** What the record says once the agent was told of trouble. */
export function toldPatch(
  tries: number,
  told: { key: string; sha: string; names: readonly string[]; at: string },
): Partial<PullRequestFollow> {
  return {
    phase: 'told',
    waitsFor: null,
    needsUser: null,
    delivery: null,
    sendNow: false,
    startFailures: 0,
    tries: tries + 1,
    toldKey: told.key,
    toldSha: told.sha,
    toldNames: JSON.stringify(told.names),
    toldAt: told.at,
  };
}
