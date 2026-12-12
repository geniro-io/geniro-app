import { describe, expect, it } from 'vitest';

import type { PullRequestRefResult, PullRequestState } from './contracts';
import { pullRequestsMerged } from './pull-requests-landed';

function prResult(
  state: PullRequestState | null,
): Pick<PullRequestRefResult, 'pullRequest'> {
  return {
    pullRequest:
      state === null
        ? null
        : ({
            state,
            isDraft: false,
            number: 42,
            title: 'Fix',
          } as unknown as PullRequestRefResult['pullRequest']),
  };
}

describe('pullRequestsMerged', () => {
  it('holds a card back while any pull request is open or could not be read', () => {
    expect(pullRequestsMerged([prResult('merged'), prResult('open')])).toBe(
      false,
    );
    expect(pullRequestsMerged([prResult(null)])).toBe(false);
  });

  it('holds a card back when none of its pull requests was merged, and lets a closed one beside a merged one pass', () => {
    expect(pullRequestsMerged([prResult('closed')])).toBe(false);
    expect(pullRequestsMerged([prResult('merged'), prResult('closed')])).toBe(
      true,
    );
  });
});
