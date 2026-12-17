import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PULL_REQUEST_STANDING_FRESH_MS,
  PULL_REQUEST_WATCH_MS,
  PULL_REQUESTS_DUE_MAX,
  type PullRequestStanding,
} from '../chat.types';
import { PullRequestStandings } from './pull-request-standings';

const PR = { owner: 'acme', repo: 'web', number: 971 };
const OPEN: PullRequestStanding = {
  state: 'open',
  draft: true,
  checks: 'running',
  endedAt: null,
};
const MERGED: PullRequestStanding = {
  state: 'merged',
  draft: false,
  checks: 'passing',
  endedAt: '2026-12-16T10:00:00Z',
};

describe('PullRequestStandings', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-16T12:00:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const numbersDue = (standings: PullRequestStandings): number[] =>
    standings.due().map((ref) => ref.number);

  it('asks for a watched pull request with its address, and again once its reading is old', () => {
    const standings = new PullRequestStandings();
    expect(standings.due()).toEqual([]);
    standings.watch([PR]);
    expect(standings.due()).toMatchObject([
      { number: 971, url: 'https://github.com/acme/web/pull/971' },
    ]);
    standings.report([{ pullRequest: PR, standing: OPEN }]);
    expect(standings.of({ ...PR, owner: 'ACME' })).toMatchObject(OPEN);
    expect(numbersDue(standings)).toEqual([]);
    vi.advanceTimersByTime(PULL_REQUEST_STANDING_FRESH_MS);
    expect(numbersDue(standings)).toEqual([971]);
  });

  it('never asks again about a merged one, and keeps asking about a closed one, which can reopen', () => {
    const standings = new PullRequestStandings();
    standings.watch([PR, { ...PR, number: 972 }]);
    standings.report([
      { pullRequest: PR, standing: MERGED },
      {
        pullRequest: { ...PR, number: 972 },
        standing: { ...MERGED, state: 'closed' },
      },
    ]);
    vi.advanceTimersByTime(PULL_REQUEST_STANDING_FRESH_MS);
    expect(numbersDue(standings)).toEqual([972]);
  });

  it('keeps the last standing when the host gives no answer, and leaves one never read unknown', () => {
    const standings = new PullRequestStandings();
    standings.watch([PR]);
    standings.report([{ pullRequest: PR, standing: null }]);
    expect(standings.of(PR)).toBeNull();
    expect(numbersDue(standings)).toEqual([]);
    standings.report([{ pullRequest: PR, standing: OPEN }]);
    standings.report([{ pullRequest: PR, standing: null }]);
    expect(standings.of(PR)).toMatchObject(OPEN);
  });

  it('stops reading one no thread asked about for an hour', () => {
    const standings = new PullRequestStandings();
    standings.watch([PR]);
    vi.advanceTimersByTime(PULL_REQUEST_WATCH_MS + 1);
    expect(standings.due()).toEqual([]);
  });

  it('hands out a capped window, the longest unread first', () => {
    const standings = new PullRequestStandings();
    standings.watch([PR]);
    standings.report([{ pullRequest: PR, standing: OPEN }]);
    vi.advanceTimersByTime(PULL_REQUEST_STANDING_FRESH_MS);
    standings.watch(
      Array.from({ length: PULL_REQUESTS_DUE_MAX }, (_, at) => ({
        ...PR,
        number: at + 1,
      })),
    );
    expect(numbersDue(standings)).toHaveLength(PULL_REQUESTS_DUE_MAX);
    expect(numbersDue(standings)).not.toContain(971);
  });

  it('tells its listeners only when a standing moved', () => {
    const standings = new PullRequestStandings();
    const heard = vi.fn();
    const stop = standings.onChanged(heard);
    standings.report([{ pullRequest: PR, standing: OPEN }]);
    standings.report([{ pullRequest: PR, standing: { ...OPEN } }]);
    expect(heard).toHaveBeenCalledTimes(1);
    standings.report([{ pullRequest: PR, standing: MERGED }]);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    standings.report([{ pullRequest: PR, standing: OPEN }]);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
