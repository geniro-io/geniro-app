import { Injectable } from '@nestjs/common';

import {
  PULL_REQUEST_STANDING_FRESH_MS,
  PULL_REQUEST_WATCH_MS,
  PULL_REQUESTS_DUE_MAX,
  type PullRequestStanding,
  type ReadPullRequestStanding,
} from '../chat.types';
import {
  GITHUB_HOST,
  type PullRequestIdentity,
  pullRequestOutcomeKey,
  type PullRequestRef,
  pullRequestRefOf,
} from '../utils/pull-request-ref';

interface Watched {
  ref: PullRequestRef;
  askedAt: number;
  /** When Electron main last answered about it, with a standing or without one. */
  answeredAt: number | null;
}

const MAX_KNOWN = 2_000;

/** The address of a pull request, built from its identity when no capture gave one. */
function urlOf(ref: PullRequestRef): string {
  if (ref.url !== '') {
    return ref.url;
  }
  return ref.kind === 'gitlab'
    ? `https://${ref.host}/${ref.path}/-/merge_requests/${ref.number}`
    : `https://${GITHUB_HOST}/${ref.path}/pull/${ref.number}`;
}

/**
 * Where the pull requests of the threads at work stand. The daemon asks no
 * host itself: a reader names the pull requests it draws ({@link watch}),
 * Electron main takes the ones due for a reading ({@link due}), reads them
 * through the user's own `gh` or `glab` and reports back ({@link report}).
 * In memory only, so nothing here can be a stale stored state after a restart:
 * until main reports again, a pull request's standing is simply not known.
 */
@Injectable()
export class PullRequestStandings {
  private readonly watched = new Map<string, Watched>();
  private readonly known = new Map<string, ReadPullRequestStanding>();
  private readonly listeners = new Set<() => void>();

  /** Keep these read for the next {@link PULL_REQUEST_WATCH_MS}. */
  watch(rows: readonly PullRequestIdentity[]): void {
    const now = Date.now();
    for (const row of rows) {
      const key = pullRequestOutcomeKey(row);
      const watched = this.watched.get(key);
      if (watched === undefined) {
        const ref = pullRequestRefOf(row);
        this.watched.set(key, {
          ref: { ...ref, url: urlOf(ref) },
          askedAt: now,
          answeredAt: null,
        });
      } else {
        watched.askedAt = now;
      }
    }
  }

  /** The last reading of this pull request, or null when none is known. */
  of(row: PullRequestIdentity): ReadPullRequestStanding | null {
    return this.known.get(pullRequestOutcomeKey(row)) ?? null;
  }

  /** The watched pull requests whose standing is missing or no longer fresh, longest unread first. */
  due(): PullRequestRef[] {
    const now = Date.now();
    const due: Watched[] = [];
    for (const [key, entry] of this.watched) {
      if (now - entry.askedAt > PULL_REQUEST_WATCH_MS) {
        this.watched.delete(key);
        continue;
      }
      if (
        this.known.get(key)?.state !== 'merged' &&
        (entry.answeredAt === null ||
          now - entry.answeredAt >= PULL_REQUEST_STANDING_FRESH_MS)
      ) {
        due.push(entry);
      }
    }
    return due
      .sort((a, b) => (a.answeredAt ?? 0) - (b.answeredAt ?? 0))
      .slice(0, PULL_REQUESTS_DUE_MAX)
      .map((entry) => entry.ref);
  }

  /** What main read; a null standing says the host gave no answer, and the last known one stands. */
  report(
    readings: readonly {
      pullRequest: PullRequestIdentity;
      standing: PullRequestStanding | null;
    }[],
  ): void {
    const now = Date.now();
    let moved = false;
    for (const { pullRequest, standing } of readings) {
      const key = pullRequestOutcomeKey(pullRequest);
      const watched = this.watched.get(key);
      if (watched !== undefined) {
        watched.answeredAt = now;
      }
      if (standing === null) {
        continue;
      }
      const before = this.known.get(key);
      moved ||=
        before === undefined ||
        before.state !== standing.state ||
        before.draft !== standing.draft ||
        before.checks !== standing.checks ||
        before.endedAt !== standing.endedAt;
      this.known.delete(key);
      this.known.set(key, {
        ...standing,
        readAt: new Date(now).toISOString(),
      });
    }
    for (const oldest of this.known.keys()) {
      if (this.known.size <= MAX_KNOWN) {
        break;
      }
      this.known.delete(oldest);
    }
    if (moved) {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
