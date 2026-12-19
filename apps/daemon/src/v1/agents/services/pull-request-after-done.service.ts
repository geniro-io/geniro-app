import { Injectable } from '@nestjs/common';

import type { Run } from '../../runs/entity/run.entity';
import type {
  PullRequestDoneMark,
  PullRequestLifecycleRead,
  RunPullRequestOutcomes,
} from '../chat.types';
import { ChatSearchIndexDao } from '../dao/chat-search-index.dao';
import {
  beforeDeadline,
  budgetedReads,
  RUN_OUT_OF_TIME,
} from '../utils/before-deadline';
import {
  pullRequestOutcomeKey,
  readRunPullRequests,
} from '../utils/pull-request-capture';
import {
  DONE_MARK_QUERY,
  doneMarksOf,
  MAX_DONE_MARK_ROWS,
} from '../utils/pull-request-done-marks';
import {
  parsePullRequestUrl,
  type PullRequestIdentity,
  type PullRequestRef,
  pullRequestRefOf,
  storedRefFields,
} from '../utils/pull-request-ref';
import { PullRequestLifecycleService } from './pull-request-lifecycle.service';

/** One pull request of a run, with the rows that said it was done and its life on GitHub or GitLab; `kind`, `host` and `path` only on a GitLab one. */
export interface RunPullRequestLife extends Pick<
  PullRequestIdentity,
  'kind' | 'host' | 'path'
> {
  key: string;
  owner: string;
  repo: string;
  number: number;
  url: string;
  marks: PullRequestDoneMark[];
  read: PullRequestLifecycleRead;
}

export interface RunAtSnapshot {
  run: Pick<Run, 'id' | 'pullRequests' | 'touchedPullRequests'>;
  snapshotSeq: number;
  outcomes: readonly RunPullRequestOutcomes[];
}

/**
 * The pull requests an analysed run itself named — opened, touched, or
 * recorded an outcome for, up to its snapshot — each with its done marks and
 * its GitHub life, read for every run of one analysis read before `deadline`
 * (the instant its caller must have answered by). No other pull request is
 * ever asked about.
 */
@Injectable()
export class PullRequestAfterDoneService {
  constructor(
    private search: ChatSearchIndexDao,
    private lifecycles: PullRequestLifecycleService,
  ) {
    this.search = budgetedReads(search);
    this.lifecycles = budgetedReads(lifecycles);
  }

  /**
   * A pull request the run's messages link to without the run having opened,
   * touched or recorded it — named by number, with an owner and repository
   * or without — read the same way. Null when no message links to it, or
   * links to that number in more than one repository.
   */
  async mentioned(
    at: RunAtSnapshot,
    named: {
      owner?: string;
      repo?: string;
      number: number;
      host?: string;
    },
    deadline: number,
  ): Promise<RunPullRequestLife | null> {
    const githubLinks = new RegExp(
      `github\\.com/([\\w.-]+)/([\\w.-]+)/pull/${named.number}(?!\\d)`,
      'gi',
    );
    const gitlabLinks = new RegExp(
      `https://[A-Za-z0-9][A-Za-z0-9.-]*(?::\\d{1,5})?/(?:[\\w.-]+/)+[\\w.-]+/-/merge_requests/${named.number}(?!\\d)`,
      'g',
    );
    const asked =
      named.owner === undefined || named.repo === undefined
        ? null
        : `${named.owner}/${named.repo}`.toLowerCase();
    const linked = new Map<string, PullRequestRef>();
    const consider = (ref: PullRequestRef | null): void => {
      if (
        ref !== null &&
        (asked === null ||
          asked === `${ref.owner}/${ref.repo}`.toLowerCase()) &&
        (named.host === undefined || named.host === ref.host)
      ) {
        linked.set(pullRequestOutcomeKey(ref), ref);
      }
    };
    for (const row of await this.search.runRowsMatching(
      at.run.id,
      `"pull ${named.number}" OR "merge_requests/${named.number}"`,
      at.snapshotSeq,
      MAX_DONE_MARK_ROWS,
    )) {
      for (const [, owner, repo] of row.text.matchAll(githubLinks)) {
        consider(
          parsePullRequestUrl(
            `https://github.com/${owner}/${repo}/pull/${named.number}`,
          ),
        );
      }
      for (const [url] of row.text.matchAll(gitlabLinks)) {
        consider(parsePullRequestUrl(url));
      }
    }
    const [linkedRef, ...others] = linked.values();
    if (linkedRef === undefined || others.length > 0) {
      return null;
    }
    const ref = {
      owner: linkedRef.owner,
      repo: linkedRef.repo,
      number: linkedRef.number,
      url: linkedRef.url,
      ...storedRefFields(linkedRef),
    };
    const key = pullRequestOutcomeKey(ref);
    const rows = await this.search.runRowsMatching(
      at.run.id,
      DONE_MARK_QUERY,
      at.snapshotSeq,
      MAX_DONE_MARK_ROWS,
    );
    const reads = await this.lifecycles.readMany([ref], deadline);
    return {
      key,
      ...ref,
      marks: doneMarksOf(ref, undefined, rows),
      read: reads.get(key) ?? { unavailable: 'read-budget-spent' },
    };
  }

