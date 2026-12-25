// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestInfo } from '../../shared/contracts';
import {
  PULL_REQUEST_URL as URL,
  pullRequestResult,
} from '../__fixtures__/pull-request-follows';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  announcePullRequestMerged,
  notePullRequestMerge,
  notePullRequestReading,
  usePullRequestMerges,
} from './pull-request-merges';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const MINUTE = 60_000;
const info = pullRequestResult().pullRequest!;
const pushed: PullRequestInfo = { ...info, headRefOid: 'c'.repeat(40) };

const openRoot = mountRoots();
let shown: string | undefined;

function Probe(): null {
  shown = usePullRequestMerges().get(URL)?.phase;
  return null;
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-25T12:00:00Z') });
  const { root } = openRoot();
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => announcePullRequestMerged(URL));
  vi.useRealTimers();
});

const later = (ms: number): void =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const reads = (answer: PullRequestInfo, askedAt = Date.now()): void =>
  act(() => notePullRequestReading(URL, answer, askedAt));

describe('what a press of Merge leaves on the row', () => {
  it('keeps a refusal past the reading that follows it, and drops it once the pull request changed since', () => {
    const before = Date.now();
    later(10);
    act(() => notePullRequestMerge(URL, { phase: 'refused', text: 'no' }));

    reads(info, before);
    reads(pushed);
    expect(shown).toBe('refused');
    reads(pushed);
    expect(shown).toBe('refused');

    reads({ ...pushed, landing: { ...pushed.landing!, checks: 'running' } });
    expect(shown).toBeUndefined();
  });

  it('reads as merging for the minute main looks for it, then as unconfirmed, and not past ten minutes', () => {
    act(() => notePullRequestMerge(URL, { phase: 'unconfirmed' }));
    expect(shown).toBe('merging');

    later(MINUTE);
    expect(shown).toBe('unconfirmed');

    later(9 * MINUTE);
    expect(shown).toBeUndefined();
  });

  it('forgets a press the Mac did not answer once the host reads the pull request as open', () => {
    const before = Date.now();
    later(10);
    act(() => notePullRequestMerge(URL, { phase: 'unanswered' }));

    reads(info, before);
    expect(shown).toBe('unanswered');
    reads(info);
    expect(shown).toBeUndefined();
  });

  it('is over the moment a host says the pull request is', () => {
    act(() => notePullRequestMerge(URL, { phase: 'merging' }));
    reads(info);
    expect(shown).toBe('merging');

    reads({ ...info, state: 'merged' });
    expect(shown).toBeUndefined();
  });
});
