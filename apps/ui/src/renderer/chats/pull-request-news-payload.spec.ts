import { describe, expect, it } from 'vitest';

import {
  pullRequestWakeRest,
  readPullRequestMerged,
  readPullRequestNews,
} from './pull-request-news-payload';

const row = {
  key: 'k',
  delivery: 'd1',
  label: '#12',
  url: 'https://github.com/o/r/pull/12',
  failed: ['Unit tests'],
  conflict: false,
  try: 1,
  maxTries: 3,
  text: 'Geniro checked pull request #12.',
};

describe('the news rows of a pull request', () => {
  it('reads the rows the daemon writes and drops one it cannot read', () => {
    const news = readPullRequestNews({
      pullRequestChecks: [row, { ...row, delivery: 'd2', failed: 'no' }],
    });

    expect(news).toEqual([
      {
        delivery: 'd1',
        label: '#12',
        url: row.url,
        failed: ['Unit tests'],
        conflict: false,
        passed: false,
        try: 1,
        maxTries: 3,
        text: row.text,
      },
    ]);
    expect(
      readPullRequestNews({
        pullRequestChecks: [{ ...row, failed: [], passed: true }],
      }),
    ).toMatchObject([{ passed: true }]);
    expect(readPullRequestNews({ message: 'x' })).toBeNull();
    expect(readPullRequestNews({ pullRequestChecks: [{}] })).toBeNull();
  });

  it('reads the row of a merge the user pressed, and nothing else as one', () => {
    const merged = {
      label: '#12',
      url: row.url,
      how: 'squashed',
      base: 'main',
      skippedReview: true,
    };

    expect(readPullRequestMerged({ pullRequestMerged: merged })).toEqual({
      label: '#12',
      how: 'squashed',
      base: 'main',
      skippedReview: true,
    });
    expect(
      readPullRequestMerged({ pullRequestMerged: { ...merged, how: 'x' } }),
    ).toBeNull();
    expect(readPullRequestMerged({ message: 'Merged #12' })).toBeNull();
  });

  it('leaves of a wake row only what other wakes joined to it, and nothing of any other row', () => {
    expect(
      pullRequestWakeRest({
        pullRequestWake: true,
        message: 'Pull request checks',
      }),
    ).toBe('');
    expect(
      pullRequestWakeRest({
        pullRequestWake: true,
        message: 'Pull request checks\nA timer fired',
      }),
    ).toBe('A timer fired');
    expect(pullRequestWakeRest({ message: 'Pull request checks' })).toBeNull();
  });
});