  /**
   * `only`, when given, asks GitHub about that pull request alone; the rest
   * answer `read-budget-spent` unless cached, as does any not read by
   * `deadline`. No run's done marks are looked up past `deadline`: its pull
   * requests and every later run's answer `read-budget-spent`, never a life
   * read against marks that were not all found.
   */
  async forRuns(
    runs: readonly RunAtSnapshot[],
    deadline: number,
    only?: (key: string) => boolean,
  ): Promise<Map<string, RunPullRequestLife[]>> {
    const perRun: {
      runId: string;
      marksRead: boolean;
      entries: Omit<RunPullRequestLife, 'read'>[];
    }[] = [];
    let spent = false;
    for (const { run, snapshotSeq, outcomes } of runs) {
      const refs = new Map<string, PullRequestIdentity & { url: string }>();
      for (const pullRequest of [
        ...readRunPullRequests(run.pullRequests),
        ...readRunPullRequests(run.touchedPullRequests),
      ]) {
        if (pullRequest.seq <= snapshotSeq) {
          refs.set(pullRequestOutcomeKey(pullRequest), pullRequest);
        }
      }
      const byKey = new Map(
        outcomes.map((recorded) => [pullRequestOutcomeKey(recorded), recorded]),
      );
      for (const [key, recorded] of byKey) {
        if (!refs.has(key)) {
          refs.set(key, recorded);
        }
      }
      const found:
        | Awaited<ReturnType<ChatSearchIndexDao['runRowsMatching']>>
        | typeof RUN_OUT_OF_TIME =
        refs.size === 0
          ? []
          : spent
            ? RUN_OUT_OF_TIME
            : await beforeDeadline(
                () =>
                  this.search.runRowsMatching(
                    run.id,
                    DONE_MARK_QUERY,
                    snapshotSeq,
                    MAX_DONE_MARK_ROWS,
                  ),
                deadline,
              );
      spent ||= found === RUN_OUT_OF_TIME;
      const rows = found === RUN_OUT_OF_TIME ? [] : found;
      perRun.push({
        runId: run.id,
        marksRead: found !== RUN_OUT_OF_TIME,
        entries: [...refs].map(([key, ref]) => ({
          key,
          owner: ref.owner,
          repo: ref.repo,
          number: ref.number,
          url: ref.url,
          ...storedRefFields(pullRequestRefOf(ref)),
          marks: doneMarksOf(ref, byKey.get(key), rows),
        })),
      });
    }
    const asked = await beforeDeadline(
      () =>
        this.lifecycles.readMany(
          perRun
            .filter(({ marksRead }) => marksRead)
            .flatMap(({ entries }) => entries)
            .filter((entry) => only === undefined || only(entry.key)),
          deadline,
        ),
      deadline,
    );
    const reads =
      asked === RUN_OUT_OF_TIME
        ? new Map<string, PullRequestLifecycleRead>()
        : asked;
    return new Map(
      perRun.map(({ runId, marksRead, entries }) => [
        runId,
        entries.map((entry) => ({
          ...entry,
          read: (marksRead ? reads.get(entry.key) : undefined) ?? {
            unavailable: 'read-budget-spent',
          },
        })),
      ]),
    );
  }
}
